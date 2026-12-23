import { Discussion } from './discussion.model';
import { Course } from '../courses/course.model';
import { Lesson } from '../lessons/lesson.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { NotificationService } from '../notifications/notification.service';
import { AuditLogService, AUDIT_ACTIONS } from '../system/auditLog.service';
import { Errors } from '../../common/errors/AppError';

export class DiscussionService {
  /**
   * Lấy danh sách câu hỏi và phản hồi của bài học
   */
  static async getLessonDiscussions(lessonId: string) {
    // 1. Lấy danh sách câu hỏi gốc (top-level questions)
    const questions = await Discussion.find({ lessonId, parentId: null })
      .populate('userId', 'profile.firstName profile.lastName avatar email role')
      .sort({ isPinned: -1, createdAt: -1 })
      .lean();

    const questionIds = questions.map((q) => q._id);

    // 2. Lấy tất cả câu trả lời (replies) của các câu hỏi này
    const replies = await Discussion.find({ parentId: { $in: questionIds } })
      .populate('userId', 'profile.firstName profile.lastName avatar email role')
      .sort({ createdAt: 1 })
      .lean();

    // 3. Gắn replies vào từng câu hỏi tương ứng
    const nestedDiscussions = questions.map((q: any) => {
      const questionReplies = replies.filter(
        (r) => r.parentId?.toString() === q._id.toString()
      );
      return {
        ...q,
        replies: questionReplies,
        replyCount: questionReplies.length,
      };
    });

    const totalCount = questions.length + replies.length;

    return {
      discussions: nestedDiscussions,
      totalQuestions: questions.length,
      totalCount,
    };
  }

  /**
   * Đặt câu hỏi mới hoặc trả lời câu hỏi
   */
  static async createDiscussion(
    userId: string,
    userRole: string,
    data: { courseId: string; lessonId: string; content: string; parentId?: string }
  ) {
    const { courseId, lessonId, content, parentId } = data;

    if (!content || !content.trim()) {
      throw new Error('Nội dung thảo luận không được để trống');
    }

    // 1. Kiểm tra quyền truy cập (học viên đã ghi danh hoặc giảng viên/admin)
    const isAdmin = userRole === 'admin' || userRole === 'super_admin';
    const course = await Course.findById(courseId);
    if (!course) throw new Error('Khóa học không tồn tại');

    const isInstructor = course.instructorId.toString() === userId;

    if (!isAdmin && !isInstructor) {
      const enrollment = await Enrollment.findOne({
        userId,
        courseId,
        status: { $in: ['active', 'completed'] },
      });

      // Nếu chưa ghi danh, kiểm tra xem bài học có preview không
      if (!enrollment) {
        const lesson = await Lesson.findById(lessonId);
        if (!lesson?.isPreview) {
          throw new Error('Bạn cần đăng ký khóa học để có thể tham gia thảo luận');
        }
      }
    }

    // 2. Tạo câu hỏi / trả lời
    const discussion = await Discussion.create({
      courseId,
      lessonId,
      userId,
      content: content.trim(),
      parentId: parentId || null,
    });

    // 3. Kích hoạt thông báo tương ứng
    if (parentId) {
      // Phản hồi một câu hỏi: Thông báo cho tác giả câu hỏi gốc
      const parentDiscussion = await Discussion.findById(parentId);
      if (parentDiscussion && parentDiscussion.userId.toString() !== userId) {
        await NotificationService.createNotification({
          userId: parentDiscussion.userId.toString(),
          title: 'Có phản hồi mới về câu hỏi của bạn!',
          message: `Một câu hỏi của bạn trong khóa học "${course.title}" vừa nhận được câu trả lời mới.`,
          type: 'qa_reply',
          link: `/courses/${course.slug}/learn`,
        });
      }
    } else {
      // Đặt câu hỏi mới: Thông báo cho Giảng viên nếu người hỏi không phải là giảng viên
      if (!isInstructor) {
        await NotificationService.createNotification({
          userId: course.instructorId.toString(),
          title: 'Học viên đặt câu hỏi thảo luận mới',
          message: `Học viên vừa gửi một thắc mắc mới trong khóa học "${course.title}".`,
          type: 'qa_question',
          link: `/courses/${course.slug}/learn`,
        });
      }
    }

    const populatedDiscussion = await Discussion.findById(discussion._id)
      .populate('userId', 'profile.firstName profile.lastName avatar email role')
      .lean();

    return populatedDiscussion;
  }

  /**
   * Xóa câu hỏi / câu trả lời
   */
  static async deleteDiscussion(
    userId: string,
    userRole: string,
    discussionId: string,
    auditMeta?: { ip?: string | null; userAgent?: string | null }
  ) {
    if (!discussionId || !/^[0-9a-fA-F]{24}$/.test(discussionId)) {
      throw Errors.badRequest('Mã thảo luận không hợp lệ');
    }

    const discussion = await Discussion.findById(discussionId);
    if (!discussion) throw Errors.notFound('Thảo luận');

    const isAdmin = userRole === 'admin' || userRole === 'super_admin';
    const isAuthor = discussion.userId.toString() === userId;

    let isCourseInstructor = false;
    if (!isAuthor && !isAdmin) {
      const course = await Course.findById(discussion.courseId);
      if (course && course.instructorId.toString() === userId) {
        isCourseInstructor = true;
      }
    }

    if (!isAuthor && !isAdmin && !isCourseInstructor) {
      throw Errors.forbidden('Bạn không có quyền xóa thảo luận này');
    }

    // Xóa thảo luận và các phản hồi con (nếu có)
    await Discussion.deleteMany({
      $or: [{ _id: discussionId }, { parentId: discussionId }],
    });

    if (isAdmin) {
      await AuditLogService.record({
        userId,
        action: AUDIT_ACTIONS.DISCUSSION_DELETE,
        resource: 'discussion',
        resourceId: discussion._id.toString(),
        changes: {
          before: {
            courseId: discussion.courseId.toString(),
            lessonId: discussion.lessonId.toString(),
            authorId: discussion.userId.toString(),
            content: discussion.content,
          },
          after: null,
        },
        ip: auditMeta?.ip,
        userAgent: auditMeta?.userAgent,
        status: 'success',
      });
    }

    return { success: true, message: 'Đã xóa thảo luận thành công' };
  }

