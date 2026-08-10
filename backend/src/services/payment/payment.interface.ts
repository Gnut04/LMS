/**
 * backend/src/services/payment/payment.interface.ts
 *
 * Định nghĩa Giao diện (Interface) và Kiểu dữ liệu chuẩn cho mọi Cổng thanh toán (Strategy Pattern)
 */

export interface PaymentRequest {
  orderId: string;
  amount: number;
  orderInfo: string;
  redirectUrl?: string;
  ipnUrl?: string;
  extraData?: string;
}

export interface PaymentResult {
  success: boolean;
  orderId: string;
  amount: number;
  payUrl?: string;
  qrCodeUrl?: string;
  deeplink?: string;
  resultCode: number;
  message: string;
  isDirectComplete?: boolean; // Dành cho cổng Free hoặc thanh toán nội bộ hoàn tất ngay
}

export interface IpnVerificationResult {
  isValid: boolean;
  isSuccess: boolean;
  orderId: string;
  transactionId: string;
  amount: number;
  message: string;
  raw?: any;
}

export interface ReturnVerificationResult {
  isSuccess: boolean;
  orderId: string;
  transactionId?: string;
  amount?: number;
  message?: string;
  raw?: any;
}

/**
 * Khuôn mẫu bắt buộc cho tất cả các cổng thanh toán (MoMo, VNPay, ZaloPay, VietQR, Stripe...)
 */
export interface IPaymentGateway {
  /**
   * Tên định danh của cổng thanh toán (ví dụ: 'momo', 'vnpay', 'free')
   */
  readonly name: string;

  /**
   * Tạo giao dịch thanh toán và nhận URL chuyển hướng hoặc mã QR
   */
  createPayment(params: PaymentRequest): Promise<PaymentResult>;

  /**
   * Xác thực và xử lý thông báo Webhook IPN từ nhà cung cấp cổng thanh toán
   */
  verifyIpn(body: any, headers?: any): Promise<IpnVerificationResult>;

  /**
   * Xác thực và xử lý khi người dùng được chuyển hướng về (Return Callback)
   */
  verifyReturn(query: any): Promise<ReturnVerificationResult>;
}
