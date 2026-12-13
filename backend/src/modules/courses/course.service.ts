import { Course } from './course.model';
import { Category } from './category.model';
import { Section } from '../sections/section.model';
import { Lesson } from '../lessons/lesson.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { generateUploadUrl, deleteFileFromR2 } from '../../utils/s3';
import { buildVietnameseRegex } from '../../utils/vietnamese';
import { NotificationService } from '../notifications/notification.service';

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
      page = 1, 
      limit = 12,
      sort = '-createdAt'
    } = query;

    const filter: any = { status: 'published' }; // only show published courses to public

    if (typeof q === 'string' && q.trim()) {
      const vRegex = buildVietnameseRegex(q);
      filter.$or = [
        { title: { $regex: vRegex } },
        { shortDescription: { $regex: vRegex } },
        { slug: { $regex: q.trim().replace(/\s+/g, '-'), $options: 'i' } }
      ];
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

    const skip = (Number(page) - 1) * Number(limit);

    const courses = await Course.find(filter)
      .sort(sortObj)
      .skip(skip)
      .limit(Number(limit))
      .populate('instructorId', 'profile.firstName profile.lastName avatar')
      .populate('categoryId', 'name slug');

    const total = await Course.countDocuments(filter);

    return {
      courses,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(total / Number(limit))
      }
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
      .populate('instructorId', 'profile.firstName profile.lastName avatar bio')
      .populate('categoryId', 'name slug');
    
    if (!course) throw new Error('Khóa học không tồn tại');

    // Nếu khóa học chưa được xuất bản công khai (status !== 'published')
    // Cho phép: Tác giả (Giảng viên), Admin / Super Admin, hoặc Học viên đã ghi danh (Enrolled)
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
          status: 'active',
        }));
      }

      if (!isOwner && !isAdmin && !isEnrolled) {
        throw new Error('Khóa học này đang ở trạng thái nháp hoặc chưa được Ban Quản trị phê duyệt xuất bản');
      }
    }

    return course;
  }

  static async createCourse(instructorId: string, data: any) {
    const { title, slug, description, shortDescription, thumbnail, categoryId, level, price, isFree } = data;
    
    // Tạo slug nếu chưa có
    const generatedSlug = slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + '-' + Date.now();

    const course = await Course.create({
      title,
      slug: generatedSlug,
      description: description || 'Mô tả khóa học đang được cập nhật...',
      shortDescription: shortDescription || title,
      thumbnail: thumbnail || 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=800&q=80',
      categoryId,
      instructorId,
      level: level || 'all_levels',
      price: isFree ? 0 : (price || 0),
      isFree: isFree || !price || price === 0,
      status: 'draft', // Khởi tạo mặc định là nháp
    });

    return course;
  }

  static async getInstructorCourses(instructorId: string) {
    const courses = await Course.find({ instructorId, status: { $ne: 'archived' } })
      .populate('categoryId', 'name slug')
      .sort({ createdAt: -1 })
      .lean();

    const courseIds = courses.map((c) => c._id);

    // Lấy danh sách ghi danh thực tế của tất cả các khóa học của giảng viên
    const enrollments = await Enrollment.find({
      courseId: { $in: courseIds },
      status: { $in: ['active', 'completed'] },
    }).lean();

    // Thống kê tổng quan cho Giảng viên
    const totalCourses = courses.length;
    let totalRevenue = 0;
    let sumRating = 0;
    let ratedCoursesCount = 0;

    const enrichedCourses = courses.map((c: any) => {
      const courseEnrollments = enrollments.filter(
        (e) => e.courseId.toString() === c._id.toString()
      );
      const studentCount = courseEnrollments.length;
      const courseRevenue = courseEnrollments.reduce(
        (sum, e) => sum + (e.price !== undefined ? e.price : (c.price || 0)),
        0
      );

      totalRevenue += courseRevenue;
      if (c.rating) {
        sumRating += c.rating;
        ratedCoursesCount++;
      }

      return {
        ...c,
        enrollmentCount: studentCount,
      };
    });

    // Tổng số học viên duy nhất (Unique Students)
    const uniqueStudents = new Set(enrollments.map((e) => e.userId.toString())).size;
    const totalEnrollments = enrollments.length;
    const averageRating = ratedCoursesCount > 0 ? parseFloat((sumRating / ratedCoursesCount).toFixed(1)) : 5.0;

    return {
      courses: enrichedCourses,
      stats: {
        totalCourses,
        totalStudents: uniqueStudents,
        totalEnrollments,
        totalRevenue,
        averageRating,
      },
    };
  }

  /**
   * Giảng viên gửi yêu cầu phê duyệt khóa học
   */
  static async submitForReview(courseId: string, instructorId: string) {
    const course = await Course.findById(courseId);
    if (!course) throw new Error('Khóa học không tồn tại');

    if (course.instructorId.toString() !== instructorId) {
      throw new Error('Bạn không có quyền gửi yêu cầu duyệt khóa học này');
    }

    if (course.status === 'pending_review') {
      throw new Error('Khóa học đang trong quá trình chờ Quản trị viên duyệt');
    }

    if (course.status === 'published') {
      throw new Error('Khóa học đã được xuất bản công khai');
    }

    // Kiểm tra khóa học phải có ít nhất 1 chương và 1 bài học
    const sectionCount = await Section.countDocuments({ courseId });
    const lessonCount = await Lesson.countDocuments({ courseId });

    if (sectionCount === 0 || lessonCount === 0) {
      throw new Error('Khóa học phải có ít nhất 1 chương và 1 bài học trước khi gửi phê duyệt');
    }

    course.status = 'pending_review';
    course.rejectionReason = undefined;
    await course.save();

    // Gửi thông báo tới toàn bộ Admin
    await NotificationService.notifyAdmins(
      'Khóa học mới chờ duyệt',
      `Giảng viên vừa gửi yêu cầu phê duyệt cho khóa học "${course.title}".`,
      'course_submitted',
      '/admin/courses'
    );

    return course;
  }

  static async publishCourse(courseId: string) {
    const course = await Course.findById(courseId);
    if (!course) throw new Error('Course not found');
    
    // Toggle trạng thái giữa draft và published
    const newStatus = course.status === 'published' ? 'draft' : 'published';
    course.status = newStatus;
    if (newStatus === 'published' && !course.publishedAt) {
      course.publishedAt = new Date();
    }
    await course.save();
    return course;
  }

  static async deleteCourse(courseId: string) {
    const course = await Course.findById(courseId);
    if (!course) throw new Error('Khóa học không tồn tại');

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

    // Chưa có học viên -> Xóa hoàn toàn (Hard Delete)
    // Dọn dẹp thumbnail & previewVideo của khóa học
    if (course.thumbnail) {
      deleteFileFromR2(course.thumbnail).catch(console.error);
    }
    if (course.previewVideo) {
      deleteFileFromR2(course.previewVideo).catch(console.error);
    }

    // Dọn dẹp toàn bộ video & tài liệu của tất cả bài học trong khóa học
    const lessons = await Lesson.find({ courseId });
    for (const les of lessons) {
      if (les.content?.videoUrl) {
        deleteFileFromR2(les.content.videoUrl).catch(console.error);
      }
      if (les.content?.fileUrl) {
        deleteFileFromR2(les.content.fileUrl).catch(console.error);
      }
    }

    await Section.deleteMany({ courseId });
    await Lesson.deleteMany({ courseId });
    await Course.findByIdAndDelete(courseId);
    return { success: true, isArchived: false, message: 'Đã xóa khóa học thành công' };
  }

  static async updateCourse(courseId: string, data: any) {
    // Only allow updating specific fields to prevent bypassing validation
    const allowedFields = ['title', 'slug', 'description', 'shortDescription', 'thumbnail', 'previewVideo', 'level', 'language', 'price', 'requirements', 'learningObjectives', 'tags', 'categoryId'];
    const updateData: any = {};
    
    for (const key of allowedFields) {
      if (data[key] !== undefined) {
        updateData[key] = data[key];
      }
    }

    const course = await Course.findById(courseId);
    if (!course) throw new Error('Khóa học không tồn tại');

    // Dọn dẹp thumbnail cũ nếu giảng viên thay ảnh thumbnail mới
    if (updateData.thumbnail && course.thumbnail && updateData.thumbnail !== course.thumbnail) {
      deleteFileFromR2(course.thumbnail).catch(console.error);
    }

    // Dọn dẹp preview video cũ nếu giảng viên thay preview video mới
    if (updateData.previewVideo && course.previewVideo && updateData.previewVideo !== course.previewVideo) {
      deleteFileFromR2(course.previewVideo).catch(console.error);
    }

    // Nếu khóa học đã xuất bản hoặc bị từ chối, khi giảng viên chỉnh sửa nội dung sẽ chuyển về trạng thái draft để cần gửi duyệt lại
    if (course.status === 'published' || course.status === 'rejected') {
      updateData.status = 'draft';
      updateData.rejectionReason = null;
    }

    const updated = await Course.findByIdAndUpdate(courseId, updateData, { new: true, runValidators: true });
    return updated;
  }

  /**
   * Generates a pre-signed URL for the instructor to upload video/thumbnail directly to S3/R2
   */
  static async getUploadUrl(courseId: string, fileName: string, contentType: string) {
    if (!fileName || !contentType) {
      throw new Error('fileName and contentType are required');
    }
    
    const result = await generateUploadUrl(fileName, contentType, courseId);
    return result;
  }
}
