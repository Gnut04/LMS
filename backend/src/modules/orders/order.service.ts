/**
 * backend/src/modules/orders/order.service.ts
 *
 * Quản lý Đơn hàng & Thanh toán đa cổng (Strategy & Factory Pattern)
 * Hỗ trợ mua đơn lẻ, giỏ hàng đa khóa học (Batch Checkout) và Mã giảm giá Giảng viên (Atomic Reservation).
 */

import mongoose, { Types } from 'mongoose';
import { Order, IOrderItem } from './order.model';
import { Course } from '../courses/course.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { Coupon } from '../coupons/coupon.model';
import { CouponService } from '../coupons/coupon.service';
import { CartService } from '../cart/cart.service';
import { NotificationService } from '../notifications/notification.service';
import { PaymentFactory } from '../../services/payment/payment.factory';
import { Errors } from '../../common/errors/AppError';
import { calculateRevenueSplit } from '../../common/constants/revenue';
import { logger } from '../../utils/logger';

const MAX_ITEMS_PER_ORDER = 20;

export interface CreatePaymentItemInput {
  courseId: string;
  couponCode?: string;
}

export interface CreatePaymentOptions {
  courseId?: string;
  couponCode?: string;
  items?: CreatePaymentItemInput[];
  courseIds?: string[];
  couponCodes?: string[];
  paymentMethod?: string;
  redirectUrl?: string;
}

function buildItemsSignature(
  items: Array<{ courseId: string | Types.ObjectId; couponCode?: string | null; finalAmount: number }>
): string {
  return [...items]
    .map((it) => `${it.courseId.toString()}:${(it.couponCode || '').toUpperCase()}:${it.finalAmount}`)
    .sort()
    .join('|');
}

