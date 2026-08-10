/**
 * backend/src/services/payment/payment.factory.ts
 *
 * Bộ điều phối & Quản lý Cổng thanh toán tập trung (Payment Gateway Factory)
 */

import { IPaymentGateway } from './payment.interface';
import { MomoGateway } from './gateways/momo.gateway';
import { FreeGateway } from './gateways/free.gateway';
import { VnpayGateway } from './gateways/vnpay.gateway';
import { VietqrGateway } from './gateways/vietqr.gateway';
import { Errors } from '../../common/errors/AppError';
import { logger } from '../../utils/logger';

export class PaymentFactory {
  private static gateways: Map<string, IPaymentGateway> = new Map();

  // Khởi tạo các gateway mặc định
  static {
    this.registerGateway('vietqr', new VietqrGateway());
    this.registerGateway('momo', new MomoGateway());
    this.registerGateway('free', new FreeGateway());
    this.registerGateway('vnpay', new VnpayGateway());
  }

  /**
   * Đăng ký một Cổng thanh toán mới vào hệ thống
   */
  static registerGateway(name: string, gateway: IPaymentGateway): void {
    const key = name.toLowerCase().trim();
    this.gateways.set(key, gateway);
    logger.info(`[PaymentFactory] Đã kích hoạt Cổng thanh toán Strategy: [ ${key} ]`);
  }

  /**
   * Lấy instance Cổng thanh toán theo tên phương thức
   */
  static getGateway(methodName: string = 'momo'): IPaymentGateway {
    const key = methodName.toLowerCase().trim();
    const gateway = this.gateways.get(key);

    if (!gateway) {
      const available = Array.from(this.gateways.keys()).join(', ');
      throw Errors.badRequest(
        `Phương thức thanh toán "${methodName}" không được hỗ trợ. Các phương thức hiện có: [ ${available} ]`
      );
    }

    return gateway;
  }

  /**
   * Lấy danh sách các phương thức thanh toán đang hoạt động
   */
  static getAvailableGateways(): string[] {
    return Array.from(this.gateways.keys());
  }
}
