/**
 * backend/src/modules/payouts/payout.controller.ts
 */

import { Request, Response, NextFunction } from 'express';
import { PayoutService } from './payout.service';
import { AuditLogService, AUDIT_ACTIONS } from '../system/auditLog.service';

export class PayoutController {
  /**
   * Giảng viên: Xem báo cáo doanh thu & số dư
   */
  static async getInstructorAnalytics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const data = await PayoutService.getInstructorRevenueAnalytics(instructorId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Giảng viên: Xem sao kê đơn hàng trả phí (phân trang, lọc theo khóa học)
   */
  static async getInstructorTransactions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const { page, limit, courseId, focusId } = req.query;
      const data = await PayoutService.getInstructorTransactions(instructorId, {
        page: Number(page) || 1,
        limit: Number(limit) || 20,
        courseId: courseId ? String(courseId) : undefined,
        focusId: focusId ? String(focusId) : undefined,
      });
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Giảng viên: Tạo yêu cầu rút tiền
   */
  static async requestPayout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const idempotencyKey =
        (req.headers['x-idempotency-key'] as string | undefined) || req.body?.idempotencyKey;
      const payout = await PayoutService.requestPayout(instructorId, {
        ...req.body,
        idempotencyKey,
      });
      res.status(201).json({
        success: true,
        message: 'Tạo yêu cầu rút tiền thành công. Ban Quản trị sẽ xử lý trong vòng 24-48 giờ.',
        data: payout,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Giảng viên: Hủy yêu cầu rút tiền đang ở trạng thái pending
   */
  static async cancelPayout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const { id } = req.params;
      const payout = await PayoutService.cancelPayout(instructorId, id as string);
      res.status(200).json({
        success: true,
        message: 'Đã hủy yêu cầu rút tiền và hoàn lại số dư khả dụng.',
        data: payout,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Admin: Xem tất cả yêu cầu rút tiền
   */
  static async adminGetPayouts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { status } = req.query;
      const payouts = await PayoutService.adminGetAllPayouts(status as string);
      res.status(200).json({ success: true, data: payouts });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Admin: Xử lý duyệt / từ chối rút tiền
   */
  static async adminProcessPayout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminId = req.user!.userId;
      const { id } = req.params;
      const payout = await PayoutService.adminProcessPayout(id as string, adminId, req.body);

      await AuditLogService.record({
        userId: adminId,
        action: AUDIT_ACTIONS.PAYOUT_PROCESS,
        resource: 'payout',
        resourceId: String(id),
        changes: {
          status: { before: 'pending', after: payout.status },
          amount: { before: payout.amount, after: payout.amount },
          adminNote: { before: null, after: req.body?.adminNote || null },
        },
        ip: req.ip || null,
        userAgent: req.get('user-agent') || null,
        status: 'success',
      });

      res.status(200).json({
        success: true,
        message:
          req.body.status === 'completed'
            ? 'Đã xác nhận thanh toán thành công cho Giảng viên.'
            : 'Đã từ chối yêu cầu rút tiền.',
        data: payout,
      });
    } catch (error) {
      next(error);
    }
  }
}
