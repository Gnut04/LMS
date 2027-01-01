import { Course } from './course.model';
import { Category } from './category.model';
import { User } from '../users/user.model';
import { Section } from '../sections/section.model';
import { Lesson } from '../lessons/lesson.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { Quiz } from '../quizzes/quiz.model';
import { QuizAttempt } from '../quizzes/quizAttempt.model';
import { Discussion } from '../discussions/discussion.model';
import { Review } from '../reviews/review.model';
import { Progress } from '../progress/progress.model';
import { generateUploadUrl, deleteFileFromR2, deletePrefixFromR2, normalizeInternalMediaUrl, extractFileKeyFromUrl } from '../../utils/s3';
import { buildVietnameseRegex } from '../../utils/vietnamese';
import { NotificationService } from '../notifications/notification.service';
import { Errors } from '../../common/errors/AppError';
import { calculateRevenueSplit } from '../../common/constants/revenue';

import {
  assertCourseEditableByRole,
  assertMediaKeyBelongsToCourse,
  safeDeleteR2KeyIfUnreferenced,
} from './courseAccess.helper';

const ALLOWED_PRESIGN_UPLOAD_PAIRS: Record<string, string[]> = {
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
  '.webp': ['image/webp'],
  '.gif': ['image/gif'],
  '.mp4': ['video/mp4'],
  '.webm': ['video/webm'],
  '.mov': ['video/quicktime'],
};

export class CourseService {
  /**
   * Search courses (Public)
   * Supports pagination, category filter, level filter, and text search
   */
  static async searchCourses(query: any) {
    const {
      q,
      category,
      level,
      priceType,
      sort = '-createdAt',
    } = query;

    const page = Math.max(1, Math.floor(Number(query?.page)) || 1);
    const limit = Math.min(50, Math.max(1, Math.floor(Number(query?.limit)) || 12));

    const filter: any = { status: 'published' }; // only show published courses to public

    if (typeof q === 'string' && q.trim()) {
      const trimmedQ = q.trim();
      const vRegex = buildVietnameseRegex(trimmedQ);
      const safeSlug = trimmedQ
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 100);

      // Tìm thêm các giảng viên hợp lệ có tên khớp từ khóa để trả về luôn khóa học của họ
      const matchedInstructors = await User.aggregate([
        {
          $match: {
            role: 'instructor',
            status: 'active',
            instructorStatus: { $nin: ['pending', 'rejected'] },
            deletedAt: null,
          },
        },
        {
          $addFields: {
            fullName: {
              $trim: {
                input: {
                  $concat: [
                    { $ifNull: ['$profile.firstName', ''] },
                    ' ',
                    { $ifNull: ['$profile.lastName', ''] },
                  ],
                },
              },
            },
            reverseFullName: {
              $trim: {
                input: {
                  $concat: [
                    { $ifNull: ['$profile.lastName', ''] },
                    ' ',
                    { $ifNull: ['$profile.firstName', ''] },
                  ],
                },
              },
            },
          },
        },
        {
          $match: {
            $or: [
              { fullName: { $regex: vRegex } },
              { reverseFullName: { $regex: vRegex } },
              { 'profile.firstName': { $regex: vRegex } },
              { 'profile.lastName': { $regex: vRegex } },
            ],
          },
        },
        { $project: { _id: 1 } },
        { $limit: 100 },
      ]);

      const orConditions: any[] = [
        { title: { $regex: vRegex } },
        { shortDescription: { $regex: vRegex } },
        { description: { $regex: vRegex } },
      ];

      if (safeSlug) {
        orConditions.push({ slug: { $regex: safeSlug, $options: 'i' } });
      }
      if (matchedInstructors.length > 0) {
        orConditions.push({
          instructorId: { $in: matchedInstructors.map((i) => i._id) },
        });
      }

      filter.$or = orConditions;
    }
    if (category && category !== 'all') {
      filter.categoryId = category;
    }
    if (level && level !== 'all') {
      filter.level = level;
    }
    if (priceType === 'free') {
      filter.isFree = true;
    } else if (priceType === 'paid') {
      filter.isFree = false;
      filter.price = { $gt: 0 };
    }

