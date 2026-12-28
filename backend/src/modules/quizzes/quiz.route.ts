/**
 * backend/src/modules/quizzes/quiz.route.ts
 */

import { Router } from 'express';
import { QuizController } from './quiz.controller';
import { protect } from '../../middleware/auth.middleware';
import { authorize } from '../../middleware/rbac.middleware';
import { ROLES } from '../../common/constants/roles';

const router: Router = Router();

// Chi tiết 1 lượt làm bài kiểm tra của chính học viên (phải đặt trước /lesson/:lessonId)
router.get('/lesson/:lessonId/my-attempts/:attemptId', protect, QuizController.getMyAttemptDetail);

// Lịch sử làm bài kiểm tra của chính học viên
router.get('/lesson/:lessonId/my-attempts', protect, QuizController.getMyAttempts);

// Lấy đề bài kiểm tra (Học viên & Giảng viên)
router.get('/lesson/:lessonId', protect, QuizController.getQuiz);

// Nộp bài làm trắc nghiệm (Học viên)
router.post('/lesson/:lessonId/submit', protect, QuizController.submitQuiz);

// Giảng viên lưu bộ câu hỏi
router.post(
  '/lesson/:lessonId',
  protect,
  authorize(ROLES.INSTRUCTOR, ROLES.ADMIN, ROLES.SUPER_ADMIN),
  QuizController.saveQuiz
);

export default router;
