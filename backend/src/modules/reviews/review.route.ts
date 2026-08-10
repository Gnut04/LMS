import { Router } from 'express';
import { ReviewController } from './review.controller';
import { protect } from '../../middleware/auth.middleware';

const router = Router({ mergeParams: true });

// Public: Lấy danh sách đánh giá của khóa học
router.get('/', ReviewController.getCourseReviews);

// Protected: Lấy đánh giá của bản thân
router.get('/my-review', protect, ReviewController.getMyReview);

// Protected: Gửi hoặc cập nhật đánh giá
router.post('/', protect, ReviewController.submitReview);

export default router;
