import { Request, Response, NextFunction } from 'express';
import { SectionService } from './section.service';
import { Course } from '../courses/course.model';

export class SectionController {
  static async getByCourse(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const sections = await SectionService.getSectionsByCourseId(
        req.params.courseId as string,
        req.user ? { userId: req.user.userId, role: req.user.role } : undefined
      );
      res.status(200).json({ success: true, data: sections });
    } catch (error) {
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const section = await SectionService.createSection(req.params.courseId as string, req.body);
      res.status(201).json({ success: true, data: section });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const section = await SectionService.updateSection(req.params.id as string, req.body);
      res.status(200).json({ success: true, data: section });
    } catch (error) {
      next(error);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await SectionService.deleteSection(req.params.id as string);
      res.status(200).json({ success: true, message: 'Section deleted successfully' });
    } catch (error) {
      next(error);
    }
  }
}
