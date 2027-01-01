import { Types } from 'mongoose';
import { Review } from './review.model';
import { Course } from '../courses/course.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { NotificationService } from '../notifications/notification.service';
import { Errors } from '../../common/errors/AppError';

export class ReviewService {
  /**
   * Phân giải Course ID từ ObjectId hoặc slug
   */
  private static async resolveCourseId(courseIdOrSlug: string): Promise<string> {
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(courseIdOrSlug);
    if (isObjectId) return courseIdOrSlug;

    const course = await Course.findOne({ slug: courseIdOrSlug });
    if (!course) throw Errors.notFound('Khóa học');
    return course._id.toString();
  }

  /**
   * Tạo hoặc Cập nhật đánh giá của học viên
   */
  static async createOrUpdateReview(
    userId: string,
    courseIdOrSlug: string,
    data: { rating: number; comment?: string }
  ) {
    const courseId = await this.resolveCourseId(courseIdOrSlug);
    const { rating, comment } = data;

    if (!rating || rating < 1 || rating > 5) {
      throw Errors.badRequest('Số sao đánh giá phải nằm trong khoảng từ 1 đến 5.');
    }

    const course = await Course.findById(courseId);
    if (!course) throw Errors.notFound('Khóa học');

    const isInstructor = course.instructorId.toString() === userId;
    if (isInstructor) {
      throw Errors.forbidden('Giảng viên không thể tự đánh giá khóa học của chính mình.');
    }

    const now = new Date();
    const enrollment = await Enrollment.findOne({
      userId,
      courseId,
      status: { $in: ['active', 'completed'] },
      $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
    });
    if (!enrollment) {
      throw Errors.forbidden('Bạn cần đăng ký khóa học để có thể gửi đánh giá');
    }

    const existingReview = await Review.findOne({ userId, courseId }).select('_id').lean();

    // 2. Lưu hoặc cập nhật review
    const review = await Review.findOneAndUpdate(
      { userId, courseId },
      { rating: Math.round(rating), comment: comment?.trim() || '' },
      { upsert: true, new: true, runValidators: true }
    );

    // 3. Tự động tính toán lại điểm rating và ratingCount cho Course
    const allReviews = await Review.find({ courseId });
    const totalReviews = allReviews.length;
    const sumRating = allReviews.reduce((sum, r) => sum + r.rating, 0);
    const avgRating = totalReviews > 0 ? parseFloat((sumRating / totalReviews).toFixed(1)) : 0;

    await Course.findByIdAndUpdate(courseId, {
      rating: avgRating,
      ratingCount: totalReviews,
    });

    // 4. Thông báo cho Giảng viên khi có đánh giá mới (tránh spam khi học viên chỉ chỉnh sửa đánh giá cũ)
    if (!existingReview && course.instructorId.toString() !== userId) {
      await NotificationService.createNotification({
        userId: course.instructorId.toString(),
        title: 'Đánh giá mới cho khóa học của bạn',
        message: `Học viên vừa gửi đánh giá ${review.rating} sao cho khóa học "${course.title}".`,
        type: 'course_review',
        link: `/instructor/reviews?reviewId=${review._id.toString()}`,
      });
    }

    return {
      review,
      courseStats: {
        rating: avgRating,
        ratingCount: totalReviews,
      },
    };
  }

