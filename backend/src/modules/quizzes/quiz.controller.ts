/**
 * backend/src/modules/quizzes/quiz.controller.ts
 */

import { Request, Response, NextFunction } from 'express';
import { QuizService } from './quiz.service';

export class QuizController {
  /**
   * Lấy đề thi trắc nghiệm theo bài học
   * GET /api/v1/quizzes/lesson/:lessonId
   */
  static async getQuiz(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lessonId = String(req.params.lessonId || '');
      const user = (req as any).user;
      const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';

      const quiz = await QuizService.getQuizByLessonId(lessonId, !isAdmin, {
        userId: String(user?.userId || ''),
        role: String(user?.role || 'student'),
      });

      res.status(200).json({
        success: true,
        data: quiz,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Giảng viên lưu bộ câu hỏi bài kiểm tra
   * POST /api/v1/quizzes/lesson/:lessonId
   */
  static async saveQuiz(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lessonId = String(req.params.lessonId || '');
      const user = (req as any).user;
      const userId = String(user.userId);
      const { title, description, passingScore, questions } = req.body;

      const quiz = await QuizService.saveQuiz(
        userId,
        lessonId,
        {
          title,
          description,
          passingScore,
          questions,
        },
        user.role
      );

      res.status(200).json({
        success: true,
        message: 'Lưu bộ câu hỏi bài kiểm tra thành công',
        data: quiz,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Học viên nộp bài kiểm tra & Chấm điểm
   * POST /api/v1/quizzes/lesson/:lessonId/submit
   */
  static async submitQuiz(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lessonId = String(req.params.lessonId || '');
      const userId = (req as any).user.userId;
      const { answers } = req.body; // { questionId: selectedIndex }

      const result = await QuizService.submitQuiz(userId, lessonId, answers || {});

      res.status(200).json({
        success: true,
        message: result.passed
          ? `Chúc mừng! Bạn đã đạt ${result.scorePercentage}% bài kiểm tra cuối khóa và hoàn thành khóa học!`
          : 'Bạn chưa đạt điểm yêu cầu của bài kiểm tra. Hãy ôn tập lại và thử lại nhé!',
        data: result,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Học viên xem lịch sử các lượt làm bài kiểm tra của chính mình
   * GET /api/v1/quizzes/lesson/:lessonId/my-attempts
   */
  static async getMyAttempts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lessonId = String(req.params.lessonId || '');
      const userId = String((req as any).user.userId);
      const data = await QuizService.getMyQuizAttempts(userId, lessonId);
      res.status(200).json({
        success: true,
        data,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Học viên xem chi tiết 1 lượt làm bài kiểm tra của chính mình (Strict Answer Reveal)
   * GET /api/v1/quizzes/lesson/:lessonId/my-attempts/:attemptId
   */
  static async getMyAttemptDetail(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lessonId = String(req.params.lessonId || '');
      const attemptId = String(req.params.attemptId || '');
      const userId = String((req as any).user.userId);
      const data = await QuizService.getMyQuizAttemptDetail(userId, lessonId, attemptId);
      res.status(200).json({
        success: true,
        data,
      });
    } catch (error: any) {
      next(error);
    }
  }
}
