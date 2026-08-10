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
  status: 'pending' | 'approved' | 'rejected' | 'completed';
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
   * Giảng viên: Tạo yêu cầu rút tiền
   */
  requestPayout: async (data: { amount: number; bankInfo: BankInfo }) => {
    const res = await apiClient.post<any, { success: boolean; message: string; data: PayoutItem }>(
      '/payouts/instructor/request',
      data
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
