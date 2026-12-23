/**
 * backend/src/modules/notifications/notification.service.ts
 */

import { Types } from 'mongoose';
import { Notification, NotificationType } from './notification.model';
import { User } from '../users/user.model';
import { Errors } from '../../common/errors/AppError';

export interface CreateNotificationDTO {
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  link?: string;
}

export class NotificationService {
  /**
   * Tạo 1 thông báo cho một người dùng cụ thể
   */
  static async createNotification(dto: CreateNotificationDTO) {
    try {
      const notification = await Notification.create({
        userId: dto.userId,
        title: dto.title,
        message: dto.message,
        type: dto.type,
        link: dto.link,
        isRead: false,
      });
      return notification;
    } catch (error) {
      console.error('Lỗi khi tạo notification:', error);
      return null;
    }
  }

  /**
   * Gửi thông báo tới tất cả Quản trị viên (Admin & Super Admin)
   */
  static async notifyAdmins(title: string, message: string, type: NotificationType, link?: string) {
    try {
      const admins = await User.find({
        role: { $in: ['admin', 'super_admin'] },
        status: 'active',
      }).select('_id');

      if (admins.length === 0) return;

      const notifications = admins.map((admin) => ({
        userId: admin._id,
        title,
        message,
        type,
        link,
        isRead: false,
      }));

      await Notification.insertMany(notifications);
    } catch (error) {
      console.error('Lỗi khi gửi thông báo cho Admins:', error);
    }
  }

  /**
   * Lấy danh sách thông báo của người dùng (hỗ trợ phân trang + unreadOnly)
   */
  static async getUserNotifications(
    userId: string,
    options?: number | { page?: number; limit?: number; unreadOnly?: boolean }
  ) {
    const opts = typeof options === 'number' ? { limit: options } : options || {};
    const page = Math.max(1, Math.floor(Number(opts.page)) || 1);
    const limit = Math.min(50, Math.max(1, Math.floor(Number(opts.limit)) || 20));
    const unreadOnly = Boolean(opts.unreadOnly);

    const filter: Record<string, any> = { userId };
    if (unreadOnly) {
      filter.isRead = false;
    }

    const skip = (page - 1) * limit;

    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ userId, isRead: false }),
    ]);

    return {
      notifications,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      unreadCount,
    };
  }

  /**
   * Đếm số lượng thông báo chưa đọc
   */
  static async getUnreadCount(userId: string) {
    const count = await Notification.countDocuments({ userId, isRead: false });
    return count;
  }

  /**
   * Đánh dấu 1 thông báo là đã đọc
   */
  static async markAsRead(notificationId: string, userId: string) {
    if (!notificationId || !Types.ObjectId.isValid(notificationId)) {
      throw Errors.notFound('Thông báo');
    }

    const notification = await Notification.findOneAndUpdate(
      { _id: notificationId, userId },
      { isRead: true },
      { new: true }
    );
    if (!notification) {
      throw Errors.notFound('Thông báo');
    }
    return notification;
  }

  /**
   * Đánh dấu tất cả thông báo là đã đọc
   */
  static async markAllAsRead(userId: string) {
    await Notification.updateMany({ userId, isRead: false }, { isRead: true });
    return { success: true, message: 'Đã đánh dấu tất cả thông báo là đã đọc.' };
  }

  /**
   * Xóa một thông báo
   */
  static async deleteNotification(notificationId: string, userId: string) {
    if (!notificationId || !Types.ObjectId.isValid(notificationId)) {
      throw Errors.notFound('Thông báo');
    }

    await Notification.findOneAndDelete({ _id: notificationId, userId });
    return { success: true, message: 'Đã xóa thông báo thành công.' };
  }
}
