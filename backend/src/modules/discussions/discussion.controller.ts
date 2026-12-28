import { Request, Response, NextFunction } from 'express';
import { DiscussionService } from './discussion.service';

export class DiscussionController {
  static async getLessonDiscussions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lessonId = req.params.lessonId as string;
      const result = await DiscussionService.getLessonDiscussions(
        lessonId,
        req.user ? { userId: req.user.userId, role: req.user.role } : undefined
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async getInstructorInbox(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const { courseId, status, page, limit } = req.query;
      const result = await DiscussionService.getInstructorInbox(instructorId, {
        courseId: courseId ? String(courseId) : undefined,
        status: status ? (String(status) as 'unanswered' | 'answered' | 'all') : 'all',
        page: Number(page) || 1,
        limit: Number(limit) || 15,
      });
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async togglePin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const userRole = req.user!.role;
      const discussionId = req.params.id as string;
      const result = await DiscussionService.togglePinDiscussion(userId, userRole, discussionId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async createDiscussion(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const userRole = req.user!.role;
      const lessonId = (req.params.lessonId || req.body.lessonId) as string;
      const { courseId, content, parentId } = req.body;

      const result = await DiscussionService.createDiscussion(userId, userRole, {
        courseId,
        lessonId,
        content,
        parentId,
      });

      res.status(201).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async deleteDiscussion(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const userRole = req.user!.role;
      const discussionId = req.params.id as string;

      const result = await DiscussionService.deleteDiscussion(userId, userRole, discussionId, {
        ip: req.ip || null,
        userAgent: req.get('user-agent') || null,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }
}
