import { Request, Response, NextFunction } from 'express';
import { ReviewService } from './review.service';

export class ReviewController {
  static async getCourseReviews(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const courseId = (req.params.courseId || req.params.id) as string;
      const { page, limit } = req.query;
      const result = await ReviewService.getCourseReviews(courseId, Number(page) || 1, Number(limit) || 20);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async submitReview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const courseId = (req.params.courseId || req.params.id) as string;
      const result = await ReviewService.createOrUpdateReview(userId, courseId, req.body);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async getMyReview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const courseId = (req.params.courseId || req.params.id) as string;
      const review = await ReviewService.getMyReview(userId, courseId);
      res.status(200).json({ success: true, data: review });
    } catch (error) {
      next(error);
    }
  }
}
