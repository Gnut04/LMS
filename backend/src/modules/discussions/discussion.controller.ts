import { Request, Response, NextFunction } from 'express';
import { DiscussionService } from './discussion.service';

export class DiscussionController {
  static async getLessonDiscussions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const lessonId = req.params.lessonId as string;
      const result = await DiscussionService.getLessonDiscussions(lessonId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async createDiscussion(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const userRole = req.user!.role;
      const lessonId = req.params.lessonId as string;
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

      const result = await DiscussionService.deleteDiscussion(userId, userRole, discussionId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }
}
