/**
 * backend/src/modules/quizzes/quiz.controller.ts
 */

import { Request, Response } from 'express';
import { QuizService } from './quiz.service';

export class QuizController {
  /**
   * Lấy đề thi trắc nghiệm theo bài học
   * GET /api/v1/quizzes/lesson/:lessonId
   */
  static async getQuiz(req: Request, res: Response): Promise<void> {
    try {
      const lessonId = String(req.params.lessonId || '');
      const user = (req as any).user;
      const isInstructorOrAdmin =
        user?.role === 'instructor' || user?.role === 'admin' || user?.role === 'super_admin';

      // Ẩn đáp án đối với học viên, hiện đáp án cho giảng viên/admin
      const quiz = await QuizService.getQuizByLessonId(lessonId, !isInstructorOrAdmin);

      res.status(200).json({
        success: true,
        data: quiz,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: error.message || 'Lỗi lấy thông tin bài kiểm tra',
      });
    }
  }

  /**
   * Giảng viên lưu bộ câu hỏi bài kiểm tra
   * POST /api/v1/quizzes/lesson/:lessonId
   */
  static async saveQuiz(req: Request, res: Response): Promise<void> {
    try {
      const lessonId = String(req.params.lessonId || '');
      const userId = (req as any).user.userId;
      const { title, description, passingScore, questions } = req.body;

      const quiz = await QuizService.saveQuiz(userId, lessonId, {
        title,
        description,
        passingScore,
        questions,
      });

      res.status(200).json({
        success: true,
        message: 'Lưu bộ câu hỏi bài kiểm tra thành công',
        data: quiz,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: error.message || 'Lỗi lưu bài kiểm tra',
      });
    }
  }

  /**
   * Học viên nộp bài kiểm tra & Chấm điểm
   * POST /api/v1/quizzes/lesson/:lessonId/submit
   */
  static async submitQuiz(req: Request, res: Response): Promise<void> {
    try {
      const lessonId = String(req.params.lessonId || '');
      const userId = (req as any).user.userId;
      const { answers } = req.body; // { questionId: selectedIndex }

      const result = await QuizService.submitQuiz(userId, lessonId, answers || {});

      res.status(200).json({
        success: true,
        message: result.passed
          ? 'Chúc mừng! Bạn đã vượt qua bài kiểm tra cuối khóa và hoàn thành khóa học!'
          : 'Bạn chưa đạt yêu cầu 90% điểm số. Hãy ôn tập lại và thử lại nhé!',
        data: result,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: error.message || 'Lỗi nộp bài kiểm tra',
      });
    }
  }
}
