import { Discussion } from './discussion.model';
import { Course } from '../courses/course.model';
import { Lesson } from '../lessons/lesson.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { NotificationService } from '../notifications/notification.service';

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
  static async deleteDiscussion(userId: string, userRole: string, discussionId: string) {
    const discussion = await Discussion.findById(discussionId);
    if (!discussion) throw new Error('Thảo luận không tồn tại');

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
      throw new Error('Bạn không có quyền xóa thảo luận này');
    }

    // Xóa thảo luận và các phản hồi con (nếu có)
    await Discussion.deleteMany({
      $or: [{ _id: discussionId }, { parentId: discussionId }],
    });

    return { success: true, message: 'Đã xóa thảo luận thành công' };
  }
}
