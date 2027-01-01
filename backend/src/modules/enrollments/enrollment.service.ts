import { Types } from 'mongoose';
import { Enrollment } from './enrollment.model';
import { Progress } from '../progress/progress.model';
import { Course } from '../courses/course.model';
import { Section } from '../sections/section.model';
import { Lesson } from '../lessons/lesson.model';
import { Errors } from '../../common/errors/AppError';

export interface MarkLessonDoneOptions {
  allowQuizSystemMark?: boolean;
  forceCompleted?: boolean;
}

export class EnrollmentService {
  /**
   * Lấy danh sách các khóa học mà học viên đã ghi danh (kèm tiến độ %)
   */
  static async getMyCourses(userId: string) {
    const enrollments = await Enrollment.find({
      userId,
      status: { $in: ['active', 'completed'] },
    })
      .populate({
        path: 'courseId',
        select: 'title slug thumbnail shortDescription totalLessons level',
        populate: { path: 'instructorId', select: 'profile.firstName profile.lastName profile.avatar' },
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
        const percentage =
          totalLessons > 0 ? Math.min(100, Math.round((completedCount / totalLessons) * 100)) : 0;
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

    if (!Types.ObjectId.isValid(courseId)) {
      return false;
    }

    const course = await Course.findById(courseId);
    if (course && course.instructorId.toString() === userId) {
      return true;
    }

    const enrollment = await Enrollment.findOne({
      userId,
      courseId,
      status: { $in: ['active', 'completed'] },
    });
    return !!enrollment;
  }

  /**
   * Lấy chi tiết tiến độ học tập của học viên trong khóa học (kèm trạng thái mở khóa Quiz)
   */
  static async getCourseProgress(userId: string, courseId: string, role?: string) {
    if (!Types.ObjectId.isValid(courseId)) {
      throw Errors.badRequest('ID khóa học không hợp lệ');
    }

    const course = await Course.findById(courseId).lean();
    if (!course) {
      throw Errors.notFound('Khóa học');
    }

    const isOwner = course.instructorId.toString() === userId;
    const isAdmin = role === 'admin' || role === 'super_admin';

    let enrollment: any = null;
    if (!isOwner && !isAdmin) {
      enrollment = await Enrollment.findOne({
        userId,
        courseId,
        status: { $in: ['active', 'completed'] },
      });
      if (!enrollment) {
        throw Errors.forbidden('Bạn chưa đăng ký khóa học này');
      }
    } else {
      enrollment = await Enrollment.findOne({ userId, courseId });
    }

    const [courseLessons, courseSections, progressRecords] = await Promise.all([
      Lesson.find({ courseId }).select('_id type sectionId').lean(),
      Section.find({ courseId }).select('_id').lean(),
      Progress.find({ userId, courseId }),
    ]);

    const validLessonIdSet = new Set(courseLessons.map((l) => l._id.toString()));

    const completedLessonIds = progressRecords
      .filter((p) => {
        if (!p.completed) return false;
        return validLessonIdSet.size === 0 || validLessonIdSet.has(p.lessonId.toString());
      })
      .map((p) => p.lessonId.toString());

    const completedSet = new Set(completedLessonIds);
    const nonQuizLessons = courseLessons.filter((l) => l.type !== 'quiz');
    const nonQuizTotalLessons = nonQuizLessons.length;
    const nonQuizCompletedCount = nonQuizLessons.filter((l) =>
      completedSet.has(l._id.toString())
    ).length;
    const canTakeQuiz = nonQuizTotalLessons === 0 || nonQuizCompletedCount >= nonQuizTotalLessons;

    // Tính trạng thái mở khóa bài kiểm tra Quiz độc lập theo từng chương (sectionId)
    const sectionQuizUnlockStatus: Record<
      string,
      { totalContentLessons: number; completedContentLessons: number; canTakeQuiz: boolean }
    > = {};

    for (const sec of courseSections) {
      sectionQuizUnlockStatus[sec._id.toString()] = {
        totalContentLessons: 0,
        completedContentLessons: 0,
        canTakeQuiz: true,
      };
    }

    for (const les of nonQuizLessons) {
      const secId = les.sectionId?.toString();
      if (!secId) continue;
      if (!sectionQuizUnlockStatus[secId]) {
        sectionQuizUnlockStatus[secId] = {
          totalContentLessons: 0,
          completedContentLessons: 0,
          canTakeQuiz: true,
        };
      }
      sectionQuizUnlockStatus[secId].totalContentLessons += 1;
      if (completedSet.has(les._id.toString())) {
        sectionQuizUnlockStatus[secId].completedContentLessons += 1;
      }
    }

    for (const secId of Object.keys(sectionQuizUnlockStatus)) {
      const entry = sectionQuizUnlockStatus[secId];
      entry.canTakeQuiz =
        entry.totalContentLessons === 0 ||
        entry.completedContentLessons >= entry.totalContentLessons;
    }

    const totalLessons = courseLessons.length || course.totalLessons || 0;
    const completedCount = completedLessonIds.length;
    const percentage =
      totalLessons > 0 ? Math.min(100, Math.round((completedCount / totalLessons) * 100)) : 0;

    return {
      courseId,
      completedLessonIds,
      totalLessons,
      completedCount,
      percentage,
      nonQuizTotalLessons,
      nonQuizCompletedCount,
      canTakeQuiz,
      sectionQuizUnlockStatus,
      progressRecords,
      lastAccessedAt: enrollment?.lastAccessedAt || new Date(),
    };
  }

  /**
   * Cập nhật tiến độ: Học viên tự tích/bỏ tích trạng thái hoàn thành của 1 bài học nội dung
   * (Riêng bài Quiz chỉ hệ thống QuizService.submitQuiz khi đạt điểm mới được phép đánh dấu hoàn thành).
   */
  static async markLessonAsDone(
    userId: string,
    courseId: string,
    lessonId: string,
    role?: string,
    options?: MarkLessonDoneOptions
  ) {
    if (!Types.ObjectId.isValid(courseId) || !Types.ObjectId.isValid(lessonId)) {
      throw Errors.badRequest('ID khóa học hoặc bài học không hợp lệ');
    }

    const [course, lesson] = await Promise.all([
      Course.findById(courseId),
      Lesson.findOne({ _id: lessonId, courseId }).select('_id type').lean(),
    ]);

    if (!course) {
      throw Errors.notFound('Khóa học');
    }
    if (!lesson) {
      throw Errors.notFound('Bài học');
    }

    if (lesson.type === 'quiz' && !options?.allowQuizSystemMark) {
      throw Errors.forbidden(
        'Không thể tự đánh dấu hoàn thành bài kiểm tra. Bạn cần nộp bài và đạt điểm yêu cầu.'
      );
    }

    const isAdmin = role === 'admin' || role === 'super_admin';

    // 1. Kiểm tra enrollment (hoặc auto-enroll nếu là admin)
    let enrollment = await Enrollment.findOne({
      userId,
      courseId,
      status: { $in: ['active', 'completed'] },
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
        throw Errors.forbidden('Bạn chưa đăng ký khóa học này');
      }
    }

    // 2. Xác định trạng thái hoàn thành mới (idempotent khi forceCompleted=true, ngược lại toggle)
    const existingProgress = await Progress.findOne({ userId, courseId, lessonId });
    const isCurrentlyCompleted = existingProgress?.completed || false;
    const nextCompletedState =
      options?.forceCompleted === true ? true : !isCurrentlyCompleted;

    // Bảo toàn videoProgress & lastPosition đã lưu, chỉ cập nhật completed / completedAt
    const progress = await Progress.findOneAndUpdate(
      { userId, courseId, lessonId },
      {
        $set: {
          completed: nextCompletedState,
          completedAt: nextCompletedState ? existingProgress?.completedAt || new Date() : null,
        },
        $setOnInsert: {
          videoProgress: 0,
          lastPosition: 0,
        },
      },
      { new: true, upsert: true }
    );

    // 3. Cập nhật lastAccessedAt & trạng thái hoàn thành tổng thể của khóa học dựa trên bài học thực tế
    enrollment.lastAccessedAt = new Date();

    const courseLessons = await Lesson.find({ courseId }).select('_id').lean();
    const validLessonIds = courseLessons.map((l) => l._id);
    const validTotalLessons = validLessonIds.length;

    if (validTotalLessons > 0) {
      const completedValidCount = await Progress.countDocuments({
        userId,
        courseId,
        lessonId: { $in: validLessonIds },
        completed: true,
      });
      if (completedValidCount >= validTotalLessons) {
        enrollment.completedAt = enrollment.completedAt || new Date();
        enrollment.status = 'completed';
      } else {
        enrollment.completedAt = null as any;
        enrollment.status = 'active';
      }
    }
    await enrollment.save();

    return progress;
  }

  /**
   * Lưu vị trí thời gian xem video hiện tại (lastPosition giây & % videoProgress).
   * Tuyệt đối KHÔNG tự động đặt completed = true kể cả khi xem đạt 100%.
   */
  static async updateVideoProgress(
    userId: string,
    courseId: string,
    lessonId: string,
    lastPosition: number,
    duration?: number,
    role?: string
  ) {
    if (!Types.ObjectId.isValid(courseId) || !Types.ObjectId.isValid(lessonId)) {
      throw Errors.badRequest('ID khóa học hoặc bài học không hợp lệ');
    }

    const [course, lesson] = await Promise.all([
      Course.findById(courseId).select('instructorId totalLessons').lean(),
      Lesson.findOne({ _id: lessonId, courseId }).select('_id').lean(),
    ]);

    if (!course) {
      throw Errors.notFound('Khóa học');
    }
    if (!lesson) {
      throw Errors.notFound('Bài học');
    }

    const isOwner = course.instructorId.toString() === userId;
    const isAdmin = role === 'admin' || role === 'super_admin';

    const safePosition = Math.max(0, Math.floor(Number(lastPosition) || 0));
    let computedPct = 0;
    if (duration && duration > 0) {
      computedPct = Math.min(100, Math.max(0, Math.round((safePosition / duration) * 100)));
    }

    const enrollment = await Enrollment.findOne({
      userId,
      courseId,
      status: { $in: ['active', 'completed'] },
    });

    if (!enrollment) {
      if (isOwner || isAdmin) {
        // Chế độ xem trước/kiểm duyệt (Inspector mode): không ghi rác Progress vào DB
        return {
          completed: false,
          lastPosition: safePosition,
          videoProgress: computedPct,
        };
      }
      throw Errors.forbidden('Bạn chưa đăng ký khóa học này');
    }

    enrollment.lastAccessedAt = new Date();
    await enrollment.save();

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