    // Mapping sort options
    let sortObj: any = { createdAt: -1 };
    if (sort === 'newest' || sort === '-createdAt') sortObj = { createdAt: -1 };
    else if (sort === 'rating' || sort === 'highest_rated') sortObj = { rating: -1, ratingCount: -1 };
    else if (sort === 'price_asc') sortObj = { price: 1 };
    else if (sort === 'price_desc') sortObj = { price: -1 };
    else if (sort === 'popular') sortObj = { enrollmentCount: -1 };

    const skip = (page - 1) * limit;

    const courses = await Course.find(filter)
      .sort(sortObj)
      .skip(skip)
      .limit(limit)
      .populate('instructorId', 'profile.firstName profile.lastName profile.avatar')
      .populate('categoryId', 'name slug');

    const total = await Course.countDocuments(filter);

    return {
      courses,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  static async getCategories() {
    const categories = await Category.find({ isActive: true }).sort({ order: 1 }).lean();
    const enriched = await Promise.all(
      categories.map(async (cat: any) => {
        const count = await Course.countDocuments({ categoryId: cat._id, status: 'published' });
        return { ...cat, courseCount: count };
      })
    );
    return enriched;
  }

  static async getCourseBySlug(identifier: string, user?: { userId: string; role: string }) {
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(identifier);
    const query = isObjectId ? { _id: identifier } : { slug: identifier };

    const course = await Course.findOne(query)
      .populate('instructorId', 'profile.firstName profile.lastName profile.avatar profile.bio')
      .populate('categoryId', 'name slug');

    if (!course) throw Errors.notFound('Khóa học');

    // Nếu khóa học chưa được xuất bản công khai (status !== 'published')
    // Cho phép: Tác giả (Giảng viên), Admin / Super Admin, hoặc Học viên đã ghi danh (active hoặc completed)
    if (course.status !== 'published') {
      const isOwner = user && course.instructorId && (
        (course.instructorId as any)._id?.toString() === user.userId ||
        course.instructorId.toString() === user.userId
      );
      const isAdmin = user && (user.role === 'admin' || user.role === 'super_admin');

      let isEnrolled = false;
      if (user) {
        isEnrolled = Boolean(await Enrollment.exists({
          userId: user.userId,
          courseId: course._id,
          status: { $in: ['active', 'completed'] },
        }));
      }

      if (!isOwner && !isAdmin && !isEnrolled) {
        throw Errors.forbidden('Khóa học này đang ở trạng thái nháp hoặc chưa được Ban Quản trị phê duyệt xuất bản');
      }
    }

    return course;
  }

  static async createCourse(instructorId: string, data: any) {
    const { title, slug, description, shortDescription, thumbnail, categoryId, level, price, isFree } = data;
    if (typeof title !== 'string' || !title.trim()) {
      throw Errors.badRequest('Tiêu đề khóa học không được để trống');
    }
    const trimmedTitle = title.trim();

    // Tạo slug nếu chưa có
    const generatedSlug =
      slug ||
      trimmedTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + '-' + Date.now();

    const numericPrice = Boolean(isFree) ? 0 : Math.max(0, Number(price) || 0);
    const computedIsFree = Boolean(isFree) || numericPrice === 0;
    const cleanThumbnail = normalizeInternalMediaUrl(thumbnail) || 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=800&q=80';

    const course = await Course.create({
      title: trimmedTitle,
      slug: generatedSlug,
      description: description || 'Mô tả khóa học đang được cập nhật...',
      shortDescription: shortDescription || trimmedTitle,
      thumbnail: cleanThumbnail,
      categoryId,
      instructorId,
      level: level || 'all_levels',
      price: computedIsFree ? 0 : numericPrice,
      isFree: computedIsFree,
      status: 'draft', // Khởi tạo mặc định là nháp
    });

    return course;
  }

  static async getInstructorCourses(instructorId: string) {
    const courses = await Course.find({ instructorId })
      .populate('categoryId', 'name slug')
      .sort({ createdAt: -1 })
      .lean();

    const courseIds = courses.map((c) => c._id);

    // Lấy danh sách ghi danh thực tế của tất cả các khóa học của giảng viên (cả khóa archived)
    const enrollments = await Enrollment.find({
      courseId: { $in: courseIds },
      status: { $in: ['active', 'completed'] },
    }).lean();

    // Thống kê tổng quan cho Giảng viên (nhất quán 100% với PayoutService)
    const totalCourses = courses.length;
    const activeCoursesCount = courses.filter((c) => c.status !== 'archived').length;
    const archivedCoursesCount = courses.filter((c) => c.status === 'archived').length;
    let totalGrossRevenue = 0;
    let sumRating = 0;
    let ratedCoursesCount = 0;

    const enrichedCourses = courses.map((c: any) => {
      const courseEnrollments = enrollments.filter(
        (e) => e.courseId.toString() === c._id.toString()
      );
      const studentCount = courseEnrollments.length;
      const courseGrossRevenue = courseEnrollments.reduce(
        (sum, e) => sum + (e.price !== undefined ? e.price : (c.price || 0)),
        0
      );

      totalGrossRevenue += courseGrossRevenue;
      if ((c.ratingCount || 0) > 0 && c.rating) {
        sumRating += c.rating;
        ratedCoursesCount++;
      }

      return {
        ...c,
        enrollmentCount: studentCount,
        grossRevenue: courseGrossRevenue,
        netRevenue: calculateRevenueSplit(courseGrossRevenue).instructorEarned,
      };
    });

    // Tổng số học viên duy nhất (Unique Students) & Tổng lượt ghi danh
    const uniqueStudents = new Set(enrollments.map((e) => e.userId.toString())).size;
    const totalEnrollments = enrollments.length;
    const totalNetRevenue = calculateRevenueSplit(totalGrossRevenue).instructorEarned;
    const hasRatings = ratedCoursesCount > 0;
    const averageRating = hasRatings ? parseFloat((sumRating / ratedCoursesCount).toFixed(1)) : 0;

    return {
      courses: enrichedCourses,
      stats: {
        totalCourses,
        activeCoursesCount,
        archivedCoursesCount,
        totalStudents: uniqueStudents,
        totalEnrollments,
        totalGrossRevenue,
        totalNetRevenue,
        totalRevenue: totalNetRevenue,
        hasRatings,
        averageRating,
      },
    };
  }

  /**
   * Giảng viên gửi yêu cầu phê duyệt khóa học
   */
  static async submitForReview(courseId: string, instructorId: string) {
    const course = await Course.findById(courseId);
    if (!course) throw Errors.notFound('Khóa học');

    if (course.instructorId.toString() !== instructorId) {
      throw Errors.forbidden('Bạn không có quyền gửi yêu cầu duyệt khóa học này');
    }

    if (course.status === 'pending_review') {
      throw Errors.badRequest('Khóa học đang trong quá trình chờ Quản trị viên duyệt');
    }

    if (course.status === 'published') {
      throw Errors.badRequest('Khóa học đã được xuất bản công khai');
    }

    if (course.status === 'archived') {
      throw Errors.badRequest('Khóa học đang ở trạng thái lưu trữ, không thể gửi duyệt');
    }

    // Kiểm tra khóa học phải có ít nhất 1 chương và 1 bài học
    const sectionCount = await Section.countDocuments({ courseId });
    const lessonCount = await Lesson.countDocuments({ courseId });

    if (sectionCount === 0 || lessonCount === 0) {
      throw Errors.badRequest('Khóa học phải có ít nhất 1 chương và 1 bài học trước khi gửi phê duyệt');
    }

    course.status = 'pending_review';
    course.rejectionReason = undefined;
    await course.save();

    // Gửi thông báo tới toàn bộ Admin
    await NotificationService.notifyAdmins(
      'Khóa học mới chờ duyệt',
      `Giảng viên vừa gửi yêu cầu phê duyệt cho khóa học "${course.title}".`,
      'course_submitted',
      `/admin/courses?courseId=${course._id.toString()}`
    );

    return course;
  }

  /**
   * Chỉ cho phép Giảng viên hạ xuất bản (published -> draft); tuyệt đối không cho tự xuất bản bỏ qua Admin
   */
  static async publishCourse(courseId: string) {
    const course = await Course.findById(courseId);
    if (!course) throw Errors.notFound('Khóa học');

    if (course.status !== 'published') {
      throw Errors.forbidden(
        'Giảng viên không được tự xuất bản khóa học trực tiếp. Vui lòng gửi yêu cầu phê duyệt (submit-for-review) để Ban Quản trị kiểm duyệt.'
      );
    }

    course.status = 'draft';
    await course.save();
    return course;
  }

  static async deleteCourse(courseId: string) {
    const course = await Course.findById(courseId);
    if (!course) throw Errors.notFound('Khóa học');

    // Kiểm tra xem khóa học đã có học viên đăng ký hay chưa
    const activeEnrollments = await Enrollment.countDocuments({
      courseId,
      status: { $in: ['active', 'completed'] },
    });

    if (activeEnrollments > 0) {
      // Đã có học viên -> Chuyển sang trạng thái Lưu trữ (Archived)
      // Ẩn khỏi tìm kiếm, chặn đăng ký mới nhưng bảo lưu quyền học trọn đời cho học viên cũ
      course.status = 'archived';
      await course.save();
      return {
        success: true,
        isArchived: true,
        message: `Khóa học đã có ${activeEnrollments} học viên đăng ký. Hệ thống đã tự động chuyển khóa học sang trạng thái Lưu trữ (Archived) để bảo vệ quyền học của học viên.`,
      };
    }

    // Chưa có học viên -> Xóa hoàn toàn (Hard Delete) & dọn dẹp rác dữ liệu dây chuyền
    if (course.thumbnail) {
      deleteFileFromR2(course.thumbnail).catch(console.error);
    }
    if (course.previewVideo) {
      deleteFileFromR2(course.previewVideo).catch(console.error);
    }

    const lessons = await Lesson.find({ courseId });
    for (const les of lessons) {
      if (les.content?.videoUrl) {
        deleteFileFromR2(les.content.videoUrl).catch(console.error);
      }
      if (les.content?.fileUrl) {
        deleteFileFromR2(les.content.fileUrl).catch(console.error);
      }
      deletePrefixFromR2(`hls/${les._id}`).catch(console.error);
    }

    await Promise.all([
      QuizAttempt.deleteMany({ courseId }),
      Quiz.deleteMany({ courseId }),
      Discussion.deleteMany({ courseId }),
      Review.deleteMany({ courseId }),
      Progress.deleteMany({ courseId }),
      Section.deleteMany({ courseId }),
      Lesson.deleteMany({ courseId }),
    ]);
    await Course.findByIdAndDelete(courseId);
    return { success: true, isArchived: false, message: 'Đã xóa khóa học thành công' };
  }

  static async updateCourse(courseId: string, data: any, userRole?: string) {
    const allowedFields = [
      'title',
      'slug',
      'description',
      'shortDescription',
      'thumbnail',
      'previewVideo',
      'level',
      'language',
      'price',
      'isFree',
      'requirements',
      'learningObjectives',
      'tags',
      'categoryId',
    ];
    const updateData: any = {};

    for (const key of allowedFields) {
      if (data[key] !== undefined) {
        updateData[key] = data[key];
      }
    }

    const course = await Course.findById(courseId);
    if (!course) throw Errors.notFound('Khóa học');

    assertCourseEditableByRole(course, userRole);

    if (updateData.thumbnail !== undefined) {
      updateData.thumbnail = normalizeInternalMediaUrl(updateData.thumbnail) || updateData.thumbnail;
      assertMediaKeyBelongsToCourse(updateData.thumbnail, courseId, userRole);
    }
    if (updateData.previewVideo !== undefined) {
      updateData.previewVideo = normalizeInternalMediaUrl(updateData.previewVideo) || updateData.previewVideo;
      assertMediaKeyBelongsToCourse(updateData.previewVideo, courseId, userRole);
    }

    // Đồng bộ chính xác price & isFree (tránh lệch khi dùng findByIdAndUpdate)
    if (data.isFree === true) {
      updateData.isFree = true;
      updateData.price = 0;
    } else if (data.price !== undefined) {
      const numericPrice = Math.max(0, Number(data.price) || 0);
      updateData.price = numericPrice;
      updateData.isFree = numericPrice === 0;
    } else if (data.isFree === false) {
      const currentPrice = Number(course.price || 0);
      updateData.isFree = currentPrice === 0;
    }

    // Nếu khóa học đã xuất bản hoặc bị từ chối, khi giảng viên chỉnh sửa nội dung sẽ chuyển về trạng thái draft để cần gửi duyệt lại
    if (course.status === 'published' || course.status === 'rejected') {
      updateData.status = 'draft';
      updateData.rejectionReason = null;
    }

    const updated = await Course.findByIdAndUpdate(courseId, updateData, { new: true, runValidators: true });

    // Dọn dẹp thumbnail cũ nếu fileKey thực sự thay đổi và không còn bản ghi khác dùng chung
    const oldThumbKey = extractFileKeyFromUrl(course.thumbnail);
    const newThumbKey = extractFileKeyFromUrl(updateData.thumbnail);
    if (oldThumbKey && updateData.thumbnail && oldThumbKey !== newThumbKey) {
      await safeDeleteR2KeyIfUnreferenced(oldThumbKey, { courseId });
    }

    // Dọn dẹp preview video cũ nếu fileKey thực sự thay đổi và không còn bản ghi khác dùng chung
    const oldPreviewKey = extractFileKeyFromUrl(course.previewVideo);
    const newPreviewKey = extractFileKeyFromUrl(updateData.previewVideo);
    if (oldPreviewKey && updateData.previewVideo && oldPreviewKey !== newPreviewKey) {
      await safeDeleteR2KeyIfUnreferenced(oldPreviewKey, { courseId });
    }

    return updated;
  }

  /**
   * Generates a pre-signed URL for the instructor to upload video/thumbnail directly to S3/R2
   * [AUD-P0-03] Strictly validates extension <-> MIME allowlist (blocks .svg/.html/.js)
   */
  static async getUploadUrl(courseId: string, fileName: string, contentType: string) {
    if (!fileName || !contentType) {
      throw Errors.badRequest('fileName and contentType are required');
    }

    const trimmedName = String(fileName).trim();
    const dotIdx = trimmedName.lastIndexOf('.');
    const ext = dotIdx >= 0 ? trimmedName.slice(dotIdx).toLowerCase() : '';
    const normalizedMime = String(contentType).trim().toLowerCase().split(';')[0];

    const allowedMimes = ALLOWED_PRESIGN_UPLOAD_PAIRS[ext];
    if (!allowedMimes || !allowedMimes.includes(normalizedMime)) {
      throw Errors.badRequest(
        'Định dạng tệp hoặc MIME type không được hỗ trợ (chỉ chấp nhận ảnh .jpg/.png/.webp/.gif hoặc video .mp4/.webm/.mov).'
      );
    }

    const result = await generateUploadUrl(trimmedName, normalizedMime, courseId);
    return result;
  }

  /**
   * Phân tích học tập (Learning Analytics) cho Giảng viên theo từng khóa học
   */
  static async getInstructorLearningAnalytics(instructorId: string) {
    const courses = await Course.find({ instructorId })
      .select('_id title slug status totalLessons totalDuration rating ratingCount')
      .sort({ createdAt: -1 })
      .lean();

    const courseIds = courses.map((c) => c._id);
    if (courseIds.length === 0) {
      return {
        summary: {
          totalCourses: 0,
          activeStudents: 0,
          completedStudents: 0,
          totalEnrollments: 0,
          completionRate: 0,
          quizAttemptsCount: 0,
          avgQuizScore: 0,
          quizPassRate: 0,
        },
        courses: [],
      };
    }

    const [enrollments, attempts] = await Promise.all([
      Enrollment.find({
        courseId: { $in: courseIds },
        status: { $in: ['active', 'completed'] },
      })
        .select('courseId userId status progress')
        .lean(),
      QuizAttempt.find({
        courseId: { $in: courseIds },
      })
        .select('courseId score passed')
        .lean(),
    ]);

    let totalActive = 0;
    let totalCompleted = 0;
    let totalQuizAttempts = 0;
    let totalQuizScoreSum = 0;
    let totalQuizPassed = 0;

    const perCourse = courses.map((c) => {
      const cid = c._id.toString();
      const courseEnrolls = enrollments.filter((e) => e.courseId.toString() === cid);
      const activeStudents = courseEnrolls.filter((e) => e.status === 'active').length;
      const completedStudents = courseEnrolls.filter((e) => e.status === 'completed').length;
      const totalEnrollments = courseEnrolls.length;
      const completionRate =
        totalEnrollments > 0 ? Number(((completedStudents / totalEnrollments) * 100).toFixed(1)) : 0;

      const courseAttempts = attempts.filter((a) => a.courseId.toString() === cid);
      const quizAttemptsCount = courseAttempts.length;
      const scoreSum = courseAttempts.reduce((sum, a) => sum + (a.score || 0), 0);
      const passedCount = courseAttempts.filter((a) => a.passed).length;
      const avgQuizScore =
        quizAttemptsCount > 0 ? Number((scoreSum / quizAttemptsCount).toFixed(1)) : 0;
      const quizPassRate =
        quizAttemptsCount > 0 ? Number(((passedCount / quizAttemptsCount) * 100).toFixed(1)) : 0;

      totalActive += activeStudents;
      totalCompleted += completedStudents;
      totalQuizAttempts += quizAttemptsCount;
      totalQuizScoreSum += scoreSum;
      totalQuizPassed += passedCount;

      return {
        courseId: cid,
        title: c.title,
        slug: c.slug,
        status: c.status,
        totalLessons: c.totalLessons || 0,
        totalDuration: c.totalDuration || 0,
        activeStudents,
        completedStudents,
        totalEnrollments,
        completionRate,
        quizAttemptsCount,
        avgQuizScore,
        quizPassRate,
      };
    });

    const totalEnrollmentsAll = totalActive + totalCompleted;

    return {
      summary: {
        totalCourses: courses.length,
        activeStudents: totalActive,
        completedStudents: totalCompleted,
        totalEnrollments: totalEnrollmentsAll,
        completionRate:
          totalEnrollmentsAll > 0
            ? Number(((totalCompleted / totalEnrollmentsAll) * 100).toFixed(1))
            : 0,
        quizAttemptsCount: totalQuizAttempts,
        avgQuizScore:
          totalQuizAttempts > 0
            ? Number((totalQuizScoreSum / totalQuizAttempts).toFixed(1))
            : 0,
        quizPassRate:
          totalQuizAttempts > 0
            ? Number(((totalQuizPassed / totalQuizAttempts) * 100).toFixed(1))
            : 0,
      },
      courses: perCourse,
    };
  }
}
