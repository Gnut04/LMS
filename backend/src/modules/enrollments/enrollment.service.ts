import { Enrollment } from './enrollment.model';
import { Progress } from '../progress/progress.model';
import { Course } from '../courses/course.model';
import { Lesson } from '../lessons/lesson.model';

export class EnrollmentService {
  /**
   * Lấy danh sách các khóa học mà học viên đã ghi danh (kèm tiến độ %)
   */
  static async getMyCourses(userId: string) {
    const enrollments = await Enrollment.find({ 
      userId, 
      status: { $in: ['active', 'completed'] } 
    })
      .populate({
        path: 'courseId',
        select: 'title slug thumbnail shortDescription totalLessons level',
        populate: { path: 'instructorId', select: 'profile.firstName profile.lastName avatar' }
      })
      .sort({ lastAccessedAt: -1, enrolledAt: -1 })
      .lean();

    // Tính toán tiến độ % cho từng khóa học
    const enrichedEnrollments = await Promise.all(
      enrollments.map(async (enr: any) => {
        const course = enr.courseId;
        if (!course) return enr;

        const completedCount = await Progress.countDocuments({
          userId,
          courseId: course._id,
          completed: true,
        });

        const totalLessons = course.totalLessons || 0;
        const percentage = totalLessons > 0 ? Math.min(100, Math.round((completedCount / totalLessons) * 100)) : 0;
        const isCompleted = totalLessons > 0 && completedCount >= totalLessons;

        return {
          ...enr,
          progress: {
            completedCount,
            totalLessons,
            percentage,
            isCompleted,
          },
        };
      })
    );

    return enrichedEnrollments;
  }

  /**
   * Check if a user is currently enrolled in a specific course (or is the course instructor / admin / super_admin)
   */
  static async checkEnrollment(userId: string, courseId: string, role?: string) {
    // Admin và Super Admin mặc định có quyền truy cập tất cả khóa học
    if (role === 'admin' || role === 'super_admin') {
      return true;
    }

    const course = await Course.findById(courseId);
    if (course && course.instructorId.toString() === userId) {
      return true;
    }

    const enrollment = await Enrollment.findOne({ 
      userId, 
      courseId, 
      status: { $in: ['active', 'completed'] } 
    });
    return !!enrollment;
  }

  /**
   * Lấy chi tiết tiến độ học tập của học viên trong khóa học
   */
  static async getCourseProgress(userId: string, courseId: string, role?: string) {
    const course = await Course.findById(courseId);
    const isOwner = course && course.instructorId.toString() === userId;
    const isAdmin = role === 'admin' || role === 'super_admin';

    let enrollment: any = null;
    if (!isOwner && !isAdmin) {
      enrollment = await Enrollment.findOne({ 
        userId, 
        courseId, 
        status: { $in: ['active', 'completed'] } 
      });
      if (!enrollment) throw new Error('You are not enrolled in this course');
    } else {
      enrollment = await Enrollment.findOne({ userId, courseId });
    }

    const progressRecords = await Progress.find({ userId, courseId });

    const completedLessonIds = progressRecords
      .filter((p) => p.completed)
      .map((p) => p.lessonId.toString());

    const totalLessons = course?.totalLessons || 0;
    const completedCount = completedLessonIds.length;
    const percentage = totalLessons > 0 ? Math.min(100, Math.round((completedCount / totalLessons) * 100)) : 0;

    return {
      courseId,
      completedLessonIds,
      totalLessons,
      completedCount,
      percentage,
      progressRecords,
      lastAccessedAt: enrollment?.lastAccessedAt || new Date(),
    };
  }

  /**
   * Cập nhật tiến độ: Bật/Tắt trạng thái hoàn thành của 1 bài học (Toggle)
   */
  static async markLessonAsDone(userId: string, courseId: string, lessonId: string, role?: string) {
    const isAdmin = role === 'admin' || role === 'super_admin';

    // 1. Kiểm tra enrollment (hoặc auto-enroll nếu là admin)
    let enrollment = await Enrollment.findOne({ 
      userId, 
      courseId, 
      status: { $in: ['active', 'completed'] } 
    });

    if (!enrollment) {
      if (isAdmin) {
        enrollment = await Enrollment.create({
          userId,
          courseId,
          status: 'active',
          price: 0,
          enrolledAt: new Date(),
          lastAccessedAt: new Date(),
        });
      } else {
        throw new Error('You are not enrolled in this course');
      }
    }

    // 2. Kiểm tra trạng thái hiện tại để toggle
    const existingProgress = await Progress.findOne({ userId, courseId, lessonId });
    const isCurrentlyCompleted = existingProgress?.completed || false;
    const nextCompletedState = !isCurrentlyCompleted;

    const progress = await Progress.findOneAndUpdate(
      { userId, courseId, lessonId },
      { 
        completed: nextCompletedState, 
        completedAt: nextCompletedState ? new Date() : null,
        videoProgress: nextCompletedState ? 100 : 0
      },
      { new: true, upsert: true }
    );

    // 3. Cập nhật lastAccessedAt của Enrollment
    enrollment.lastAccessedAt = new Date();

    // 4. Cập nhật trạng thái hoàn thành tổng thể của khóa học
    const course = await Course.findById(courseId);
    if (course && course.totalLessons > 0) {
      const completedLessons = await Progress.countDocuments({ userId, courseId, completed: true });
      if (completedLessons >= course.totalLessons) {
        enrollment.completedAt = new Date();
        enrollment.status = 'completed';
      } else {
        enrollment.completedAt = null as any;
        enrollment.status = 'active';
      }
      await enrollment.save();
    }

    return progress;
  }

  /**
   * Lưu vị trí thời gian xem video hiện tại (lastPosition giây & % videoProgress)
   */
  static async updateVideoProgress(
    userId: string,
    courseId: string,
    lessonId: string,
    lastPosition: number,
    duration?: number,
    role?: string
  ) {
    const course = await Course.findById(courseId).select('instructorId totalLessons').lean();
    if (!course) {
      throw new Error('Course not found');
    }

    const isOwner = course.instructorId.toString() === userId;
    const isAdmin = role === 'admin' || role === 'super_admin';

    if (!isOwner && !isAdmin) {
      const enrollment = await Enrollment.findOne({
        userId,
        courseId,
        status: { $in: ['active', 'completed'] },
      });
      if (!enrollment) {
        throw new Error('You are not enrolled in this course');
      }
      enrollment.lastAccessedAt = new Date();
      await enrollment.save();
    }

    const safePosition = Math.max(0, Math.floor(Number(lastPosition) || 0));
    let computedPct = 0;
    if (duration && duration > 0) {
      computedPct = Math.min(100, Math.max(0, Math.round((safePosition / duration) * 100)));
    }

    const existing = await Progress.findOne({ userId, courseId, lessonId }).lean();
    const nextVideoProgress = Math.max(existing?.videoProgress || 0, computedPct);

    const progress = await Progress.findOneAndUpdate(
      { userId, courseId, lessonId },
      {
        $set: {
          lastPosition: safePosition,
          videoProgress: nextVideoProgress,
        },
        $setOnInsert: {
          completed: false,
          completedAt: null,
        },
      },
      { new: true, upsert: true }
    );

    return progress;
  }
}
