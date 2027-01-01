import apiClient from './api';

export type CouponDiscountType = 'percentage' | 'fixed';

export interface CouponCourseSummary {
  _id: string;
  title: string;
  slug: string;
  price: number;
}

export interface CouponItem {
  _id: string;
  code: string;
  instructorId: string;
  courseIds: CouponCourseSummary[] | string[];
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount: number;
  maxUses: number;
  usedCount: number;
  startsAt: string;
  expiresAt: string;
  isActive: boolean;
  createdAt: string;
}

export interface ValidateCouponResponse {
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountAmount?: number | null;
  eligibleCourseIds: string[];
  items: Array<{
    courseId: string;
    originalPrice: number;
    discountAmount: number;
    finalAmount: number;
  }>;
  eligibleSubtotal: number;
  totalOriginal: number;
  totalDiscount: number;
  totalFinal: number;
}

export interface CreateCouponPayload {
  code: string;
  courseIds: string[];
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number;
  maxUses: number;
  startsAt?: string;
  expiresAt: string;
  isActive?: boolean;
}

export const couponService = {
  getMyCoupons: async (params?: { status?: string; page?: number; limit?: number }) => {
    const res = await apiClient.get<
      any,
      {
        success: boolean;
        data: {
          coupons: CouponItem[];
          pagination: { total: number; page: number; limit: number; totalPages: number };
        };
      }
    >('/coupons/my-coupons', { params });
    return res.data;
  },

  createCoupon: async (payload: CreateCouponPayload) => {
    return apiClient.post<any, { success: boolean; message: string; data: CouponItem }>(
      '/coupons',
      payload
    );
  },

  updateCoupon: async (id: string, payload: Partial<CreateCouponPayload>) => {
    return apiClient.patch<any, { success: boolean; message: string; data: CouponItem }>(
      `/coupons/${id}`,
      payload
    );
  },

  deleteCoupon: async (id: string) => {
    return apiClient.delete<any, { success: boolean; message: string; data: any }>(
      `/coupons/${id}`
    );
  },

  validateCoupon: async (code: string, courseIds: string[]) => {
    const res = await apiClient.post<any, { success: boolean; data: ValidateCouponResponse }>(
      '/coupons/validate',
      { code, courseIds }
    );
    return res.data;
  },
};
