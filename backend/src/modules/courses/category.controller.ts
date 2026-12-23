import { Request, Response, NextFunction } from 'express';
import { CategoryService } from './category.service';
import { AuditLogService, AUDIT_ACTIONS } from '../system/auditLog.service';

export class CategoryController {
  static async getAll(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const categories = await CategoryService.getAllCategories();
      res.status(200).json({ success: true, data: categories });
    } catch (error) {
      next(error);
    }
  }

  static async getBySlug(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const category = await CategoryService.getCategoryBySlug(req.params.slug as string);
      res.status(200).json({ success: true, data: category });
    } catch (error) {
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const category = await CategoryService.createCategory(req.body);
      if (req.user?.userId) {
        await AuditLogService.record({
          userId: req.user.userId,
          action: AUDIT_ACTIONS.CATEGORY_CREATE,
          resource: 'category',
          resourceId: category._id.toString(),
          changes: {
            name: { before: null, after: category.name },
            slug: { before: null, after: category.slug },
          },
          ip: req.ip || null,
          userAgent: req.get('user-agent') || null,
          status: 'success',
        });
      }
      res.status(201).json({ success: true, data: category });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const category = await CategoryService.updateCategory(req.params.id as string, req.body);
      if (req.user?.userId) {
        await AuditLogService.record({
          userId: req.user.userId,
          action: AUDIT_ACTIONS.CATEGORY_UPDATE,
          resource: 'category',
          resourceId: category._id.toString(),
          changes: {
            after: {
              name: category.name,
              slug: category.slug,
              isActive: category.isActive,
            },
          },
          ip: req.ip || null,
          userAgent: req.get('user-agent') || null,
          status: 'success',
        });
      }
      res.status(200).json({ success: true, data: category });
    } catch (error) {
      next(error);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const categoryId = req.params.id as string;
      await CategoryService.deleteCategory(categoryId);
      if (req.user?.userId) {
        await AuditLogService.record({
          userId: req.user.userId,
          action: AUDIT_ACTIONS.CATEGORY_DELETE,
          resource: 'category',
          resourceId: categoryId,
          ip: req.ip || null,
          userAgent: req.get('user-agent') || null,
          status: 'success',
        });
      }
      res.status(200).json({ success: true, message: 'Category deleted successfully' });
    } catch (error) {
      next(error);
    }
  }
}