  /**
   * Trung tâm Hỏi đáp (Inbox) dành cho Giảng viên:
   * Liệt kê câu hỏi gốc trên tất cả khóa học thuộc giảng viên, lọc theo courseId & trạng thái trả lời
   */
  static async getInstructorInbox(
    instructorId: string,
    query: {
      courseId?: string;
      status?: 'unanswered' | 'answered' | 'all';
      page?: number;
      limit?: number;
    }
  ) {
    const courses = await Course.find({ instructorId })
      .select('_id title slug')
      .lean();

    const ownedCourseIds = courses.map((c) => c._id.toString());
    let targetCourseIds = ownedCourseIds;

    if (query.courseId && query.courseId !== 'all') {
      if (!ownedCourseIds.includes(query.courseId)) {
        return {
          items: [],
          courses,
          summary: { totalAll: 0, unansweredCount: 0, answeredCount: 0 },
          pagination: { total: 0, page: Number(query.page) || 1, limit: Number(query.limit) || 15, totalPages: 0 },
        };
      }
      targetCourseIds = [query.courseId];
    }

    if (targetCourseIds.length === 0) {
      return {
        items: [],
        courses: [],
        summary: { totalAll: 0, unansweredCount: 0, answeredCount: 0 },
        pagination: { total: 0, page: Number(query.page) || 1, limit: Number(query.limit) || 15, totalPages: 0 },
      };
    }

    const rootQuestions = await Discussion.find({
      courseId: { $in: targetCourseIds },
      parentId: null,
    })
      .populate('userId', 'profile.firstName profile.lastName avatar email role')
      .populate('courseId', 'title slug instructorId')
      .populate('lessonId', 'title order')
      .sort({ isPinned: -1, createdAt: -1 })
      .lean();

    const questionIds = rootQuestions.map((q) => q._id);
    const replies =
      questionIds.length > 0
        ? await Discussion.find({ parentId: { $in: questionIds } })
            .populate('userId', 'profile.firstName profile.lastName avatar email role')
            .sort({ createdAt: 1 })
            .lean()
        : [];

    const enriched = rootQuestions.map((q: any) => {
      const qReplies = replies.filter((r) => r.parentId?.toString() === q._id.toString());
      const courseOwnerId = q.courseId?.instructorId?.toString() || instructorId;
      const isAnswered = qReplies.some((r: any) => {
        const replyUid = r.userId?._id?.toString() || r.userId?.toString();
        const replyRole = r.userId?.role;
        return replyUid === courseOwnerId || replyRole === 'admin' || replyRole === 'super_admin';
      });
      return {
        ...q,
        replies: qReplies,
        replyCount: qReplies.length,
        isAnswered,
      };
    });

    const totalAll = enriched.length;
    const answeredCount = enriched.filter((item) => item.isAnswered).length;
    const unansweredCount = totalAll - answeredCount;

    const statusFilter = query.status || 'all';
    const filtered =
      statusFilter === 'unanswered'
        ? enriched.filter((item) => !item.isAnswered)
        : statusFilter === 'answered'
        ? enriched.filter((item) => item.isAnswered)
        : enriched;

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 15));
    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return {
      items,
      courses,
      summary: {
        totalAll,
        unansweredCount,
        answeredCount,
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
   * Ghim / bỏ ghim câu hỏi gốc (chỉ Giảng viên sở hữu khóa học hoặc Admin)
   */
  static async togglePinDiscussion(userId: string, userRole: string, discussionId: string) {
    if (!discussionId || !/^[0-9a-fA-F]{24}$/.test(discussionId)) {
      throw Errors.badRequest('Mã thảo luận không hợp lệ');
    }

    const discussion = await Discussion.findById(discussionId);
    if (!discussion) {
      throw Errors.notFound('Thảo luận');
    }

    if (discussion.parentId) {
      throw Errors.badRequest('Chỉ có thể ghim câu hỏi gốc, không thể ghim phản hồi con');
    }

    const course = await Course.findById(discussion.courseId).select('instructorId').lean();
    if (!course) {
      throw Errors.notFound('Khóa học');
    }

    const isAdmin = userRole === 'admin' || userRole === 'super_admin';
    const isOwner = course.instructorId.toString() === userId;
    if (!isAdmin && !isOwner) {
      throw Errors.forbidden('Bạn không có quyền ghim câu hỏi trong khóa học này');
    }

    discussion.isPinned = !discussion.isPinned;
    await discussion.save();

    return discussion;
  }
}
