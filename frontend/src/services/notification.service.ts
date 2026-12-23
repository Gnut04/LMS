/**
 * frontend/src/services/notification.service.ts
 */

import apiClient from './api';

export type NotificationType =
  | 'course_approved'
  | 'course_rejected'
  | 'course_submitted'
  | 'new_enrollment'
  | 'payout_requested'
  | 'payout_completed'
  | 'payout_rejected'
  | 'student_passed_quiz'
  | 'qa_question'
  | 'qa_reply'
  | 'course_review'
  | 'system';

export interface NotificationItem {
  _id: string;
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  link?: string;
  isRead: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationsPageResponse {
  data: NotificationItem[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
  unreadCount: number;
}

export const notificationService = {
  /**
   * Lấy danh sách thông báo của người dùng (tương thích ngược NotificationBell)
   */
  getMyNotifications: async (limit = 25) => {
    const res = await apiClient.get<any, { success: boolean; data: NotificationItem[] }>(
      `/notifications?limit=${limit}`
    );
    return res.data;
  },

  /**
   * Lấy danh sách thông báo có phân trang & lọc chưa đọc cho trang /notifications
   */
  getNotifications: async (params?: {
    page?: number;
    limit?: number;
    unreadOnly?: boolean;
  }): Promise<NotificationsPageResponse> => {
    const res = await apiClient.get<any, { success: boolean } & NotificationsPageResponse>(
      '/notifications',
      {
        params: {
          page: params?.page ?? 1,
          limit: params?.limit ?? 20,
          unreadOnly: params?.unreadOnly ? 'true' : undefined,
        },
      }
    );
    return {
      data: res.data || [],
      pagination: res.pagination || { total: 0, page: 1, limit: 20, totalPages: 1 },
      unreadCount: res.unreadCount ?? 0,
    };
  },

  /**
   * Lấy số lượng thông báo chưa đọc
   */
  getUnreadCount: async () => {
    const res = await apiClient.get<any, { success: boolean; data: { unreadCount: number } }>(
      '/notifications/unread-count'
    );
    return res.data?.unreadCount || 0;
  },

  /**
   * Đánh dấu 1 thông báo là đã đọc
   */
  markAsRead: async (notificationId: string) => {
    const res = await apiClient.patch<any, { success: boolean; data: NotificationItem }>(
      `/notifications/${notificationId}/read`
    );
    return res.data;
  },

  /**
   * Đánh dấu tất cả thông báo là đã đọc
   */
  markAllAsRead: async () => {
    const res = await apiClient.patch<any, { success: boolean; message: string }>(
      '/notifications/read-all'
    );
    return res;
  },

  /**
   * Xóa một thông báo
   */
  deleteNotification: async (notificationId: string) => {
    const res = await apiClient.delete<any, { success: boolean; message: string }>(
      `/notifications/${notificationId}`
    );
    return res;
  },
};
