/**
 * backend/src/services/payment/gateways/momo.gateway.ts
 *
 * Chiến lược thanh toán qua Ví MoMo API v2 (MoMo Payment Strategy)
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

export class MomoGateway implements IPaymentGateway {
  readonly name = 'momo';

  private get partnerCode(): string {
    if (process.env.NODE_ENV === 'production') {
      return (process.env.MOMO_PARTNER_CODE || '').trim();
    }
    return process.env.MOMO_PARTNER_CODE || 'MOMOBKUN20180529';
  }

  private get accessKey(): string {
    if (process.env.NODE_ENV === 'production') {
      return (process.env.MOMO_ACCESS_KEY || '').trim();
    }
    return process.env.MOMO_ACCESS_KEY || 'klm05TvNBzhg7h7j';
  }

  private get secretKey(): string {
    if (process.env.NODE_ENV === 'production') {
      return (process.env.MOMO_SECRET_KEY || '').trim();
    }
    return process.env.MOMO_SECRET_KEY || 'at67qH6mk8w5Y1nAyMoYKMWACiEi2bsa';
  }

  private get apiEndpoint(): string {
    return process.env.MOMO_API_ENDPOINT || 'https://test-payment.momo.vn/v2/gateway/api/create';
  }

  private get defaultRedirectUrl(): string {
    return process.env.MOMO_REDIRECT_URL || 'http://localhost:5173/payment/momo-return';
  }

  private get defaultIpnUrl(): string {
    return process.env.MOMO_IPN_URL || 'http://localhost:3000/api/v1/orders/momo-ipn';
  }

  /**
   * Tạo giao dịch MoMo
   */
  async createPayment(params: PaymentRequest): Promise<PaymentResult> {
    if (!this.partnerCode || !this.accessKey || !this.secretKey) {
      throw new Error('Cấu hình MOMO_PARTNER_CODE / MOMO_ACCESS_KEY / MOMO_SECRET_KEY chưa được thiết lập trên Production.');
    }

    const {
      orderId,
      amount,
      orderInfo,
      redirectUrl = this.defaultRedirectUrl,
      ipnUrl = this.defaultIpnUrl,
      extraData = '',
    } = params;

    const requestId = `${orderId}_${Date.now()}`;
    const requestType = 'captureWallet';

    // 1. Tạo chuỗi ký thô (Raw Signature)
    const rawSignature = [
      `accessKey=${this.accessKey}`,
      `amount=${amount}`,
      `extraData=${extraData}`,
      `ipnUrl=${ipnUrl}`,
      `orderId=${orderId}`,
      `orderInfo=${orderInfo}`,
      `partnerCode=${this.partnerCode}`,
      `redirectUrl=${redirectUrl}`,
      `requestId=${requestId}`,
      `requestType=${requestType}`,
    ].join('&');

    // 2. Ký HMAC-SHA256
    const signature = crypto
      .createHmac('sha256', this.secretKey)
      .update(rawSignature)
      .digest('hex');

    const requestBody = {
      partnerCode: this.partnerCode,
      partnerName: 'LMS Platform',
      storeId: 'LmsStore',
      requestId,
      amount,
      orderId,
      orderInfo,
      redirectUrl,
      ipnUrl,
      lang: 'vi',
      extraData,
      requestType,
      signature,
    };

    logger.info(`[MomoGateway] Khởi tạo giao dịch MoMo #${orderId} (Số tiền: ${amount} đ)...`);

    try {
      const response = await fetch(this.apiEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });

      const data = (await response.json()) as any;
      logger.info(`[MomoGateway] Kết quả từ MoMo (ResultCode: ${data.resultCode}): ${data.message}`);

      return {
        success: data.resultCode === 0,
        orderId,
        amount,
        payUrl: data.payUrl,
        qrCodeUrl: data.qrCodeUrl,
        deeplink: data.deeplink,
        resultCode: data.resultCode,
        message: data.message,
        isDirectComplete: false,
      };
    } catch (error: any) {
      logger.error('[MomoGateway] Lỗi kết nối MoMo API:', error);
      throw new Error(`Lỗi kết nối cổng MoMo: ${error.message || error}`);
    }
  }

  /**
   * Xác thực chữ ký IPN từ MoMo
   */
  async verifyIpn(body: any): Promise<IpnVerificationResult> {
    try {
      if (!this.accessKey || !this.secretKey) {
        logger.error('[MomoGateway] MOMO_ACCESS_KEY hoặc MOMO_SECRET_KEY chưa được cấu hình trên Production — từ chối IPN');
        return {
          isValid: false,
          isSuccess: false,
          orderId: body?.orderId || '',
          transactionId: '',
          amount: 0,
          message: 'MoMo credentials are not configured',
          raw: body,
        };
      }

      const {
        partnerCode,
        orderId,
        requestId,
        amount,
        orderInfo,
        orderType,
        transId,
        resultCode,
        message,
        payType,
        responseTime,
        extraData = '',
        signature,
      } = body;

      const rawSignature = [
        `accessKey=${this.accessKey}`,
        `amount=${amount}`,
        `extraData=${extraData}`,
        `message=${message}`,
        `orderId=${orderId}`,
        `orderInfo=${orderInfo}`,
        `orderType=${orderType}`,
        `partnerCode=${partnerCode}`,
        `payType=${payType}`,
        `requestId=${requestId}`,
        `responseTime=${responseTime}`,
        `resultCode=${resultCode}`,
        `transId=${transId}`,
      ].join('&');

      const expectedSignature = crypto
        .createHmac('sha256', this.secretKey)
        .update(rawSignature)
        .digest('hex');

      const isValid = timingSafeEqualHex(signature, expectedSignature);
      const isSuccess = isValid && Number(resultCode) === 0;

      return {
        isValid,
        isSuccess,
        orderId: String(orderId),
        transactionId: String(transId || requestId),
        amount: Number(amount) || 0,
        message: String(message || ''),
        raw: body,
      };
    } catch (error: any) {
      logger.error('[MomoGateway] Lỗi xử lý verifyIpn:', error);
      return {
        isValid: false,
        isSuccess: false,
        orderId: body?.orderId || '',
        transactionId: '',
        amount: 0,
        message: error.message || 'Lỗi xác thực IPN MoMo',
        raw: body,
      };
    }
  }

  /**
   * Xác thực khi người dùng được chuyển hướng về từ MoMo
   */
  async verifyReturn(query: any): Promise<ReturnVerificationResult> {
    const { orderId, resultCode, transId, message, amount } = query;
    const isSuccess = Number(resultCode) === 0;

    return {
      isSuccess,
      orderId: String(orderId || ''),
      transactionId: transId ? String(transId) : undefined,
      amount: amount ? Number(amount) : undefined,
      message: isSuccess ? 'Thanh toán qua Ví MoMo thành công!' : (message || 'Giao dịch không thành công.'),
      raw: query,
    };
  }
}
