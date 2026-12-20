import { Router } from 'express';
import { ReviewController } from './review.controller';
import { protect } from '../../middleware/auth.middleware';
import { authorize } from '../../middleware/rbac.middleware';
import { isCourseInstructor } from '../../middleware/ownership.middleware';
import { ROLES } from '../../common/constants/roles';

const router: Router = Router({ mergeParams: true });

// Public: Lấy danh sách đánh giá của khóa học
router.get('/', ReviewController.getCourseReviews);

// Protected: Lấy đánh giá của bản thân
router.get('/my-review', protect, ReviewController.getMyReview);

// Protected: Gửi hoặc cập nhật đánh giá
router.post('/', protect, ReviewController.submitReview);

// Instructor / Admin: Phản hồi chính thức đánh giá của học viên (chống IDOR bằng isCourseInstructor + review.courseId === courseId)
router.patch(
  '/:reviewId/reply',
  protect,
  authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  isCourseInstructor,
  ReviewController.replyToReview
);

export default router;
