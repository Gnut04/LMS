import { Review } from './review.model';
import { Course } from '../courses/course.model';
import { Enrollment } from '../enrollments/enrollment.model';

export class ReviewService {
  /**
   * Phân giải Course ID từ ObjectId hoặc slug
   */
  private static async resolveCourseId(courseIdOrSlug: string): Promise<string> {
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(courseIdOrSlug);
    if (isObjectId) return courseIdOrSlug;

    const course = await Course.findOne({ slug: courseIdOrSlug });
    if (!course) throw new Error('Course not found');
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
      throw new Error('Rating must be between 1 and 5');
    }

    // 1. Kiểm tra học viên đã ghi danh khóa học chưa (hoặc là giảng viên)
    const course = await Course.findById(courseId);
    if (!course) throw new Error('Course not found');

    const isInstructor = course.instructorId.toString() === userId;
    if (!isInstructor) {
      const enrollment = await Enrollment.findOne({
        userId,
        courseId,
        status: { $in: ['active', 'completed'] },
      });
      if (!enrollment) {
        throw new Error('Bạn cần đăng ký khóa học để có thể gửi đánh giá');
      }
    }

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
    const avgRating = totalReviews > 0 ? parseFloat((sumRating / totalReviews).toFixed(1)) : 5.0;

    await Course.findByIdAndUpdate(courseId, {
      rating: avgRating,
      ratingCount: totalReviews,
    });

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
  static async getCourseReviews(courseIdOrSlug: string, page = 1, limit = 20) {
    const courseId = await this.resolveCourseId(courseIdOrSlug);

    const skip = (Number(page) - 1) * Number(limit);

    const [reviews, total, allReviews] = await Promise.all([
      Review.find({ courseId })
        .populate('userId', 'profile.firstName profile.lastName avatar email role')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      Review.countDocuments({ courseId }),
      Review.find({ courseId }).select('rating').lean(),
    ]);

    // Thống kê phân bổ sao (5★, 4★, 3★, 2★, 1★)
    const breakdown: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let sumRating = 0;

    allReviews.forEach((r) => {
      if (r.rating >= 1 && r.rating <= 5) {
        breakdown[r.rating] = (breakdown[r.rating] || 0) + 1;
        sumRating += r.rating;
      }
    });

    const averageRating = total > 0 ? parseFloat((sumRating / total).toFixed(1)) : 5.0;

    return {
      reviews,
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
}
