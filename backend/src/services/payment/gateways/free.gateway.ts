/**
 * backend/src/services/payment/gateways/free.gateway.ts
 *
 * Chiến lược xử lý Ghi danh khóa học Miễn phí (0 đ) - Hoàn tất ngay lập tức
 */

import {
  IPaymentGateway,
  PaymentRequest,
  PaymentResult,
  IpnVerificationResult,
  ReturnVerificationResult,
} from '../payment.interface';

export class FreeGateway implements IPaymentGateway {
  readonly name = 'free';

  async createPayment(params: PaymentRequest): Promise<PaymentResult> {
    return {
      success: true,
      orderId: params.orderId,
      amount: 0,
      resultCode: 0,
      message: 'Ghi danh khóa học miễn phí thành công!',
      isDirectComplete: true, // Đánh dấu hoàn tất ngay lập tức
    };
  }

  async verifyIpn(body: any): Promise<IpnVerificationResult> {
    return {
      isValid: true,
      isSuccess: true,
      orderId: body?.orderId || '',
      transactionId: `free_${Date.now()}`,
      amount: 0,
      message: 'Khóa học miễn phí',
      raw: body,
    };
  }

  async verifyReturn(query: any): Promise<ReturnVerificationResult> {
    return {
      isSuccess: true,
      orderId: query?.orderId || '',
      transactionId: `free_${Date.now()}`,
      amount: 0,
      message: 'Ghi danh khóa học miễn phí thành công!',
      raw: query,
    };
  }
}
