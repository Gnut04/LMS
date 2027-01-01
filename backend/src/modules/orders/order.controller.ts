/**
 * backend/src/modules/orders/order.controller.ts
 *
 * Controller xử lý thanh toán đa cổng (Strategy Pattern)
 */

import { Request, Response, NextFunction } from 'express';
import { OrderService } from './order.service';

export class OrderController {
  /**
   * Khởi tạo thanh toán với bất kỳ phương thức nào ('momo' | 'vnpay' | 'vietqr' | 'free'...)
   * Hỗ trợ cả mua đơn lẻ (courseId + couponCode?) lẫn giỏ hàng đa khóa học (items[] / courseIds[])
   */
  static async createPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const {
        courseId,
        couponCode,
        items,
        courseIds,
        couponCodes,
        paymentMethod = 'momo',
        redirectUrl,
      } = req.body || {};
      const userId = req.user!.userId;

      const hasItems = Array.isArray(items) && items.length > 0;
      const hasCourseIds = Array.isArray(courseIds) && courseIds.length > 0;

      if (!courseId && !hasItems && !hasCourseIds) {
        res.status(400).json({ error: 'courseId or items is required' });
        return;
      }

      const result = await OrderService.createPayment(userId, {
        courseId,
        couponCode,
        items,
        courseIds,
        couponCodes,
        paymentMethod,
        redirectUrl,
      });
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Xử lý Webhook IPN động theo tên cổng (/orders/ipn/:gateway)
   */
  static async handleIpn(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const gatewayParam = req.params.gateway;
      const gatewayName = typeof gatewayParam === 'string' ? gatewayParam : 'vietqr';
      const result = await OrderService.handleIpn(gatewayName, req.body, req.headers);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Xác thực Return Callback động theo tên cổng (/orders/verify-return/:gateway)
   */
  static async verifyReturn(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const gatewayParam = req.params.gateway;
      const gatewayName = typeof gatewayParam === 'string' ? gatewayParam : 'momo';
      const result = await OrderService.verifyReturn(gatewayName, req.body || req.query);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Lịch sử đơn hàng của người dùng
   */
  static async getMyOrders(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const orders = await OrderService.getUserOrders(userId);
      res.status(200).json({ success: true, data: orders });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Lấy chi tiết thông tin chuyển khoản VietQR
   */
  static async getVietqrPaymentDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orderId = typeof req.params.orderId === 'string' ? req.params.orderId : String(req.params.orderId || '');
      const userId = req.user!.userId;
      const result = await OrderService.getVietqrPaymentDetails(orderId, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Học viên xác nhận đã chuyển khoản VietQR
   */
  static async confirmVietqrPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { orderId } = req.body;
      const userId = req.user!.userId;

      if (!orderId) {
        res.status(400).json({ error: 'orderId is required' });
        return;
      }

      const result = await OrderService.confirmVietqrPayment(orderId, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Kiểm tra trạng thái đơn hàng thời gian thực (Polling)
   */
  static async checkOrderStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orderId = typeof req.params.orderId === 'string' ? req.params.orderId : String(req.params.orderId || '');
      const userId = req.user!.userId;
      const result = await OrderService.checkOrderStatus(orderId, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  // ── ALIASES BACKWARD COMPATIBILITY ──────────────────────────────
  static async checkoutFree(req: Request, res: Response, next: NextFunction): Promise<void> {
    req.body.paymentMethod = 'free';
    return OrderController.createPayment(req, res, next);
  }

  static async createMomoPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
    req.body.paymentMethod = 'momo';
    return OrderController.createPayment(req, res, next);
  }

  static async handleMomoIpn(req: Request, res: Response, next: NextFunction): Promise<void> {
    req.params.gateway = 'momo';
    return OrderController.handleIpn(req, res, next);
  }

  static async verifyMomoReturn(req: Request, res: Response, next: NextFunction): Promise<void> {
    req.params.gateway = 'momo';
    return OrderController.verifyReturn(req, res, next);
  }

  static async checkout(req: Request, res: Response, next: NextFunction): Promise<void> {
    return OrderController.createPayment(req, res, next);
  }
}