export class OrderService {
  /**
   * Giải phóng nguyên tử (đúng 1 lần) toàn bộ coupon đã reserve trên 1 đơn hàng
   */
  static async releaseOrderCouponsOnce(orderId: string | Types.ObjectId): Promise<void> {
    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId.toString())) return;

    const lockedOrder = await Order.findOneAndUpdate(
      { _id: orderId, couponsReserved: true },
      { $set: { couponsReserved: false } },
      { new: false }
    );

    if (!lockedOrder || !Array.isArray(lockedOrder.reservedCouponIds) || lockedOrder.reservedCouponIds.length === 0) {
      return;
    }

    for (const couponId of lockedOrder.reservedCouponIds) {
      await CouponService.releaseCouponAtomic(couponId, lockedOrder.userId).catch((err) => {
        logger.error(`[OrderService] Lỗi giải phóng coupon ${couponId} cho đơn #${lockedOrder.id}`, {
          message: err instanceof Error ? err.message : 'Unknown error',
        });
      });
    }
  }

  /**
   * 1. Khởi tạo thanh toán đơn hàng (hỗ trợ cả mua đơn lẻ lẫn giỏ hàng đa khóa học + mã giảm giá)
   */
  static async createPayment(
    userId: string,
    courseOrOptions: string | CreatePaymentOptions,
    paymentMethodArg: string = 'vietqr',
    clientRedirectUrlArg?: string
  ) {
    const opts: CreatePaymentOptions =
      typeof courseOrOptions === 'string'
        ? {
            courseId: courseOrOptions,
            paymentMethod: paymentMethodArg,
            redirectUrl: clientRedirectUrlArg,
          }
        : courseOrOptions || {};

    const normalizedRequestedMethod = String(opts.paymentMethod || paymentMethodArg || 'vietqr')
      .toLowerCase()
      .trim();
    const clientRedirectUrl = opts.redirectUrl ?? clientRedirectUrlArg;

    // 1.1 Chuẩn hóa danh sách khóa học & mã giảm giá đầu vào
    let isSingleCourseRequest = false;
    const rawCourseIds: string[] = [];
    const perCourseCouponMap = new Map<string, string>();
    const globalCouponCodes: string[] = [];

    if (Array.isArray(opts.items) && opts.items.length > 0) {
      for (const item of opts.items) {
        const cid = String(item?.courseId || '').trim();
        if (!cid) continue;
        if (!rawCourseIds.includes(cid)) {
          rawCourseIds.push(cid);
        }
        const code = String(item?.couponCode || '').trim().toUpperCase();
        if (code && !perCourseCouponMap.has(cid)) {
          perCourseCouponMap.set(cid, code);
        }
      }
    } else if (Array.isArray(opts.courseIds) && opts.courseIds.length > 0) {
      for (const rawCid of opts.courseIds) {
        const cid = String(rawCid || '').trim();
        if (cid && !rawCourseIds.includes(cid)) {
          rawCourseIds.push(cid);
        }
      }
      if (Array.isArray(opts.couponCodes)) {
        for (const rawCode of opts.couponCodes) {
          const code = String(rawCode || '').trim().toUpperCase();
          if (code && !globalCouponCodes.includes(code)) {
            globalCouponCodes.push(code);
          }
        }
      }
      if (opts.couponCode) {
        const code = String(opts.couponCode).trim().toUpperCase();
        if (code && !globalCouponCodes.includes(code)) {
          globalCouponCodes.push(code);
        }
      }
    } else if (opts.courseId) {
      isSingleCourseRequest = true;
      const cid = String(opts.courseId).trim();
      rawCourseIds.push(cid);
      if (opts.couponCode) {
        const code = String(opts.couponCode).trim().toUpperCase();
        if (code) perCourseCouponMap.set(cid, code);
      }
    }

    if (rawCourseIds.length === 0) {
      throw Errors.badRequest('Vui lòng chọn ít nhất 1 khóa học để thanh toán.');
    }
    if (rawCourseIds.length > MAX_ITEMS_PER_ORDER) {
      throw Errors.badRequest(`Mỗi đơn hàng chỉ hỗ trợ tối đa ${MAX_ITEMS_PER_ORDER} khóa học.`);
    }
    if (rawCourseIds.some((cid) => !mongoose.Types.ObjectId.isValid(cid))) {
      throw Errors.badRequest('Mã khóa học không hợp lệ.');
    }

    // 1.2 Tải & xác minh tất cả khóa học đều published và không phải của chính user
    const courses = await Course.find({ _id: { $in: rawCourseIds } });
    const courseMap = new Map<string, (typeof courses)[number]>();
    for (const c of courses) {
      courseMap.set(c._id.toString(), c);
    }

    const orderedCourses = rawCourseIds.map((cid) => {
      const c = courseMap.get(cid);
      if (!c || c.status !== 'published') {
        throw Errors.notFound('Khóa học không tồn tại hoặc chưa được xuất bản.');
      }
      if (c.instructorId.toString() === userId) {
        throw Errors.forbidden(`Bạn không thể tự mua khóa học "${c.title}" của chính mình.`);
      }
      return c;
    });

    // 1.3 Kiểm tra Enrollment hiện có
    const existingEnrollments = await Enrollment.find({
      userId,
      courseId: { $in: rawCourseIds },
      status: { $in: ['active', 'completed'] },
    }).lean();

    if (existingEnrollments.length > 0) {
      if (isSingleCourseRequest) {
        return {
          alreadyEnrolled: true,
          isEnrolled: true,
          message: 'Bạn đã tham gia khóa học này trước đó.',
          course: orderedCourses[0],
        };
      }
      const ownedTitles = existingEnrollments
        .map((e) => courseMap.get(e.courseId.toString())?.title || e.courseId.toString())
        .join(', ');
      throw Errors.conflict(`Bạn đã sở hữu khóa học sau trong giỏ hàng: ${ownedTitles}.`);
    }

    // 1.4 Hết hạn các đơn pending quá 60 phút của user (và giải phóng coupon nếu có)
    await this.expireStalePendingOrders({ userId });

    // 1.4b Nếu là MoMo, hủy các đơn MoMo pending cũ & giải phóng coupon trước khi validate lại coupon
    if (normalizedRequestedMethod === 'momo') {
      const staleMomoOrders = await Order.find({
        userId,
        status: 'pending',
        paymentMethod: 'momo',
      });
      for (const stale of staleMomoOrders) {
        const cancelled = await Order.findOneAndUpdate(
          { _id: stale._id, status: 'pending' },
          { $set: { status: 'cancelled' } },
          { new: true }
        );
        if (cancelled) {
          await this.releaseOrderCouponsOnce(cancelled._id);
        }
      }
    }

    // 1.4c Fast-path tái sử dụng đơn VietQR/VNPay pending còn hạn trùng chính xác (courseIds + couponCodes)
    // Thực hiện trước bước validateCouponForCourses để không báo lỗi "đã sử dụng / hết lượt" do chính đơn pending này đang giữ chỗ
    if (normalizedRequestedMethod === 'vietqr' || normalizedRequestedMethod === 'vnpay') {
      const requestedCourseCouponSig = orderedCourses
        .map((c) => `${c._id.toString()}:${perCourseCouponMap.get(c._id.toString()) || ''}`)
        .sort()
        .join('|');
      const requestedGlobalSig = [...globalCouponCodes].sort().join(',');

      const candidatePendingOrders = await Order.find({
        userId,
        status: 'pending',
        paymentMethod: normalizedRequestedMethod,
        amount: { $gt: 0 },
      }).sort({ createdAt: -1 });

      for (const candidate of candidatePendingOrders) {
        const candItems =
          Array.isArray(candidate.items) && candidate.items.length > 0
            ? candidate.items
            : [{ courseId: candidate.courseId, couponCode: null, finalAmount: candidate.amount }];

        const candCourseCouponSig = candItems
          .map((it) => `${it.courseId.toString()}:${(it.couponCode || '').toUpperCase()}`)
          .sort()
          .join('|');

        const candCourseIdsSig = candItems
          .map((it) => it.courseId.toString())
          .sort()
          .join('|');
        const reqCourseIdsSig = orderedCourses
          .map((c) => c._id.toString())
          .sort()
          .join('|');
        const candUniqueCouponsSig = Array.from(
          new Set(candItems.map((it) => (it.couponCode || '').toUpperCase()).filter(Boolean))
        )
          .sort()
          .join(',');

        const isExactMatch =
          globalCouponCodes.length === 0
            ? candCourseCouponSig === requestedCourseCouponSig
            : candCourseIdsSig === reqCourseIdsSig && candUniqueCouponsSig === requestedGlobalSig;

        if (isExactMatch) {
          const gateway = PaymentFactory.getGateway(normalizedRequestedMethod);
          const firstCourse = orderedCourses[0];
          const cleanTitle = firstCourse.title.replace(/[^\w\s\u00C0-\u1EF9]/gi, '').slice(0, 50);
          const orderInfo =
            candItems.length > 1
              ? `LMS - Thanh toan ${candItems.length} khoa hoc`
              : `LMS - Thanh toan: ${cleanTitle}`;
          const gatewayResult = await gateway.createPayment({
            orderId: candidate.id,
            amount: candidate.amount,
            orderInfo,
            redirectUrl: clientRedirectUrl,
          });
          return {
            success: gatewayResult.success,
            orderId: candidate.id,
            amount: candidate.amount,
            subtotal: candidate.subtotal ?? candidate.amount,
            discountAmount: candidate.discountAmount ?? 0,
            items: candidate.items,
            payUrl: gatewayResult.payUrl,
            qrCodeUrl: gatewayResult.qrCodeUrl,
            deeplink: gatewayResult.deeplink,
            message: gatewayResult.message,
            paymentMethod: gateway.name,
          };
        }
      }
    }

    // 1.5 Xác thực & phân bổ Mã giảm giá phía Server (không stack nhiều mã trên 1 khóa)
    const hasRequestedCoupon = perCourseCouponMap.size > 0 || globalCouponCodes.length > 0;
    const allCoursesFree = orderedCourses.every((c) => Boolean(c.isFree || c.price === 0));

    // [AUD-P0-01] Chặn tuyệt đối dùng 'free' cho khóa có phí khi không có mã giảm giá
    if (!allCoursesFree && !hasRequestedCoupon && normalizedRequestedMethod === 'free') {
      throw Errors.badRequest('Khóa học có phí không thể sử dụng phương thức thanh toán miễn phí.');
    }

    // Gom danh sách mã unique cần áp dụng:
    // - Nếu truyền perCourseCouponMap: gom các courseId theo cùng couponCode để 1 mã áp cho nhiều khóa của cùng GV chỉ tính & reserve 1 lần
    // - Nếu truyền globalCouponCodes: áp lần lượt cho các khóa chưa được gắn mã
    const uniqueCouponTargets = new Map<string, string[]>();
    for (const [cid, code] of perCourseCouponMap.entries()) {
      const list = uniqueCouponTargets.get(code) || [];
      list.push(cid);
      uniqueCouponTargets.set(code, list);
    }

    const allocatedByCourseId = new Map<
      string,
      { discountAmount: number; couponId: Types.ObjectId; couponCode: string }
    >();
    const couponsToReserve: Array<{ _id: Types.ObjectId; code: string }> = [];

    for (const [code, targetCids] of uniqueCouponTargets.entries()) {
      const targetCourses = targetCids.map((cid) => courseMap.get(cid)!);
      const validation = await CouponService.validateCouponForCourses(userId, code, targetCourses);
      couponsToReserve.push({ _id: validation.coupon._id, code: validation.code });
      for (const [cid, alloc] of Object.entries(validation.itemAllocations)) {
        allocatedByCourseId.set(cid, {
          discountAmount: alloc.discountAmount,
          couponId: validation.coupon._id,
          couponCode: validation.code,
        });
      }
    }

    for (const code of globalCouponCodes) {
      if (uniqueCouponTargets.has(code)) continue;
      const unassignedCourses = orderedCourses.filter((c) => !allocatedByCourseId.has(c._id.toString()));
      if (unassignedCourses.length === 0) break;
      const validation = await CouponService.validateCouponForCourses(userId, code, unassignedCourses);
      couponsToReserve.push({ _id: validation.coupon._id, code: validation.code });
      for (const [cid, alloc] of Object.entries(validation.itemAllocations)) {
        allocatedByCourseId.set(cid, {
          discountAmount: alloc.discountAmount,
          couponId: validation.coupon._id,
          couponCode: validation.code,
        });
      }
    }

    // 1.6 Xây dựng OrderItems + tính subtotal, discountAmount, amount (tổng finalAmount)
    const orderItems: IOrderItem[] = orderedCourses.map((c) => {
      const cid = c._id.toString();
      const origPrice = c.isFree ? 0 : Math.round(Number(c.price || 0));
      const alloc = allocatedByCourseId.get(cid);
      const itemDiscount = alloc ? Math.min(origPrice, alloc.discountAmount) : 0;
      const finalAmount = Math.max(0, origPrice - itemDiscount);
      const { platformFee, instructorEarned } = calculateRevenueSplit(finalAmount);

      return {
        courseId: c._id,
        instructorId: c.instructorId,
        originalPrice: origPrice,
        discountAmount: itemDiscount,
        finalAmount,
        couponId: alloc?.couponId ?? null,
        couponCode: alloc?.couponCode ?? null,
        platformFee,
        instructorEarned,
      };
    });

    const subtotal = orderItems.reduce((sum, it) => sum + it.originalPrice, 0);
    const totalDiscount = orderItems.reduce((sum, it) => sum + it.discountAmount, 0);
    const expectedAmount = orderItems.reduce((sum, it) => sum + it.finalAmount, 0);

    // [AUD-P0-01] Nếu sau khi áp mã vẫn còn phí (> 0) mà client yêu cầu 'free' -> chặn 400
    if (expectedAmount > 0 && normalizedRequestedMethod === 'free') {
      throw Errors.badRequest('Khóa học có phí không thể sử dụng phương thức thanh toán miễn phí.');
    }

    // Nếu tổng thực trả === 0 (khóa miễn phí hoặc mã giảm 100%) -> dùng FreeGateway
    const selectedMethod = expectedAmount === 0 ? 'free' : normalizedRequestedMethod;

    // Validate số tiền tối thiểu theo yêu cầu cổng thanh toán khi amount > 0
    if (expectedAmount > 0) {
      if (selectedMethod === 'vnpay' && expectedAmount < 5000) {
        throw Errors.badRequest(
          'Cổng VNPay yêu cầu số tiền thanh toán tối thiểu 5.000đ. Vui lòng chọn VietQR hoặc điều chỉnh mã giảm giá.'
        );
      }
      if (selectedMethod === 'momo' && expectedAmount < 1000) {
        throw Errors.badRequest(
          'Cổng MoMo yêu cầu số tiền thanh toán tối thiểu 1.000đ. Vui lòng chọn VietQR hoặc điều chỉnh mã giảm giá.'
        );
      }
    }

    const gateway = PaymentFactory.getGateway(selectedMethod);
    const incomingSignature = buildItemsSignature(orderItems);

    let order = null;
    if (expectedAmount > 0 && (gateway.name === 'vietqr' || gateway.name === 'vnpay')) {
      // Tái sử dụng đơn pending còn hạn trùng chính xác (userId, paymentMethod, amount, items+coupons)
      // Lưu ý: khi tái sử dụng, KHÔNG reserve coupon lại lần 2!
      const candidatePendingOrders = await Order.find({
        userId,
        status: 'pending',
        paymentMethod: gateway.name,
        amount: expectedAmount,
      }).sort({ createdAt: -1 });

      for (const candidate of candidatePendingOrders) {
        const candItems =
          Array.isArray(candidate.items) && candidate.items.length > 0
            ? candidate.items
            : [{ courseId: candidate.courseId, couponCode: null, finalAmount: candidate.amount }];
        if (buildItemsSignature(candItems) === incomingSignature) {
          order = candidate;
          break;
        }
      }
    } else if (expectedAmount > 0 && gateway.name === 'momo') {
      // Hủy đơn MoMo pending cũ của user và giải phóng coupon đã reserve trước khi tạo đơn mới
      const staleMomoOrders = await Order.find({
        userId,
        status: 'pending',
        paymentMethod: 'momo',
      });
      for (const stale of staleMomoOrders) {
        const cancelled = await Order.findOneAndUpdate(
          { _id: stale._id, status: 'pending' },
          { $set: { status: 'cancelled' } },
          { new: true }
        );
        if (cancelled) {
          await this.releaseOrderCouponsOnce(cancelled._id);
        }
      }
    }

    if (!order) {
      // 1.7 Giữ chỗ nguyên tử toàn bộ coupon trước khi tạo đơn (rollback toàn bộ nếu mã thứ k fail)
      const reservedCouponIds: Types.ObjectId[] = [];
      try {
        for (const c of couponsToReserve) {
          await CouponService.reserveCouponAtomic(c._id, userId);
          reservedCouponIds.push(c._id);
        }
      } catch (err) {
        for (const rId of reservedCouponIds) {
          await CouponService.releaseCouponAtomic(rId, userId).catch(() => {});
        }
        throw err;
      }

      try {
        order = await Order.create({
          userId,
          courseId: orderedCourses[0]._id,
          items: orderItems,
          subtotal,
          discountAmount: totalDiscount,
          amount: expectedAmount,
          status: 'pending',
          paymentMethod: gateway.name,
          couponsReserved: reservedCouponIds.length > 0,
          reservedCouponIds,
        });
      } catch (err) {
        for (const rId of reservedCouponIds) {
          await CouponService.releaseCouponAtomic(rId, userId).catch(() => {});
        }
        throw err;
      }
    }

    const firstCourse = orderedCourses[0];
    const cleanTitle = firstCourse.title.replace(/[^\w\s\u00C0-\u1EF9]/gi, '').slice(0, 50);
    const orderInfo =
      orderItems.length > 1
        ? `LMS - Thanh toan ${orderItems.length} khoa hoc`
        : `LMS - Thanh toan: ${cleanTitle}`;

    // 1.8 Gọi Strategy tạo thanh toán (nếu lỗi -> hủy/fail đơn & giải phóng coupon ngay)
    let gatewayResult;
    try {
      gatewayResult = await gateway.createPayment({
        orderId: order.id,
        amount: order.amount,
        orderInfo,
        redirectUrl: clientRedirectUrl,
      });
    } catch (err) {
      await Order.findOneAndUpdate(
        { _id: order._id, status: 'pending' },
        { $set: { status: 'failed' } }
      );
      await this.releaseOrderCouponsOnce(order._id);
      throw err;
    }

    if (!gatewayResult.success && !gatewayResult.isDirectComplete) {
      await Order.findOneAndUpdate(
        { _id: order._id, status: 'pending' },
        { $set: { status: 'failed' } }
      );
      await this.releaseOrderCouponsOnce(order._id);
    }

    // Nếu cổng hoàn tất trực tiếp (Free Gateway cho khóa miễn phí hoặc mã giảm 100%)
    if (gatewayResult.isDirectComplete) {
      const completedOrder = await this.completeOrder(order.id, `free_${order.id}_${Date.now()}`);
      return {
        success: true,
        isEnrolled: true,
        order: completedOrder,
        course: firstCourse,
        courses: orderedCourses,
        items: orderItems,
        subtotal,
        discountAmount: totalDiscount,
        amount: expectedAmount,
        message: gatewayResult.message,
        paymentMethod: gateway.name,
      };
    }

    return {
      success: gatewayResult.success,
      orderId: order.id,
      amount: order.amount,
      subtotal: order.subtotal ?? subtotal,
      discountAmount: order.discountAmount ?? totalDiscount,
      items: order.items,
      payUrl: gatewayResult.payUrl,
      qrCodeUrl: gatewayResult.qrCodeUrl,
      deeplink: gatewayResult.deeplink,
      resultCode: gatewayResult.resultCode,
      message: gatewayResult.message,
      paymentMethod: gateway.name,
    };
  }

  /**
   * 2. Xử lý Webhook IPN từ bất kỳ Cổng thanh toán nào (Dynamic IPN Handler)
   */
  static async handleIpn(gatewayName: string = 'vnpay', ipnBody: any, headers?: any) {
    logger.info(`[Payment IPN] Nhận callback từ cổng [ ${gatewayName} ]`);

    const gateway = PaymentFactory.getGateway(gatewayName);
    const ipnResult = await gateway.verifyIpn(ipnBody, headers);

    if (!ipnResult.isValid) {
      logger.error(`[Payment IPN] Chữ ký không hợp lệ từ cổng [ ${gatewayName} ]`);
      return { success: false, message: 'Invalid IPN signature' };
    }

    let order = null;
    if (mongoose.Types.ObjectId.isValid(ipnResult.orderId)) {
      order = await Order.findById(ipnResult.orderId);
    } else if (ipnResult.orderId && ipnResult.orderId.length >= 6) {
      const normalizedCode = ipnResult.orderId.trim().toUpperCase();
      order = await Order.findOne({ orderCode: normalizedCode }).sort({ createdAt: -1 });

      if (!order) {
        const legacyPending = await Order.find({
          status: 'pending',
          orderCode: { $exists: false },
        })
          .select('_id userId courseId amount status paymentMethod transactionId')
          .sort({ createdAt: -1 })
          .limit(50);
        order = legacyPending.find((o) => o.id.toUpperCase().endsWith(normalizedCode)) || null;
      }
    }

    if (!order) {
      logger.error(`[Payment IPN] Không tìm thấy đơn hàng #${ipnResult.orderId}`);
      return { success: false, message: 'Order not found' };
    }

    // [AUD-P1-01] Ràng buộc chặt cổng thanh toán của đơn hàng phải khớp cổng gửi IPN
    if (order.paymentMethod && order.paymentMethod !== gateway.name) {
      logger.warn(
        `[Payment IPN] Lệch cổng thanh toán cho đơn #${order.id}: đơn thuộc [${order.paymentMethod}], IPN từ [${gateway.name}]`
      );
      return { success: false, message: 'Payment gateway mismatch' };
    }

    // [AUD-P1-02] Tự động hủy đơn pending đã hết hạn 60 phút trước khi xét chốt đơn
    if (order.status === 'pending') {
      await this.expireStalePendingOrders({ orderId: order.id });
      const refreshedOrder = await Order.findById(order.id);
      if (refreshedOrder) {
        order = refreshedOrder;
      }
    }

    if (ipnResult.isSuccess) {
      if (order.status === 'completed') {
        return { success: true, message: 'Đơn hàng đã được hoàn tất trước đó' };
      }
      if (order.status === 'cancelled' || order.status === 'refunded') {
        logger.warn(
          `[Payment IPN] CẢNH BÁO ĐỐI SOÁT THỦ CÔNG: Nhận tín hiệu tiền thành công (Txn: ${ipnResult.transactionId}) cho đơn hàng #${order.id} đã ở trạng thái ${order.status}`
        );
        return { success: false, message: 'Order already cancelled or refunded' };
      }

      const rawCurrency =
        ipnResult.raw?.currency || ipnResult.raw?.currCode || ipnResult.raw?.vnp_CurrCode;
      if (rawCurrency && String(rawCurrency).toUpperCase() !== 'VND') {
        logger.error(
          `[Payment IPN] Sai loại tiền tệ cho đơn hàng #${order.id} (Txn: ${ipnResult.transactionId}): ${rawCurrency}`
        );
        return { success: false, message: 'Invalid currency' };
      }

      const paidAmount = Number(ipnResult.amount);
      if (!Number.isFinite(paidAmount) || paidAmount <= 0 || paidAmount !== order.amount) {
        logger.error(
          `[Payment IPN] Số tiền không khớp cho đơn hàng #${order.id} (Txn: ${ipnResult.transactionId}): nhận ${paidAmount}, cần ${order.amount}`
        );
        return {
          success: false,
          message:
            paidAmount < order.amount ? 'Insufficient payment amount' : 'Payment amount mismatch',
        };
      }

      if (ipnResult.transactionId) {
        const duplicateTxn = await Order.findOne({
          _id: { $ne: order._id },
          transactionId: ipnResult.transactionId,
          status: 'completed',
        }).lean();
        if (duplicateTxn) {
          logger.error(
            `[Payment IPN] Transaction ID đã được sử dụng cho đơn hàng khác: ${ipnResult.transactionId}`
          );
          return { success: false, message: 'Duplicate transactionId' };
        }
      }

      await this.completeOrder(order.id, ipnResult.transactionId);
      logger.info(`[Payment IPN] Đơn hàng #${order.id} hoàn tất thành công qua [ ${gatewayName} ]`);
    } else {
      if (order.status === 'pending') {
        order.status = 'failed';
        await order.save();
        await this.releaseOrderCouponsOnce(order._id);
        logger.warn(`[Payment IPN] Đơn hàng #${order.id} thanh toán thất bại`);
      }
    }

    return { success: true, message: ipnResult.message };
  }

  /**
   * 3. Xác thực kết quả khi người dùng redirect trở về từ cổng thanh toán
   */
  static async verifyReturn(gatewayName: string = 'vnpay', query: any) {
    const gateway = PaymentFactory.getGateway(gatewayName);
    const returnResult = await gateway.verifyReturn(query);

    if (!returnResult.orderId) {
      throw Errors.badRequest('Thiếu thông tin mã đơn hàng.');
    }

    if (!mongoose.Types.ObjectId.isValid(returnResult.orderId)) {
      throw Errors.badRequest('Mã đơn hàng không hợp lệ.');
    }

    await this.expireStalePendingOrders({ orderId: returnResult.orderId });

    const order = await Order.findById(returnResult.orderId)
      .populate('courseId', '_id title slug thumbnail price isFree')
      .populate('items.courseId', '_id title slug thumbnail price isFree');
    if (!order) {
      throw Errors.notFound('Không tìm thấy thông tin đơn hàng.');
    }

    const buildSafePayload = (doc: any) => {
      const courseDoc = doc?.courseId && typeof doc.courseId === 'object' ? doc.courseId : null;
      const safeItems =
        Array.isArray(doc?.items) && doc.items.length > 0
          ? doc.items.map((it: any) => ({
              courseId: it.courseId?._id || it.courseId,
              course:
                it.courseId && typeof it.courseId === 'object'
                  ? {
                      _id: it.courseId._id,
                      title: it.courseId.title,
                      slug: it.courseId.slug,
                      thumbnail: it.courseId.thumbnail,
                    }
                  : null,
              originalPrice: it.originalPrice,
              discountAmount: it.discountAmount,
              finalAmount: it.finalAmount,
              couponCode: it.couponCode || null,
            }))
          : [];
      return {
        order: doc
          ? {
              _id: doc._id,
              status: doc.status,
              amount: doc.amount,
              subtotal: doc.subtotal ?? doc.amount,
              discountAmount: doc.discountAmount ?? 0,
              paymentMethod: doc.paymentMethod,
              items: safeItems,
            }
          : null,
        course: courseDoc
          ? {
              _id: courseDoc._id,
              title: courseDoc.title,
              slug: courseDoc.slug,
            }
          : null,
        items: safeItems,
      };
    };

    if (order.paymentMethod && order.paymentMethod !== gateway.name) {
      const safe = buildSafePayload(order);
      return {
        success: false,
        ...safe,
        message: 'Payment gateway mismatch',
      };
    }

    const supportsVerifiedReturn = gatewayName === 'vnpay';

    if (supportsVerifiedReturn && returnResult.isSuccess && order.status === 'pending') {
      const rawCurrency = query?.vnp_CurrCode || query?.currency;
      const currencyValid = !rawCurrency || String(rawCurrency).toUpperCase() === 'VND';
      const paidAmount = Number(returnResult.amount);
      const amountMatches =
        Number.isFinite(paidAmount) && paidAmount > 0 && paidAmount === order.amount;

      let duplicateTxn = null;
      if (returnResult.transactionId) {
        duplicateTxn = await Order.findOne({
          _id: { $ne: order._id },
          transactionId: returnResult.transactionId,
          status: 'completed',
        }).lean();
      }

      if (!currencyValid || !amountMatches || duplicateTxn) {
        logger.error(
          `[Payment Return] Đối soát giao dịch thất bại cho đơn hàng #${order.id} (Txn: ${returnResult.transactionId})`
        );
      } else {
        await this.completeOrder(
          order.id,
          returnResult.transactionId || `return_${order.id}_${Date.now()}`
        );
      }
    } else if (supportsVerifiedReturn && !returnResult.isSuccess && order.status === 'pending') {
      order.status = 'failed';
      await order.save();
      await this.releaseOrderCouponsOnce(order._id);
    }

    const reloadedOrder = await Order.findById(returnResult.orderId)
      .populate('courseId', '_id title slug thumbnail price isFree')
      .populate('items.courseId', '_id title slug thumbnail price isFree');
    const isOrderCompleted = reloadedOrder?.status === 'completed';
    const safe = buildSafePayload(reloadedOrder);

    return {
      success: supportsVerifiedReturn
        ? returnResult.isSuccess && isOrderCompleted
        : isOrderCompleted,
      ...safe,
      message: supportsVerifiedReturn
        ? isOrderCompleted
          ? returnResult.message
          : 'Giao dịch chưa được xác nhận hoàn tất.'
        : isOrderCompleted
        ? returnResult.message
        : 'Đơn hàng đang chờ xác nhận thanh toán từ hệ thống.',
    };
  }

  /**
   * 4. Hoàn tất đơn hàng, kích hoạt/tái kích hoạt Enrollment cho TẤT CẢ khóa trong đơn & dọn Cart
   */
  static async completeOrder(orderId: string, transactionId: string) {
    // Atomic state transition: chỉ cho phép chuyển từ pending/failed -> completed
    const order = await Order.findOneAndUpdate(
      { _id: orderId, status: { $in: ['pending', 'failed'] } },
      { $set: { status: 'completed', transactionId } },
      { new: true }
    );

    if (!order) {
      const existingOrder = await Order.findById(orderId);
      if (!existingOrder) throw Errors.notFound('Đơn hàng');
      return existingOrder;
    }

    // Re-claim coupon idempotent nếu IPN thành công đến trễ sau khi đơn từng bị đánh dấu failed
    if (
      Array.isArray(order.reservedCouponIds) &&
      order.reservedCouponIds.length > 0 &&
      !order.couponsReserved
    ) {
      for (const couponId of order.reservedCouponIds) {
        await Coupon.findOneAndUpdate(
          { _id: couponId, usedBy: { $ne: order.userId } },
          { $inc: { usedCount: 1 }, $addToSet: { usedBy: order.userId } }
        ).catch(() => {});
      }
      await Order.updateOne({ _id: order._id }, { $set: { couponsReserved: true } });
    }

    // Chuẩn hóa danh sách items (fallback 1 item cho đơn cũ chưa có items[])
    const effectiveItems: Array<{
      courseId: Types.ObjectId;
      originalPrice: number;
      discountAmount: number;
      finalAmount: number;
      couponCode: string | null;
    }> =
      Array.isArray(order.items) && order.items.length > 0
        ? order.items.map((it) => ({
            courseId: it.courseId,
            originalPrice: it.originalPrice,
            discountAmount: it.discountAmount || 0,
            finalAmount: it.finalAmount,
            couponCode: it.couponCode || null,
          }))
        : [
            {
              courseId: order.courseId,
              originalPrice: order.subtotal || order.amount,
              discountAmount: order.discountAmount || 0,
              finalAmount: order.amount,
              couponCode: null,
            },
          ];

    const activatedCourses: Array<{
      course: any;
      finalAmount: number;
      enrollmentId: string | null;
    }> = [];

    for (const item of effectiveItems) {
      const existingEnrollment = await Enrollment.findOne({
        userId: order.userId,
        courseId: item.courseId,
      });

      let activatedEnrollment = false;
      let activatedEnrollmentId: string | null = null;

      if (!existingEnrollment) {
        try {
          const created = await Enrollment.create({
            userId: order.userId,
            courseId: item.courseId,
            price: item.finalAmount, // Nguồn sự thật cho PayoutService (95%/5% trên thực thu)
            orderId: order._id,
            originalPrice: item.originalPrice,
            discountAmount: item.discountAmount,
            couponCode: item.couponCode,
            status: 'active',
            paymentId: transactionId || order.id,
          });
          activatedEnrollment = true;
          activatedEnrollmentId = created._id.toString();
        } catch (err: any) {
          if (err?.code === 11000) {
            // Đã có Enrollment active sẵn cho khóa này -> bỏ qua khóa này và tiếp tục các khóa còn lại
            continue;
          }
          throw err;
        }
      } else if (
        existingEnrollment.status === 'cancelled' ||
        existingEnrollment.status === 'expired'
      ) {
        const reactivated = await Enrollment.findOneAndUpdate(
          {
            _id: existingEnrollment._id,
            status: { $in: ['cancelled', 'expired'] },
          },
          {
            $set: {
              status: 'active',
              price: item.finalAmount,
              orderId: order._id,
              originalPrice: item.originalPrice,
              discountAmount: item.discountAmount,
              couponCode: item.couponCode,
              paymentId: transactionId || order.id,
              enrolledAt: new Date(),
              completedAt: null,
              expiresAt: null,
            },
          },
          { new: true }
        );
        if (reactivated) {
          activatedEnrollment = true;
          activatedEnrollmentId = reactivated._id.toString();
        }
      }

      if (activatedEnrollment) {
        const course = await Course.findByIdAndUpdate(
          item.courseId,
          { $inc: { enrollmentCount: 1 } },
          { new: true }
        );
        if (course) {
          activatedCourses.push({
            course,
            finalAmount: item.finalAmount,
            enrollmentId: activatedEnrollmentId,
          });
        }
      }
    }

    // Gửi thông báo cho Học viên & từng Giảng viên kèm Deep-Link chuẩn hóa
    if (activatedCourses.length > 0) {
      if (activatedCourses.length === 1) {
        const { course } = activatedCourses[0];
        await NotificationService.createNotification({
          userId: order.userId.toString(),
          title: 'Đăng ký khóa học thành công!',
          message: `Bạn đã ghi danh thành công khóa học "${course.title}". Hãy bắt đầu học ngay nhé!`,
          type: 'new_enrollment',
          link: `/courses/${course.slug}/learn`,
        });
      } else {
        await NotificationService.createNotification({
          userId: order.userId.toString(),
          title: `Đăng ký thành công ${activatedCourses.length} khóa học!`,
          message: `Bạn đã kích hoạt thành công ${activatedCourses.length} khóa học từ đơn hàng #${order.orderCode || order.id}. Hãy bắt đầu học ngay nhé!`,
          type: 'new_enrollment',
          link: `/my-orders?orderId=${order._id.toString()}`,
        });
      }

      for (const { course, finalAmount, enrollmentId } of activatedCourses) {
        const isPaid = !course.isFree && finalAmount > 0;
        const instructorEarned = isPaid ? calculateRevenueSplit(finalAmount).instructorEarned : 0;
        const instructorLink =
          isPaid && enrollmentId
            ? `/instructor/revenue?tab=transactions&enrollmentId=${enrollmentId}`
            : `/instructor/revenue?tab=courses&courseId=${course._id.toString()}`;
        await NotificationService.createNotification({
          userId: course.instructorId.toString(),
          title: 'Học viên mới tham gia khóa học!',
          message: !isPaid
            ? `Có học viên vừa tham gia khóa học "${course.title}" (0 đ).`
            : `Có học viên vừa mua khóa học "${course.title}". Doanh thu thực nhận: +${instructorEarned.toLocaleString('vi-VN')} đ.`,
          type: 'new_enrollment',
          link: instructorLink,
        });
      }
    }

    // Tự động gỡ các khóa học vừa mua thành công khỏi Giỏ hàng của user
    await CartService.removeCoursesFromCart(
      order.userId,
      effectiveItems.map((it) => it.courseId)
    ).catch(() => {});

    return order;
  }

  /**
   * Lazy expiration: Tự động hủy các đơn pending quá hạn (60 phút) VÀ giải phóng coupon đã reserve
   */
  static async expireStalePendingOrders(
    filter?: { userId?: string; orderId?: string },
    ttlMinutes: number = 60
  ): Promise<number> {
    const cutoffDate = new Date(Date.now() - ttlMinutes * 60 * 1000);
    const query: Record<string, any> = {
      status: 'pending',
      createdAt: { $lt: cutoffDate },
    };

    if (filter?.userId) {
      query.userId = filter.userId;
    }

    if (filter?.orderId) {
      if (!mongoose.Types.ObjectId.isValid(filter.orderId)) {
        return 0;
      }
      query._id = filter.orderId;
    }

    const staleOrders = await Order.find(query).select('_id couponsReserved').lean();
    if (staleOrders.length === 0) return 0;

    let cancelledCount = 0;
    for (const stale of staleOrders) {
      const cancelled = await Order.findOneAndUpdate(
        { _id: stale._id, status: 'pending' },
        { $set: { status: 'cancelled' } },
        { new: true }
      );
      if (cancelled) {
        cancelledCount += 1;
        if (cancelled.couponsReserved) {
          await this.releaseOrderCouponsOnce(cancelled._id);
        }
      }
    }

    return cancelledCount;
  }

  /**
   * 5. Lịch sử đơn hàng của người dùng
   */
  static async getUserOrders(userId: string) {
    await this.expireStalePendingOrders({ userId });
    return Order.find({ userId })
      .populate('courseId', 'title slug thumbnail price isFree')
      .populate('items.courseId', 'title slug thumbnail price isFree')
      .sort({ createdAt: -1 });
  }

  /**
   * 6. Lấy chi tiết thông tin chuyển khoản VietQR cho đơn hàng
   */
  static async getVietqrPaymentDetails(orderId: string, userId: string) {
    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      throw Errors.notFound('Không tìm thấy thông tin đơn hàng.');
    }

    await this.expireStalePendingOrders({ orderId, userId });

    const order = await Order.findOne({ _id: orderId, userId })
      .populate('courseId', 'title slug thumbnail price isFree')
      .populate('items.courseId', 'title slug thumbnail price isFree');
    if (!order) {
      throw Errors.notFound('Không tìm thấy thông tin đơn hàng.');
    }

    const gateway = PaymentFactory.getGateway('vietqr') as any;
    const bankDetails = gateway.getBankDetails(order.id, order.amount);

    return {
      order,
      course: order.courseId,
      items: order.items,
      bankDetails,
    };
  }

  /**
   * 7. Học viên xác nhận đã chuyển khoản thành công
   */
  static async confirmVietqrPayment(orderId: string, userId: string) {
    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      throw Errors.notFound('Không tìm thấy đơn hàng để xác nhận.');
    }

    await this.expireStalePendingOrders({ orderId, userId });

    const order = await Order.findOne({ _id: orderId, userId })
      .populate('courseId', 'title slug thumbnail price isFree')
      .populate('items.courseId', 'title slug thumbnail price isFree');
    if (!order) {
      throw Errors.notFound('Không tìm thấy đơn hàng để xác nhận.');
    }

    if (order.status === 'completed') {
      return {
        success: true,
        isEnrolled: true,
        order,
        course: order.courseId,
        items: order.items,
        message: 'Đơn hàng đã được xác nhận thanh toán trước đó!',
      };
    }

    if (order.status !== 'pending') {
      throw Errors.conflict(
        'Đơn hàng đã hết hạn thanh toán hoặc đã bị hủy. Vui lòng tạo đơn hàng mới.'
      );
    }

    const isNonProd = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
    const autoApprove = isNonProd && process.env.VIETQR_AUTO_APPROVE === 'true';

    if (autoApprove) {
      const completedOrder = await this.completeOrder(
        order.id,
        `vqr_confirm_${order.id}_${Date.now()}`
      );
      return {
        success: true,
        isEnrolled: true,
        order: completedOrder,
        course: order.courseId,
        items: order.items,
        message: 'Xác nhận thanh toán VietQR thành công! Khóa học đã được kích hoạt.',
      };
    }

    return {
      success: false,
      isEnrolled: false,
      order,
      course: order.courseId,
      items: order.items,
      message:
        'Hệ thống chưa nhận được tiền vào tài khoản MB Bank. Nếu bạn vừa chuyển khoản, vui lòng chờ 5-10 giây để ngân hàng xử lý hoặc kiểm tra lại nội dung chuyển khoản!',
    };
  }

  /**
   * 8. Kiểm tra trạng thái đơn hàng thời gian thực (Real-time polling)
   */
  static async checkOrderStatus(orderId: string, userId: string) {
    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      throw Errors.notFound('Không tìm thấy đơn hàng.');
    }

    await this.expireStalePendingOrders({ orderId, userId });

    const order = await Order.findOne({ _id: orderId, userId })
      .populate('courseId', 'title slug thumbnail price isFree')
      .populate('items.courseId', 'title slug thumbnail price isFree');
    if (!order) {
      throw Errors.notFound('Không tìm thấy đơn hàng.');
    }
    return {
      orderId: order.id,
      status: order.status,
      isEnrolled: order.status === 'completed',
      course: order.courseId,
      items: order.items,
    };
  }

  // ── ALIAS METHODS ĐẢM BẢO TƯƠNG THÍCH NGƯỢC 100% ────────────────
  static async checkoutFree(userId: string, courseId: string) {
    return this.createPayment(userId, courseId, 'free');
  }

  static async createMomoPayment(userId: string, courseId: string, clientRedirectUrl?: string) {
    return this.createPayment(userId, courseId, 'momo', clientRedirectUrl);
  }

  static async handleMomoIpn(ipnBody: any) {
    return this.handleIpn('momo', ipnBody);
  }

  static async verifyMomoReturn(query: any) {
    return this.verifyReturn('momo', query);
  }

  static async checkout(userId: string, courseId: string) {
    return this.createPayment(userId, courseId, 'free');
  }
}
