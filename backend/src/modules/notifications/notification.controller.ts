/**
 * backend/src/modules/notifications/notification.controller.ts
 */

import { Request, Response, NextFunction } from 'express';
import { NotificationService } from './notification.service';

export class NotificationController {
  /**
   * Lấy danh sách thông báo của user hiện tại
   */
  static async getMyNotifications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const limit = req.query.limit ? Number(req.query.limit) : 30;
      const notifications = await NotificationService.getUserNotifications(userId, limit);
      res.status(200).json({ success: true, data: notifications });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Lấy số lượng thông báo chưa đọc
   */
  static async getUnreadCount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const count = await NotificationService.getUnreadCount(userId);
      res.status(200).json({ success: true, data: { unreadCount: count } });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Đánh dấu 1 thông báo là đã đọc
   */
  static async markAsRead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const { id } = req.params;
      const notification = await NotificationService.markAsRead(id as string, userId);
      res.status(200).json({ success: true, data: notification });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Đánh dấu tất cả thông báo là đã đọc
   */
  static async markAllAsRead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const result = await NotificationService.markAllAsRead(userId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Xóa một thông báo
   */
  static async deleteNotification(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const { id } = req.params;
      const result = await NotificationService.deleteNotification(id as string, userId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }
}
