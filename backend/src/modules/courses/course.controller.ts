import { Request, Response, NextFunction } from 'express';
import { CourseService } from './course.service';

export class CourseController {
  static async search(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await CourseService.searchCourses(req.query);
      res.status(200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  static async getCategories(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const categories = await CourseService.getCategories();
      res.status(200).json({ success: true, data: categories });
    } catch (error) {
      next(error);
    }
  }

  static async getBySlug(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const course = await CourseService.getCourseBySlug(req.params.slug as string, req.user);
      res.status(200).json({ success: true, data: course });
    } catch (error) {
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // req.user is guaranteed by protect middleware
      const instructorId = req.user!.userId;
      const course = await CourseService.createCourse(instructorId, req.body);
      res.status(201).json({ success: true, data: course });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // req.params.id is checked by ownership middleware (isCourseInstructor)
      const course = await CourseService.updateCourse(
        req.params.id as string,
        req.body,
        req.user?.role
      );
      res.status(200).json({ success: true, data: course });
    } catch (error) {
      next(error);
    }
  }

  static async getUploadUrl(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // req.params.id is checked by ownership middleware
      const { fileName, contentType } = req.query;
      const result = await CourseService.getUploadUrl(
        req.params.id as string, 
        fileName as string, 
        contentType as string
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async getMyInstructorCourses(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const result = await CourseService.getInstructorCourses(instructorId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async getInstructorAnalytics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const result = await CourseService.getInstructorLearningAnalytics(instructorId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async publish(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const course = await CourseService.publishCourse(req.params.id as string);
      res.status(200).json({ success: true, data: course });
    } catch (error) {
      next(error);
    }
  }

  static async submitForReview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const course = await CourseService.submitForReview(req.params.id as string, instructorId);
      res.status(200).json({ success: true, data: course, message: 'Đã gửi yêu cầu phê duyệt khóa học thành công' });
    } catch (error) {
      next(error);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await CourseService.deleteCourse(req.params.id as string);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }
}
