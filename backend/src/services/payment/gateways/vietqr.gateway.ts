/**
 * backend/src/services/payment/gateways/vietqr.gateway.ts
 *
 * Chiến lược thanh toán Chuyển khoản VietQR (MB Bank - HA THANH TUNG)
 * Hỗ trợ tạo mã QR Napas 247 động và nhận Webhook biến động số dư (SePay / Casso).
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

function timingSafeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractAuthApiKey(authHeader: string): string {
  const trimmed = authHeader.trim();
  const match = trimmed.match(/^(?:apikey|bearer)\s+(.+)$/i);
  return match ? match[1].trim() : trimmed;
}

export class VietqrGateway implements IPaymentGateway {
  readonly name = 'vietqr';

  private get bankId(): string {
    return process.env.VIETQR_BANK_ID || 'MB';
  }

  private get accountNo(): string {
    return process.env.VIETQR_ACCOUNT_NO || '0363556904';
  }

  private get accountName(): string {
    return process.env.VIETQR_ACCOUNT_NAME || 'HA THANH TUNG';
  }

  private get template(): string {
    return process.env.VIETQR_TEMPLATE || 'compact2';
  }

  private get autoApprove(): boolean {
    return process.env.VIETQR_AUTO_APPROVE !== 'false';
  }

  /**
   * Tạo thông tin thanh toán & mã QR VietQR Napas 247
   */
  async createPayment(params: PaymentRequest): Promise<PaymentResult> {
    const { orderId, amount } = params;

    // Nội dung chuyển khoản rõ ràng ngắn gọn để quét QR tự điền
    const transferContent = `LMS ${orderId.slice(-8).toUpperCase()}`;

    // Sinh link ảnh VietQR QuickLink tiêu chuẩn
    const qrCodeUrl = `https://img.vietqr.io/image/${this.bankId}-${this.accountNo}-${this.template}.png?amount=${amount}&addInfo=${encodeURIComponent(
      transferContent
    )}&accountName=${encodeURIComponent(this.accountName)}`;

    logger.info(`[VietqrGateway] Khởi tạo VietQR đơn hàng #${orderId} (Số tiền: ${amount} đ, MBBank: ${this.accountNo})...`);

    return {
      success: true,
      orderId,
      amount,
      qrCodeUrl,
      payUrl: `/payment/vietqr/${orderId}`,
      resultCode: 0,
      message: 'Khởi tạo thông tin chuyển khoản VietQR thành công',
      isDirectComplete: false,
    };
  }

  /**
   * Xác thực Webhook thông báo biến động số dư từ Ngân hàng (SePay / Casso)
   */
  async verifyIpn(body: any, headers?: any): Promise<IpnVerificationResult> {
    try {
      const expectedApiKey = (process.env.SEPAY_API_KEY || '').trim();
      const isProduction = process.env.NODE_ENV === 'production';

      if (isProduction && !expectedApiKey) {
        logger.error('[VietqrGateway] SEPAY_API_KEY chưa được cấu hình trên Production — từ chối IPN (fail-closed)');
        return {
          isValid: false,
          isSuccess: false,
          orderId: '',
          transactionId: '',
          amount: 0,
          message: 'SePay API Key is not configured',
          raw: body,
        };
      }

      if (expectedApiKey) {
        const rawAuthHeader = headers
          ? String(headers['authorization'] || headers['Authorization'] || '')
          : '';
        const providedKey = extractAuthApiKey(rawAuthHeader);

        if (!providedKey || !timingSafeCompareStrings(providedKey, expectedApiKey)) {
          logger.warn('[VietqrGateway] SePay Webhook thiếu hoặc sai Authorization API Key');
          return {
            isValid: false,
            isSuccess: false,
            orderId: '',
            transactionId: '',
            amount: 0,
            message: 'Invalid or missing SePay API Key',
            raw: body,
          };
        }
      }

      // Hỗ trợ định dạng SePay: { accountNumber, transferType: 'in', transferAmount, content, id }
      // Hoặc payload trực tiếp: { orderId, amount, resultCode }
      const content = String(body?.content || body?.description || '');
      const transferType = String(body?.transferType || 'in').toLowerCase();
      const transferAmount = Number(body?.transferAmount || body?.amount || 0);

      // Tìm mã đơn hàng từ nội dung chuyển khoản
      let orderId = body?.orderId;
      if (!orderId && content) {
        const match = content.match(/LMS\s*([a-f0-9]+)/i);
        if (match) {
          orderId = match[1];
        }
      }

      const isIncoming = transferType === 'in';
      const isSuccess = isIncoming && transferAmount > 0;

      return {
        isValid: true,
        isSuccess,
        orderId: String(orderId || body?.orderId || ''),
        transactionId: String(body?.referenceCode || body?.id || `vqr_${Date.now()}`),
        amount: transferAmount,
        message: isSuccess ? 'Nhận tiền chuyển khoản VietQR thành công' : 'Giao dịch không hợp lệ',
        raw: body,
      };
    } catch (error: any) {
      logger.error('[VietqrGateway] Lỗi xử lý IPN VietQR:', error);
      return {
        isValid: false,
        isSuccess: false,
        orderId: body?.orderId || '',
        transactionId: '',
        amount: 0,
        message: error.message || 'Lỗi xác thực IPN VietQR',
        raw: body,
      };
    }
  }

  /**
   * Xác thực khi học viên bấm hoàn tất chuyển khoản
   */
  async verifyReturn(query: any): Promise<ReturnVerificationResult> {
    const { orderId } = query;
    return {
      isSuccess: true,
      orderId: String(orderId || ''),
      message: 'Xác nhận thông tin chuyển khoản VietQR thành công',
      raw: query,
    };
  }

  /**
   * Thông tin chi tiết tài khoản ngân hàng để hiển thị cho học viên
   */
  getBankDetails(orderId: string, amount: number) {
    const transferContent = `LMS ${orderId.slice(-8).toUpperCase()}`;
    const qrCodeUrl = `https://img.vietqr.io/image/${this.bankId}-${this.accountNo}-${this.template}.png?amount=${amount}&addInfo=${encodeURIComponent(
      transferContent
    )}&accountName=${encodeURIComponent(this.accountName)}`;

    return {
      bankId: this.bankId,
      bankName: 'MB Bank (Ngân hàng Quân Đội)',
      accountNo: this.accountNo,
      accountName: this.accountName,
      amount,
      transferContent,
      qrCodeUrl,
      autoApprove: this.autoApprove,
    };
  }
}
