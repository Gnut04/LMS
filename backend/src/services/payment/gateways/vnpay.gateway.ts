/**
 * backend/src/services/payment/gateways/vnpay.gateway.ts
 *
 * Chiến lược thanh toán qua Cổng thanh toán VNPAY (VNPay Payment Strategy v2.1.0)
 * Hỗ trợ tạo URL thanh toán VNPAY-QR / Thẻ ATM / Visa và xác thực chữ ký số HMAC-SHA512.
 */

import crypto from 'crypto';
import {
  IPaymentGateway,
  PaymentRequest,
  PaymentResult,
  IpnVerificationResult,
  ReturnVerificationResult,
} from '../payment.interface';
import { logger } from '../../../utils/logger';

function timingSafeEqualHex(provided: unknown, expectedHex: string): boolean {
  if (typeof provided !== 'string') return false;
  const a = provided.trim().toLowerCase();
  const b = expectedHex.trim().toLowerCase();
  if (!a || a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export class VnpayGateway implements IPaymentGateway {
  readonly name = 'vnpay';

  private get tmnCode(): string {
    if (process.env.NODE_ENV === 'production') {
      return (process.env.VNPAY_TMN_CODE || '').trim();
    }
    return process.env.VNPAY_TMN_CODE || 'CGXZPL01';
  }

  private get hashSecret(): string {
    if (process.env.NODE_ENV === 'production') {
      return (process.env.VNPAY_HASH_SECRET || '').trim();
    }
    return process.env.VNPAY_HASH_SECRET || 'XNBCJFAKAZQSGTARRLQCHVZWCIOXNGAF';
  }

  private get vnpUrl(): string {
    return process.env.VNPAY_URL || 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
  }

  private get defaultReturnUrl(): string {
    return process.env.VNPAY_RETURN_URL || 'http://localhost:5173/payment/vnpay-return';
  }

  /**
   * Helper định dạng ngày theo chuẩn VNPay: YYYYMMDDHHmmss
   */
  private formatVnpDate(date: Date = new Date()): string {
    const pad = (n: number) => n.toString().padStart(2, '0');
    // Định dạng theo giờ Việt Nam (UTC+7)
    const vnDate = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    return (
      vnDate.getUTCFullYear().toString() +
      pad(vnDate.getUTCMonth() + 1) +
      pad(vnDate.getUTCDate()) +
      pad(vnDate.getUTCHours()) +
      pad(vnDate.getUTCMinutes()) +
      pad(vnDate.getUTCSeconds())
    );
  }

  /**
   * Helper sắp xếp tham số theo bảng chữ cái và encode chuẩn VNPay
   */
  private sortObject(obj: Record<string, any>): Record<string, string> {
    const sorted: Record<string, string> = {};
    const keys = Object.keys(obj).sort();
    for (const key of keys) {
      if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') {
        sorted[key] = String(obj[key]);
      }
    }
    return sorted;
  }

  /**
   * Tạo giao dịch thanh toán VNPay
   */
  async createPayment(params: PaymentRequest): Promise<PaymentResult> {
    if (!this.tmnCode || !this.hashSecret) {
      throw new Error('Cấu hình VNPAY_TMN_CODE hoặc VNPAY_HASH_SECRET chưa được thiết lập trên Production.');
    }

    const {
      orderId,
      amount,
      orderInfo,
      redirectUrl = this.defaultReturnUrl,
    } = params;

    const createDate = this.formatVnpDate();
    const cleanOrderInfo = orderInfo.slice(0, 100);

    const vnpParams: Record<string, any> = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: this.tmnCode,
      vnp_Locale: 'vn',
      vnp_CurrCode: 'VND',
      vnp_TxnRef: orderId,
      vnp_OrderInfo: cleanOrderInfo,
      vnp_OrderType: 'other',
      vnp_Amount: Math.round(amount * 100), // VNPay tính bằng đơn vị xu (VNĐ * 100)
      vnp_ReturnUrl: redirectUrl,
      vnp_IpAddr: '127.0.0.1',
      vnp_CreateDate: createDate,
    };

    const sortedParams = this.sortObject(vnpParams);

    // Xây dựng chuỗi query string có encode
    const signDataArray: string[] = [];
    for (const [key, value] of Object.entries(sortedParams)) {
      signDataArray.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
    }
    const signData = signDataArray.join('&');

    // Tạo chữ ký bảo mật HMAC-SHA512
    const hmac = crypto.createHmac('sha512', this.hashSecret);
    const signed = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');

    const paymentUrl = `${this.vnpUrl}?${signData}&vnp_SecureHash=${signed}`;

    logger.info(`[VnpayGateway] Khởi tạo giao dịch VNPay #${orderId} (Số tiền: ${amount} đ)...`);

    return {
      success: true,
      orderId,
      amount,
      payUrl: paymentUrl,
      resultCode: 0,
      message: 'Khởi tạo thanh toán VNPay thành công',
      isDirectComplete: false,
    };
  }

  /**
   * Xác thực chữ ký IPN Webhook từ VNPay
   */
  async verifyIpn(body: any): Promise<IpnVerificationResult> {
    try {
      if (!this.hashSecret) {
        logger.error('[VnpayGateway] VNPAY_HASH_SECRET chưa được cấu hình trên Production — từ chối IPN');
        return {
          isValid: false,
          isSuccess: false,
          orderId: body?.vnp_TxnRef || '',
          transactionId: '',
          amount: 0,
          message: 'VNPay secret is not configured',
          raw: body,
        };
      }

      const vnpParams = { ...body };
      const secureHash = vnpParams['vnp_SecureHash'];
      delete vnpParams['vnp_SecureHash'];
      delete vnpParams['vnp_SecureHashType'];

      const sortedParams = this.sortObject(vnpParams);

      const signDataArray: string[] = [];
      for (const [key, value] of Object.entries(sortedParams)) {
        signDataArray.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
      }
      const signData = signDataArray.join('&');

      const hmac = crypto.createHmac('sha512', this.hashSecret);
      const signed = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');

      const isValid = timingSafeEqualHex(secureHash, signed);
      const responseCode = body['vnp_ResponseCode'];
      const isSuccess = isValid && responseCode === '00';

      const orderId = body['vnp_TxnRef'] || '';
      const transactionId = body['vnp_TransactionNo'] || `vnp_${Date.now()}`;
      const amount = Number(body['vnp_Amount']) / 100 || 0;

      return {
        isValid,
        isSuccess,
        orderId,
        transactionId: String(transactionId),
        amount,
        message: isSuccess ? 'Thanh toán VNPay thành công' : `Giao dịch VNPay thất bại (Mã: ${responseCode})`,
        raw: body,
      };
    } catch (error: any) {
      logger.error('[VnpayGateway] Lỗi xác thực IPN VNPay:', error);
      return {
        isValid: false,
        isSuccess: false,
        orderId: body?.vnp_TxnRef || '',
        transactionId: '',
        amount: 0,
        message: error.message || 'Lỗi xác thực IPN VNPay',
        raw: body,
      };
    }
  }

  /**
   * Xác thực khi người dùng được chuyển hướng về từ cổng VNPay
   */
  async verifyReturn(query: any): Promise<ReturnVerificationResult> {
    try {
      if (!this.hashSecret) {
        return {
          isSuccess: false,
          orderId: query?.vnp_TxnRef || '',
          message: 'VNPay secret is not configured',
          raw: query,
        };
      }

      const vnpParams = { ...query };
      const secureHash = vnpParams['vnp_SecureHash'];
      delete vnpParams['vnp_SecureHash'];
      delete vnpParams['vnp_SecureHashType'];

      const sortedParams = this.sortObject(vnpParams);

      const signDataArray: string[] = [];
      for (const [key, value] of Object.entries(sortedParams)) {
        signDataArray.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
      }
      const signData = signDataArray.join('&');

      const hmac = crypto.createHmac('sha512', this.hashSecret);
      const signed = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');

      const isValid = timingSafeEqualHex(secureHash, signed);
      const responseCode = query['vnp_ResponseCode'];
      const isSuccess = isValid && responseCode === '00';

      const orderId = query['vnp_TxnRef'] || '';
      const transactionId = query['vnp_TransactionNo'];
      const amount = Number(query['vnp_Amount']) / 100 || 0;

      return {
        isSuccess,
        orderId: String(orderId),
        transactionId: transactionId ? String(transactionId) : undefined,
        amount,
        message: isSuccess ? 'Thanh toán qua VNPAY thành công!' : 'Giao dịch qua VNPAY không thành công hoặc đã bị hủy.',
        raw: query,
      };
    } catch (error: any) {
      return {
        isSuccess: false,
        orderId: query?.vnp_TxnRef || '',
        message: 'Lỗi xác thực kết quả thanh toán VNPay',
        raw: query,
      };
    }
  }
}
