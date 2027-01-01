import { Request, Response, NextFunction } from 'express';
import { ReviewService } from './review.service';

export class ReviewController {
  static async getCourseReviews(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const courseId = (req.params.courseId || req.params.id) as string;
      const { page, limit, focusId } = req.query;
      const result = await ReviewService.getCourseReviews(
        courseId,
        Number(page) || 1,
        Number(limit) || 20,
        focusId ? String(focusId) : undefined
      );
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

  static async getInstructorReviews(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const { courseId, rating, replied, page, limit, focusId } = req.query;
      const result = await ReviewService.getInstructorReviews(instructorId, {
        courseId: courseId ? String(courseId) : undefined,
        rating: rating ? Number(rating) : undefined,
        replied: replied ? (String(replied) as 'true' | 'false' | 'all') : 'all',
        page: Number(page) || 1,
        limit: Number(limit) || 15,
        focusId: focusId ? String(focusId) : undefined,
      });
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async replyToReview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const userRole = req.user!.role;
      const courseId = (req.params.courseId || req.params.id) as string;
      const reviewId = req.params.reviewId as string;
      const { content } = req.body || {};

      const updated = await ReviewService.replyToReview(
        instructorId,
        userRole,
        courseId,
        reviewId,
        content
      );
      res.status(200).json({
        success: true,
        message: 'Đã gửi phản hồi đánh giá thành công',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }
}
