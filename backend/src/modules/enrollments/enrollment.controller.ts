import { Request, Response, NextFunction } from 'express';
import { EnrollmentService } from './enrollment.service';

export class EnrollmentController {
  static async getMyCourses(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const enrollments = await EnrollmentService.getMyCourses(userId);
      res.status(200).json({ success: true, data: enrollments });
    } catch (error) {
      next(error);
    }
  }

  static async checkEnrollment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const userRole = req.user?.role;
      const { courseId } = req.params;
      
      if (!courseId) {
        res.status(400).json({ error: 'courseId is required' });
        return;
      }
      
      const isEnrolled = await EnrollmentService.checkEnrollment(userId, courseId as string, userRole);
      res.status(200).json({ success: true, data: { isEnrolled } });
    } catch (error) {
      next(error);
    }
  }

  static async getCourseProgress(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const userRole = req.user?.role;
      const { courseId } = req.params;

      if (!courseId) {
        res.status(400).json({ error: 'courseId is required' });
        return;
      }

      const progress = await EnrollmentService.getCourseProgress(userId, courseId as string, userRole);
      res.status(200).json({ success: true, data: progress });
    } catch (error) {
      next(error);
    }
  }

  static async markLessonAsDone(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const userRole = req.user?.role;
      const { courseId, lessonId } = req.body;

      if (!courseId || !lessonId) {
        res.status(400).json({ error: 'courseId and lessonId are required' });
        return;
      }

      const progress = await EnrollmentService.markLessonAsDone(userId, courseId, lessonId, userRole);
      res.status(200).json({ success: true, data: progress });
    } catch (error) {
      next(error);
    }
  }

  static async updateVideoProgress(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const userRole = req.user?.role;
      const { courseId, lessonId, lastPosition, duration } = req.body;

      if (!courseId || !lessonId || lastPosition === undefined) {
        res.status(400).json({ error: 'courseId, lessonId and lastPosition are required' });
        return;
      }

      const progress = await EnrollmentService.updateVideoProgress(
        userId,
        courseId,
        lessonId,
        Number(lastPosition),
        duration ? Number(duration) : undefined,
        userRole
      );
      res.status(200).json({ success: true, data: progress });
    } catch (error) {
      next(error);
    }
  }
}
