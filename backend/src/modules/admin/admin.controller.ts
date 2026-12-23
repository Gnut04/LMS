import { Request, Response, NextFunction } from 'express';
import { AdminService } from './admin.service';
import { AuditLogService } from '../system/auditLog.service';

function extractAuditMeta(req: Request) {
  return {
    ip: req.ip || null,
    userAgent: req.get('user-agent') || null,
  };
}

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

  static async getAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AuditLogService.getAuditLogs(req.query);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async getOrders(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await AdminService.getAdminOrders(req.query);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async refundOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminUserId = req.user!.userId;
      const orderId = req.params.id as string;
      const { reason } = req.body;
      const result = await AdminService.refundOrder(
        adminUserId,
        orderId,
        reason,
        extractAuditMeta(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async deleteReview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminUserId = req.user!.userId;
      const reviewId = req.params.id as string;
      const result = await AdminService.deleteReview(
        adminUserId,
        reviewId,
        extractAuditMeta(req)
      );
      res.status(200).json(result);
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
      const result = await AdminService.approveCourse(adminUserId, courseId, extractAuditMeta(req));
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
      const result = await AdminService.rejectCourse(
        adminUserId,
        courseId,
        reason,
        extractAuditMeta(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async unpublishCourse(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminUserId = req.user!.userId;
      const courseId = req.params.id as string;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
      const result = await AdminService.unpublishCourse(
        adminUserId,
        courseId,
        reason,
        extractAuditMeta(req)
      );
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

      const result = await AdminService.updateUserRole(
        adminUserId,
        targetUserId,
        role,
        extractAuditMeta(req)
      );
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

      const result = await AdminService.toggleUserBan(
        adminUserId,
        targetUserId,
        isBanned,
        extractAuditMeta(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async createCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const category = await AdminService.createCategory(
        req.body,
        req.user!.userId,
        extractAuditMeta(req)
      );
      res.status(201).json({ success: true, data: category });
    } catch (error) {
      next(error);
    }
  }

  static async updateCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const categoryId = req.params.id as string;
      const category = await AdminService.updateCategory(
        categoryId,
        req.body,
        req.user!.userId,
        extractAuditMeta(req)
      );
      res.status(200).json({ success: true, data: category });
    } catch (error) {
      next(error);
    }
  }

  static async deleteCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const categoryId = req.params.id as string;
      const result = await AdminService.deleteCategory(
        categoryId,
        req.user!.userId,
        extractAuditMeta(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async reassignAndDeleteCategory(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const adminUserId = req.user!.userId;
      const sourceCategoryId = req.params.id as string;
      const { targetCategoryId } = req.body;
      const result = await AdminService.reassignAndDeleteCategory(
        adminUserId,
        sourceCategoryId,
        targetCategoryId,
        extractAuditMeta(req)
      );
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
      const result = await AdminService.approveInstructor(
        adminUserId,
        targetUserId,
        extractAuditMeta(req)
      );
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
      const result = await AdminService.rejectInstructor(
        adminUserId,
        targetUserId,
        reason,
        extractAuditMeta(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }
}
