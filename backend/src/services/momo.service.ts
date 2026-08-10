/**
 * backend/src/services/momo.service.ts
 *
 * Dịch vụ tích hợp Cổng thanh toán MoMo (MoMo Payment Gateway API v2)
 * Hỗ trợ tạo giao dịch quét mã QR (Capture Wallet) và xác thực chữ ký HMAC-SHA256.
 */

import crypto from 'crypto';
import { logger } from '../utils/logger';

export interface IMomoPaymentRequest {
  orderId: string;
  amount: number;
  orderInfo: string;
  redirectUrl?: string;
  ipnUrl?: string;
  extraData?: string;
}

export interface IMomoPaymentResponse {
  partnerCode: string;
  orderId: string;
  requestId: string;
  amount: number;
  responseTime: number;
  message: string;
  resultCode: number;
  payUrl?: string;
  deeplink?: string;
  qrCodeUrl?: string;
  deeplinkWeb?: string;
}

export class MomoService {
  private static get partnerCode(): string {
    return process.env.MOMO_PARTNER_CODE || 'MOMOBKUN20180529';
  }

  private static get accessKey(): string {
    return process.env.MOMO_ACCESS_KEY || 'klm05TvNBzhg7h7j';
  }

  private static get secretKey(): string {
    return process.env.MOMO_SECRET_KEY || 'at67qH6mk8w5Y1nAyMoYKMWACiEi2bsa';
  }

  private static get apiEndpoint(): string {
    return process.env.MOMO_API_ENDPOINT || 'https://test-payment.momo.vn/v2/gateway/api/create';
  }

  private static get defaultRedirectUrl(): string {
    return process.env.MOMO_REDIRECT_URL || 'http://localhost:5173/payment/momo-return';
  }

  private static get defaultIpnUrl(): string {
    return process.env.MOMO_IPN_URL || 'http://localhost:3000/api/v1/orders/momo-ipn';
  }

  /**
   * Tạo giao dịch thanh toán MoMo
   */
  static async createPayment(params: IMomoPaymentRequest): Promise<IMomoPaymentResponse> {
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

    // 1. Tạo chuỗi ký thô (Raw Signature) theo chuẩn MoMo v2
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

    // 2. Ký chữ ký số HMAC-SHA256
    const signature = crypto
      .createHmac('sha256', this.secretKey)
      .update(rawSignature)
      .digest('hex');

    // 3. Payload gửi sang MoMo API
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

    logger.info(`[MoMo] Đang gửi yêu cầu thanh toán cho Đơn hàng #${orderId} (Số tiền: ${amount} đ)...`);

    try {
      const response = await fetch(this.apiEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
      });

      const data = (await response.json()) as IMomoPaymentResponse;
      logger.info(`[MoMo] Phản hồi từ MoMo API (ResultCode: ${data.resultCode}): ${data.message}`);

      if (data.resultCode !== 0) {
        logger.warn(`[MoMo] Tạo giao dịch MoMo không thành công: ${data.message}`);
      }

      return data;
    } catch (error) {
      logger.error('[MoMo] Lỗi khi kết nối tới MoMo Payment Gateway:', error);
      throw new Error('Không thể kết nối đến Cổng thanh toán MoMo. Vui lòng thử lại sau.');
    }
  }

  /**
   * Xác thực chữ ký IPN Webhook từ MoMo
   */
  static verifyIpnSignature(body: {
    partnerCode: string;
    orderId: string;
    requestId: string;
    amount: number;
    orderInfo: string;
    orderType: string;
    transId: number | string;
    resultCode: number;
    message: string;
    payType: string;
    responseTime: number | string;
    extraData: string;
    signature: string;
  }): boolean {
    try {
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

      return expectedSignature === signature;
    } catch (error) {
      logger.error('[MoMo] Lỗi khi xác thực chữ ký IPN:', error);
      return false;
    }
  }
}
