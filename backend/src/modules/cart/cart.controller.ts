/**
 * backend/src/modules/cart/cart.controller.ts
 */

import { Request, Response, NextFunction } from 'express';
import { CartService } from './cart.service';

export class CartController {
  static async getCart(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await CartService.getCart(req.user!.userId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async addItem(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { courseId } = req.body || {};
      const data = await CartService.addItem(req.user!.userId, courseId);
      res.status(200).json({
        success: true,
        message: 'Đã thêm khóa học vào giỏ hàng.',
        data,
      });
    } catch (error) {
      next(error);
    }
  }

  static async removeItem(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const courseId = String(req.params.courseId || '');
      const data = await CartService.removeItem(req.user!.userId, courseId);
      res.status(200).json({
        success: true,
        message: 'Đã xóa khóa học khỏi giỏ hàng.',
        data,
      });
    } catch (error) {
      next(error);
    }
  }

  static async clearCart(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await CartService.clearCart(req.user!.userId);
      res.status(200).json({
        success: true,
        message: 'Đã làm trống giỏ hàng.',
        data,
      });
    } catch (error) {
      next(error);
    }
  }
}