  /**
   * Lấy danh sách đánh giá của khóa học kèm thống kê phân bổ sao
   */
  static async getCourseReviews(courseIdOrSlug: string, page = 1, limit = 20, focusId?: string) {
    const courseId = await this.resolveCourseId(courseIdOrSlug);

    const safePage = Math.max(1, Math.floor(Number(page)) || 1);
    const safeLimit = Math.min(50, Math.max(1, Math.floor(Number(limit)) || 20));
    const skip = (safePage - 1) * safeLimit;

    const [reviews, total, allReviews] = await Promise.all([
      Review.find({ courseId })
        .populate('userId', 'profile.firstName profile.lastName profile.avatar role')
        .populate('instructorReply.repliedBy', 'profile.firstName profile.lastName profile.avatar role')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .lean(),
      Review.countDocuments({ courseId }),
      Review.find({ courseId }).select('rating').lean(),
    ]);

    let finalReviews: any[] = reviews;
    if (
      safePage === 1 &&
      focusId &&
      Types.ObjectId.isValid(focusId) &&
      !reviews.some((r: any) => r._id.toString() === focusId)
    ) {
      const focused = await Review.findOne({ _id: focusId, courseId })
        .populate('userId', 'profile.firstName profile.lastName profile.avatar role')
        .populate('instructorReply.repliedBy', 'profile.firstName profile.lastName profile.avatar role')
        .lean();
      if (focused) {
        finalReviews = [focused, ...reviews];
      }
    }

    // Thống kê phân bổ sao (5★, 4★, 3★, 2★, 1★)
    const breakdown: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let sumRating = 0;

    allReviews.forEach((r) => {
      if (r.rating >= 1 && r.rating <= 5) {
        breakdown[r.rating] = (breakdown[r.rating] || 0) + 1;
        sumRating += r.rating;
      }
    });

    const averageRating = total > 0 ? parseFloat((sumRating / total).toFixed(1)) : 0;

    return {
      reviews: finalReviews,
      stats: {
        totalReviews: total,
        averageRating,
        breakdown,
      },
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(total / Number(limit)),
      },
    };
  }

  /**
   * Lấy đánh giá của chính người dùng hiện tại
   */
  static async getMyReview(userId: string, courseIdOrSlug: string) {
    const courseId = await this.resolveCourseId(courseIdOrSlug);
    const review = await Review.findOne({ userId, courseId }).lean();
    return review;
  }

  /**
   * Trung tâm Quản lý Đánh giá (Reviews Center) cho Giảng viên
   */
  static async getInstructorReviews(
    instructorId: string,
    query: {
      courseId?: string;
      rating?: number;
      replied?: 'true' | 'false' | 'all';
      page?: number;
      limit?: number;
      focusId?: string;
    }
  ) {
    const courses = await Course.find({ instructorId })
      .select('_id title slug thumbnail')
      .lean();

    const ownedCourseIds = courses.map((c) => c._id.toString());
    let targetCourseIds = ownedCourseIds;

    if (query.courseId && query.courseId !== 'all') {
      if (!ownedCourseIds.includes(query.courseId)) {
        return {
          reviews: [],
          courses,
          summary: { totalAll: 0, repliedCount: 0, unrepliedCount: 0, averageRating: 0 },
          pagination: { total: 0, page: Number(query.page) || 1, limit: Number(query.limit) || 15, totalPages: 0 },
        };
      }
      targetCourseIds = [query.courseId];
    }

    if (targetCourseIds.length === 0) {
      return {
        reviews: [],
        courses: [],
        summary: { totalAll: 0, repliedCount: 0, unrepliedCount: 0, averageRating: 0 },
        pagination: { total: 0, page: Number(query.page) || 1, limit: Number(query.limit) || 15, totalPages: 0 },
      };
    }

    const baseFilter: any = { courseId: { $in: targetCourseIds } };
    const allMatchingCourseReviews = await Review.find(baseFilter)
      .select('rating instructorReply')
      .lean();

    const totalAll = allMatchingCourseReviews.length;
    const repliedCount = allMatchingCourseReviews.filter(
      (r) => Boolean(r.instructorReply?.content?.trim())
    ).length;
    const unrepliedCount = totalAll - repliedCount;
    const averageRating =
      totalAll > 0
        ? Number(
          (
            allMatchingCourseReviews.reduce((acc, r) => acc + (r.rating || 0), 0) / totalAll
          ).toFixed(1)
        )
        : 0;

    const filter: any = { ...baseFilter };
    if (query.rating && Number(query.rating) >= 1 && Number(query.rating) <= 5) {
      filter.rating = Math.round(Number(query.rating));
    }
    if (query.replied === 'true') {
      filter['instructorReply.content'] = { $exists: true, $nin: [null, ''] };
    } else if (query.replied === 'false') {
      filter.$or = [
        { instructorReply: null },
        { instructorReply: { $exists: false } },
        { 'instructorReply.content': { $in: [null, ''] } },
      ];
    }

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 15));
    const skip = (page - 1) * limit;

    const [reviews, total] = await Promise.all([
      Review.find(filter)
        .populate('userId', 'profile.firstName profile.lastName profile.avatar role')
        .populate('courseId', 'title slug thumbnail')
        .populate('instructorReply.repliedBy', 'profile.firstName profile.lastName profile.avatar role')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Review.countDocuments(filter),
    ]);

    let finalReviews: any[] = reviews;
    const focusId = query.focusId;
    if (
      page === 1 &&
      focusId &&
      Types.ObjectId.isValid(focusId) &&
      !reviews.some((r: any) => r._id.toString() === focusId)
    ) {
      const focused = await Review.findOne({ _id: focusId, ...baseFilter })
        .populate('userId', 'profile.firstName profile.lastName profile.avatar role')
        .populate('courseId', 'title slug thumbnail')
        .populate('instructorReply.repliedBy', 'profile.firstName profile.lastName profile.avatar role')
        .lean();
      if (focused) {
        finalReviews = [focused, ...reviews];
      }
    }

    return {
      reviews: finalReviews,
      courses,
      summary: {
        totalAll,
        repliedCount,
        unrepliedCount,
        averageRating,
      },
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Giảng viên phản hồi chính thức đánh giá của học viên (Chống IDOR)
   */
  static async replyToReview(
    instructorId: string,
    userRole: string,
    courseId: string,
    reviewId: string,
    content: string
  ) {
    if (!courseId || !/^[0-9a-fA-F]{24}$/.test(courseId)) {
      throw Errors.badRequest('Mã khóa học không hợp lệ');
    }
    if (!reviewId || !/^[0-9a-fA-F]{24}$/.test(reviewId)) {
      throw Errors.badRequest('Mã đánh giá không hợp lệ');
    }

    const trimmed = typeof content === 'string' ? content.trim() : '';
    if (!trimmed) {
      throw Errors.badRequest('Nội dung phản hồi đánh giá không được để trống');
    }
    if (trimmed.length > 1000) {
      throw Errors.badRequest('Nội dung phản hồi không được vượt quá 1000 ký tự');
    }

    const course = await Course.findById(courseId).select('title slug instructorId').lean();
    if (!course) {
      throw Errors.notFound('Khóa học');
    }

    const isAdmin = userRole === 'admin' || userRole === 'super_admin';
    if (!isAdmin && course.instructorId.toString() !== instructorId) {
      throw Errors.forbidden('Bạn không có quyền phản hồi đánh giá của khóa học này');
    }

    // Kiểm tra reviewId thực sự thuộc đúng courseId
    const review = await Review.findOne({ _id: reviewId, courseId });
    if (!review) {
      throw Errors.notFound('Đánh giá không tồn tại trong khóa học này');
    }

    review.instructorReply = {
      content: trimmed,
      repliedAt: new Date(),
      repliedBy: new Types.ObjectId(instructorId),
    };
    await review.save();

    if (review.userId.toString() !== instructorId) {
      await NotificationService.createNotification({
        userId: review.userId.toString(),
        title: 'Giảng viên đã phản hồi đánh giá của bạn',
        message: `Giảng viên khóa học "${course.title}" vừa gửi phản hồi cho đánh giá của bạn.`,
        type: 'course_review',
        link: `/courses/${course.slug}?reviewId=${review._id.toString()}`,
      });
    }

    const populated = await Review.findById(review._id)
      .populate('userId', 'profile.firstName profile.lastName profile.avatar role')
      .populate('courseId', 'title slug thumbnail')
      .populate('instructorReply.repliedBy', 'profile.firstName profile.lastName profile.avatar role')
      .lean();

    return populated;
  }
}
