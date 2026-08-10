import { Request, Response, NextFunction } from 'express';
import { AdminService } from './admin.service';

export class AdminController {
  static async getStats(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const date = req.query.date as string | undefined;
      const data = await AdminService.getSystemStats(date);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async getCourses(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AdminService.getAllCourses(req.query);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async approveCourse(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminUserId = req.user!.userId;
      const courseId = req.params.id as string;
      const result = await AdminService.approveCourse(adminUserId, courseId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async rejectCourse(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminUserId = req.user!.userId;
      const courseId = req.params.id as string;
      const { reason } = req.body;
      const result = await AdminService.rejectCourse(adminUserId, courseId, reason);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async unpublishCourse(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminUserId = req.user!.userId;
      const courseId = req.params.id as string;
      const result = await AdminService.unpublishCourse(adminUserId, courseId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async getCategoryCourses(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const categoryId = req.params.id as string;
      const data = await AdminService.getCategoryCourses(categoryId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async getUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AdminService.getAllUsers(req.query);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async updateUserRole(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminUserId = req.user!.userId;
      const targetUserId = req.params.id as string;
      const { role } = req.body;

      const result = await AdminService.updateUserRole(adminUserId, targetUserId, role);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async toggleUserBan(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminUserId = req.user!.userId;
      const targetUserId = req.params.id as string;
      const { isBanned } = req.body;

      const result = await AdminService.toggleUserBan(adminUserId, targetUserId, isBanned);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async createCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const category = await AdminService.createCategory(req.body);
      res.status(201).json({ success: true, data: category });
    } catch (error) {
      next(error);
    }
  }

  static async updateCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const categoryId = req.params.id as string;
      const category = await AdminService.updateCategory(categoryId, req.body);
      res.status(200).json({ success: true, data: category });
    } catch (error) {
      next(error);
    }
  }

  static async deleteCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const categoryId = req.params.id as string;
      const result = await AdminService.deleteCategory(categoryId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  // ─── Instructor Approval ────────────────────────────────────────────────────

  static async getInstructorRequests(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AdminService.getInstructorRequests(req.query);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async approveInstructor(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminUserId = req.user!.userId;
      const targetUserId = req.params.id as string;
      const result = await AdminService.approveInstructor(adminUserId, targetUserId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async rejectInstructor(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminUserId = req.user!.userId;
      const targetUserId = req.params.id as string;
      const { reason } = req.body;
      const result = await AdminService.rejectInstructor(adminUserId, targetUserId, reason);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }
}
