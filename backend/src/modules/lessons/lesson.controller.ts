import { Request, Response, NextFunction } from 'express';
import { LessonService } from './lesson.service';
import { Section } from '../sections/section.model';

export class LessonController {
  static async getBySection(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const requester = req.user
        ? {
            userId: req.user.userId,
            role: req.user.role,
            sessionId: req.user.sessionId,
            hasRefreshCookie: Boolean(req.cookies?.refreshToken),
          }
        : undefined;
      const lessons = await LessonService.getLessonsBySectionId(
        req.params.sectionId as string,
        requester
      );
      res.status(200).json({ success: true, data: lessons });
    } catch (error) {
      next(error);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // isEnrolled middleware ensures user has access
      const lesson = await LessonService.getLessonById(req.params.id as string);
      res.status(200).json({ success: true, data: lesson });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Cấp Signed Stream URL (thời hạn 15 phút) cho video bài học sau khi kiểm tra quyền trong DB
   */
  static async getStreamInfo(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lessonId = req.params.id as string;
      const userId = req.user?.userId;
      const streamInfo = await LessonService.getAuthorizedStreamInfo(lessonId, userId, {
        sessionId: req.user?.sessionId,
        hasRefreshCookie: Boolean(req.cookies?.refreshToken),
      });
      res.status(200).json({
        success: true,
        data: streamInfo,
      });
    } catch (error) {
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lesson = await LessonService.createLesson(
        req.params.sectionId as string,
        req.body,
        req.user?.role
      );
      res.status(201).json({ success: true, data: lesson });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lesson = await LessonService.updateLesson(
        req.params.id as string,
        req.body,
        req.user?.role
      );
      res.status(200).json({ success: true, data: lesson });
    } catch (error) {
      next(error);
    }
  }

  static async updateMedia(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { fileKey } = req.body;
      const lesson = await LessonService.updateLessonMedia(
        req.params.id as string,
        fileKey,
        req.user?.role
      );
      res.status(200).json({ success: true, data: lesson });
    } catch (error) {
      next(error);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await LessonService.deleteLesson(req.params.id as string, req.user?.role);
      res.status(200).json({ success: true, message: 'Lesson deleted successfully' });
    } catch (error) {
      next(error);
    }
  }
}
