/**
 * backend/src/modules/coupons/coupon.controller.ts
 */

import { Request, Response, NextFunction } from 'express';
import { CouponService } from './coupon.service';

export class CouponController {
  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const coupon = await CouponService.createCoupon(instructorId, req.body);
      res.status(201).json({
        success: true,
        message: 'Tạo mã giảm giá thành công.',
        data: coupon,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getMyCoupons(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const result = await CouponService.getInstructorCoupons(instructorId, req.query as any);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const couponId = String(req.params.id || '');
      const coupon = await CouponService.updateCoupon(instructorId, couponId, req.body);
      res.status(200).json({
        success: true,
        message: 'Cập nhật mã giảm giá thành công.',
        data: coupon,
      });
    } catch (error) {
      next(error);
    }
  }

  static async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const instructorId = req.user!.userId;
      const couponId = String(req.params.id || '');
      const result = await CouponService.deleteCoupon(instructorId, couponId);
      res.status(200).json({
        success: true,
        message: result.message,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async validate(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const { code, courseIds, courseId } = req.body || {};
      const resolvedCourseIds = Array.isArray(courseIds)
        ? courseIds
        : courseId
        ? [courseId]
        : [];
      const data = await CouponService.validateCouponEndpoint(userId, code, resolvedCourseIds);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
}
