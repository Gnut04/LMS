/**
 * frontend/src/services/payout.service.ts
 */

import apiClient from './api';

export interface BankInfo {
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
  branch?: string;
}

export interface PayoutItem {
  _id: string;
  instructorId: {
    _id: string;
    email: string;
    profile?: {
      firstName?: string;
      lastName?: string;
      avatar?: string;
    };
  };
  amount: number;
  platformFeeRate: number;
  instructorShareRate: number;
  netAmount: number;
  bankInfo: BankInfo;
  status: 'pending' | 'approved' | 'rejected' | 'completed' | 'cancelled';
  adminNote?: string;
  processedBy?: {
    _id: string;
    email: string;
    profile?: {
      firstName?: string;
      lastName?: string;
    };
  };
  processedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CourseBreakdownItem {
  courseId: string;
  title: string;
  slug: string;
  thumbnail?: string;
  price: number;
  isFree: boolean;
  studentCount: number;
  grossRevenue: number;
  instructorEarnings: number;
  rating: number;
  ratingCount: number;
  status: string;
}

export interface InstructorRevenueAnalytics {
  totalStudents: number;
  totalEnrollments?: number;
  totalGrossSales: number;
  instructorShareRate: number;
  platformFeeRate: number;
  totalInstructorEarned: number;
  totalPlatformFee: number;
  totalPaidOut: number;
  totalPendingPayout: number;
  availableBalance: number;
  coursesBreakdown: CourseBreakdownItem[];
  payoutsHistory: PayoutItem[];
}

export interface InstructorTransactionItem {
  _id: string;
  enrolledAt: string;
  studentName: string;
  studentEmail: string;
  courseId: string;
  courseTitle: string;
  courseSlug: string;
  grossAmount: number;
  platformFee: number;
  instructorEarned: number;
  status: 'active' | 'completed';
}

export interface InstructorTransactionsResponse {
  transactions: InstructorTransactionItem[];
  courses: Array<{ _id: string; title: string; slug: string; price: number }>;
  summary: {
    totalTransactions: number;
    totalGross: number;
    totalPlatformFee: number;
    totalInstructorEarned: number;
  };
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export const payoutService = {
  /**
   * Giảng viên: Lấy thống kê doanh thu, số dư và lịch sử rút tiền
   */
  getInstructorRevenueAnalytics: async () => {
    const res = await apiClient.get<any, { success: boolean; data: InstructorRevenueAnalytics }>(
      '/payouts/instructor/analytics'
    );
    return res.data;
  },

  /**
   * Giảng viên: Xem sao kê giao dịch trả phí (phân trang, lọc theo khóa học)
   */
  getInstructorTransactions: async (params?: {
    page?: number;
    limit?: number;
    courseId?: string;
    focusId?: string;
  }) => {
    const search = new URLSearchParams();
    if (params?.page) search.set('page', String(params.page));
    if (params?.limit) search.set('limit', String(params.limit));
    if (params?.courseId && params.courseId !== 'all') search.set('courseId', params.courseId);
    if (params?.focusId) search.set('focusId', params.focusId);
    const qs = search.toString();
    const res = await apiClient.get<any, { success: boolean; data: InstructorTransactionsResponse }>(
      `/payouts/instructor/transactions${qs ? `?${qs}` : ''}`
    );
    return res.data;
  },

  /**
   * Giảng viên: Tạo yêu cầu rút tiền (kèm x-idempotency-key chống gửi trùng)
   */
  requestPayout: async (
    data: { amount: number; bankInfo: BankInfo },
    idempotencyKey?: string
  ) => {
    const key =
      idempotencyKey ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `payout-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

    const res = await apiClient.post<any, { success: boolean; message: string; data: PayoutItem }>(
      '/payouts/instructor/request',
      data,
      {
        headers: {
          'x-idempotency-key': key,
        },
      }
    );
    return res;
  },

  /**
   * Giảng viên: Hủy yêu cầu rút tiền đang ở trạng thái pending
   */
  cancelPayout: async (payoutId: string) => {
    const res = await apiClient.patch<any, { success: boolean; message: string; data: PayoutItem }>(
      `/payouts/instructor/${payoutId}/cancel`
    );
    return res;
  },

  /**
   * Admin: Lấy danh sách tất cả yêu cầu rút tiền
   */
  adminGetPayouts: async (status?: string) => {
    const res = await apiClient.get<any, { success: boolean; data: PayoutItem[] }>(
      `/payouts/admin${status && status !== 'all' ? `?status=${status}` : ''}`
    );
    return res.data;
  },

  /**
   * Admin: Xử lý duyệt / từ chối yêu cầu rút tiền
   */
  adminProcessPayout: async (
    payoutId: string,
    data: { status: 'completed' | 'rejected'; adminNote?: string }
  ) => {
    const res = await apiClient.patch<any, { success: boolean; message: string; data: PayoutItem }>(
      `/payouts/admin/${payoutId}/process`,
      data
    );
    return res;
  },
};
