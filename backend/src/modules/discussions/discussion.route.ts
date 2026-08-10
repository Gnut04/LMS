import { Router } from 'express';
import { DiscussionController } from './discussion.controller';
import { protect, protectOptional } from '../../middleware/auth.middleware';

const router = Router({ mergeParams: true });

// Lấy danh sách thảo luận của bài học (cho phép cả xem thử)
router.get('/', protectOptional, DiscussionController.getLessonDiscussions);

// Đặt câu hỏi hoặc trả lời trong bài học (yêu cầu đăng nhập)
router.post('/', protect, DiscussionController.createDiscussion);

// Xóa câu hỏi / trả lời
router.delete('/:id', protect, DiscussionController.deleteDiscussion);

export default router;
