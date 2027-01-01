import apiClient from './api';

export interface OrderItemDetail {
  courseId:
    | string
    | {
        _id: string;
        title: string;
        slug: string;
        thumbnail?: string;
        price?: number;
        isFree?: boolean;
      };
  course?: {
    _id: string;
    title: string;
    slug: string;
    thumbnail?: string;
  } | null;
  originalPrice: number;
  discountAmount: number;
  finalAmount: number;
  couponCode?: string | null;
  platformFee?: number;
  instructorEarned?: number;
}

export interface PaymentResponse {
  success: boolean;
  orderId: string;
  amount: number;
  subtotal?: number;
  discountAmount?: number;
  items?: OrderItemDetail[];
  isEnrolled?: boolean;
  payUrl?: string;
  qrCodeUrl?: string;
  deeplink?: string;
  resultCode: number;
  message: string;
  paymentMethod: string;
  alreadyEnrolled?: boolean;
}

export interface BankDetails {
  bankId: string;
  bankName: string;
  accountNo: string;
  accountName: string;
  amount: number;
  transferContent: string;
  qrCodeUrl: string;
  autoApprove?: boolean;
}

export interface VietqrPaymentInfoResponse {
  success: boolean;
  data: {
    order: {
      _id: string;
      amount: number;
      subtotal?: number;
      discountAmount?: number;
      status: string;
      paymentMethod: string;
      items?: OrderItemDetail[];
    };
    course: {
      _id: string;
      title: string;
      slug: string;
      thumbnail?: string;
    };
    items?: OrderItemDetail[];
    bankDetails: BankDetails;
  };
}

export interface ConfirmVietqrResponse {
  success: boolean;
  isEnrolled?: boolean;
  waitingApproval?: boolean;
  message: string;
  order?: any;
  items?: OrderItemDetail[];
  course?: {
    _id: string;
    title: string;
    slug: string;
  };
}

export interface StudentOrderItem {
  _id: string;
  orderCode?: string;
  transactionId?: string;
  amount: number;
  subtotal?: number;
  discountAmount?: number;
  items?: OrderItemDetail[];
  status: 'pending' | 'completed' | 'cancelled' | 'failed' | 'refunded';
  paymentMethod: string;
  refundReason?: string | null;
  refundedAt?: string | null;
  courseId?: {
    _id: string;
    title: string;
    slug: string;
    thumbnail?: string;
    price?: number;
    isFree?: boolean;
  } | null;
  createdAt: string;
  updatedAt?: string;
}

export interface VerifyReturnResponse {
  success: boolean;
  message: string;
  order?: {
    _id: string;
    amount: number;
    subtotal?: number;
    discountAmount?: number;
    status: string;
    paymentMethod: string;
    transactionId?: string;
    items?: OrderItemDetail[];
  };
  course?: {
    _id: string;
    title: string;
    slug: string;
    thumbnail?: string;
  };
  items?: OrderItemDetail[];
}

export const orderService = {
  /**
   * Tạo giao dịch thanh toán đơn lẻ (có hỗ trợ couponCode)
   */
  createPayment: async (
    courseId: string,
    paymentMethod: string = 'vietqr',
    redirectUrl?: string,
    couponCode?: string
  ) => {
    return apiClient.post<any, { success: boolean; data: PaymentResponse }>('/orders/create-payment', {
      courseId,
      paymentMethod,
      redirectUrl,
      ...(couponCode ? { couponCode } : {}),
    });
  },

  /**
   * Tạo giao dịch thanh toán gộp cho Giỏ hàng đa khóa học
   */
  createCartPayment: async (
    items: Array<{ courseId: string; couponCode?: string }>,
    paymentMethod: string = 'vietqr',
    redirectUrl?: string
  ) => {
    return apiClient.post<any, { success: boolean; data: PaymentResponse }>('/orders/create-payment', {
      items,
      paymentMethod,
      redirectUrl,
    });
  },

  /**
   * Lấy thông tin chi tiết tài khoản VietQR và mã QR cho đơn hàng
   */
  getVietqrPaymentDetails: async (orderId: string) => {
    return apiClient.get<any, VietqrPaymentInfoResponse>(`/orders/vietqr-info/${orderId}`);
  },

  /**
   * Học viên bấm xác nhận đã chuyển khoản VietQR thành công
   */
  confirmVietqr: async (orderId: string) => {
    return apiClient.post<any, { success: boolean; data: ConfirmVietqrResponse }>('/orders/confirm-vietqr', {
      orderId,
    });
  },

  /**
   * Kiểm tra trạng thái đơn hàng thời gian thực (Polling)
   */
  checkOrderStatus: async (orderId: string) => {
    return apiClient.get<
      any,
      {
        success: boolean;
        data: {
          orderId: string;
          status: string;
          isEnrolled: boolean;
          course: any;
          items?: OrderItemDetail[];
        };
      }
    >(`/orders/status/${orderId}`);
  },

  /**
   * Xác thực kết quả giao dịch động cho bất kỳ cổng nào (/orders/verify-return/:gateway)
   */
  verifyReturn: async (gateway: string = 'vietqr', queryParams: Record<string, any>) => {
    return apiClient.post<any, { success: boolean; data: VerifyReturnResponse }>(
      `/orders/verify-return/${gateway}`,
      queryParams
    );
  },

  /**
   * Ghi danh khóa học miễn phí (0 đ)
   */
  checkoutFree: async (courseId: string) => {
    return apiClient.post<any, { success: boolean; data: any }>('/orders/checkout-free', { courseId });
  },

  /**
   * Khởi tạo giao dịch thanh toán qua Ví MoMo (Alias)
   */
  createMomoPayment: async (courseId: string, redirectUrl?: string) => {
    return orderService.createPayment(courseId, 'momo', redirectUrl);
  },

  /**
   * Xác thực kết quả giao dịch MoMo (Alias)
   */
  verifyMomoReturn: async (queryParams: Record<string, any>) => {
    return orderService.verifyReturn('momo', queryParams);
  },

  /**
   * Lịch sử đơn hàng của học viên
   */
  getMyOrders: async () => {
    return apiClient.get<any, { success: boolean; data: StudentOrderItem[] }>('/orders/my-orders');
  },

  /**
   * Legacy alias
   */
  checkout: async (courseId: string) => {
    return orderService.createPayment(courseId, 'free');
  },
};
