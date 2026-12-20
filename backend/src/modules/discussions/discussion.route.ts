import { Router } from 'express';
import { DiscussionController } from './discussion.controller';
import { protect, protectOptional } from '../../middleware/auth.middleware';
import { authorize } from '../../middleware/rbac.middleware';
import { ROLES } from '../../common/constants/roles';

const router: Router = Router({ mergeParams: true });

// Instructor Q&A Inbox (đặt TRƯỚC các dynamic route /:id)
router.get(
  '/instructor/inbox',
  protect,
  authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  DiscussionController.getInstructorInbox
);

// Lấy danh sách thảo luận của bài học (cho phép cả xem thử)
router.get('/', protectOptional, DiscussionController.getLessonDiscussions);

// Đặt câu hỏi hoặc trả lời trong bài học (yêu cầu đăng nhập)
router.post('/', protect, DiscussionController.createDiscussion);

// Ghim / bỏ ghim câu hỏi gốc (chỉ Giảng viên sở hữu khóa học hoặc Admin)
router.patch(
  '/:id/pin',
  protect,
  authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  DiscussionController.togglePin
);

// Xóa câu hỏi / trả lời
router.delete('/:id', protect, DiscussionController.deleteDiscussion);

export default router;
