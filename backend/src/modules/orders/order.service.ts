/**
 * backend/src/modules/orders/order.service.ts
 *
 * Quản lý Đơn hàng & Thanh toán (Áp dụng Strategy & Factory Pattern)
 */

import mongoose from 'mongoose';
import { Order } from './order.model';
import { Course } from '../courses/course.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { NotificationService } from '../notifications/notification.service';
import { PaymentFactory } from '../../services/payment/payment.factory';
import { Errors } from '../../common/errors/AppError';
import { calculateRevenueSplit } from '../../common/constants/revenue';
import { logger } from '../../utils/logger';

export class OrderService {
  /**
   * 1. Khởi tạo thanh toán đơn hàng theo Chiến lược (Payment Strategy)
   */
  static async createPayment(
    userId: string,
    courseId: string,
    paymentMethod: string = 'vietqr',
    clientRedirectUrl?: string
  ) {
    if (!courseId || !mongoose.Types.ObjectId.isValid(courseId)) {
      throw Errors.badRequest('Mã khóa học không hợp lệ.');
    }

    const course = await Course.findById(courseId);
    if (!course || course.status !== 'published') {
      throw Errors.notFound('Khóa học không tồn tại hoặc chưa được xuất bản.');
    }

    const isFreeCourse = Boolean(course.isFree || course.price === 0);
    const normalizedRequestedMethod = String(paymentMethod || 'vietqr').toLowerCase().trim();

    // [AUD-P0-01] Chặn tuyệt đối dùng phương thức 'free' cho khóa học có phí
    if (!isFreeCourse && normalizedRequestedMethod === 'free') {
      throw Errors.badRequest('Khóa học có phí không thể sử dụng phương thức thanh toán miễn phí.');
    }

    // Nếu khóa học miễn phí (0 đ) -> Tự động chuyển sang chiến lược 'free'
    const selectedMethod = isFreeCourse ? 'free' : normalizedRequestedMethod;

    // Kiểm tra học viên đã sở hữu khóa học chưa (bao gồm cả đã hoàn thành 100%)
    const existingEnrollment = await Enrollment.findOne({
      userId,
      courseId,
      status: { $in: ['active', 'completed'] },
    });
    if (existingEnrollment) {
      return {
        alreadyEnrolled: true,
        isEnrolled: true,
        message: 'Bạn đã tham gia khóa học này trước đó.',
        course,
      };
    }

    // Hết hạn các đơn pending quá 60 phút của user trước khi tạo/tái sử dụng đơn mới
    await this.expireStalePendingOrders({ userId });

    // Lấy Gateway tương ứng từ Factory
    const gateway = PaymentFactory.getGateway(selectedMethod);
    const expectedAmount = isFreeCourse ? 0 : course.price;

    let order = null;
    if (!isFreeCourse && (gateway.name === 'vietqr' || gateway.name === 'vnpay')) {
      // Tái sử dụng đơn pending còn hạn trùng (userId, courseId, paymentMethod, amount) để chống double-click
      order = await Order.findOne({
        userId,
        courseId,
        status: 'pending',
        paymentMethod: gateway.name,
        amount: expectedAmount,
      }).sort({ createdAt: -1 });
    } else if (!isFreeCourse && gateway.name === 'momo') {
      // MoMo API v2 có thể từ chối trùng orderId -> hủy đơn pending MoMo cũ trước khi tạo đơn mới
      await Order.updateMany(
        { userId, courseId, status: 'pending', paymentMethod: 'momo' },
        { $set: { status: 'cancelled' } }
      );
    }

    if (!order) {
      order = await Order.create({
        userId,
        courseId,
        amount: expectedAmount,
        status: 'pending',
        paymentMethod: gateway.name,
      });
    }

    const cleanTitle = course.title.replace(/[^\w\s\u00C0-\u1EF9]/gi, '').slice(0, 50);
    const orderInfo = `LMS - Thanh toan: ${cleanTitle}`;

    // Gọi Strategy tạo thanh toán
    const gatewayResult = await gateway.createPayment({
      orderId: order.id,
      amount: order.amount,
      orderInfo,
      redirectUrl: clientRedirectUrl,
    });

    // Nếu cổng là loại hoàn tất trực tiếp (Free Gateway)
    if (gatewayResult.isDirectComplete) {
      const completedOrder = await this.completeOrder(order.id, `free_${order.id}_${Date.now()}`);
      return {
        success: true,
        isEnrolled: true,
        order: completedOrder,
        course,
        message: gatewayResult.message,
        paymentMethod: gateway.name,
      };
    }

    return {
      success: gatewayResult.success,
      orderId: order.id,
      amount: order.amount,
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
      // Indexed O(1) lookup via orderCode first
      order = await Order.findOne({ orderCode: normalizedCode }).sort({ createdAt: -1 });

      // Bounded fallback only for legacy orders without orderCode
      if (!order) {
        const legacyPending = await Order.find({
          status: 'pending',
          orderCode: { $exists: false },
        })
          .select('_id userId courseId amount status paymentMethod transactionId')
          .sort({ createdAt: -1 })
          .limit(50);
        order =
          legacyPending.find((o) => o.id.toUpperCase().endsWith(normalizedCode)) || null;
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

      // Kiểm tra currency nếu gateway có trả về
      const rawCurrency = ipnResult.raw?.currency || ipnResult.raw?.currCode || ipnResult.raw?.vnp_CurrCode;
      if (rawCurrency && String(rawCurrency).toUpperCase() !== 'VND') {
        logger.error(
          `[Payment IPN] Sai loại tiền tệ cho đơn hàng #${order.id} (Txn: ${ipnResult.transactionId}): ${rawCurrency}`
        );
        return { success: false, message: 'Invalid currency' };
      }

      // Đối soát chính xác số tiền thanh toán (không chấp nhận thiếu hoặc thừa)
      const paidAmount = Number(ipnResult.amount);
      if (!Number.isFinite(paidAmount) || paidAmount <= 0 || paidAmount !== order.amount) {
        logger.error(
          `[Payment IPN] Số tiền không khớp cho đơn hàng #${order.id} (Txn: ${ipnResult.transactionId}): nhận ${paidAmount}, cần ${order.amount}`
        );
        return {
          success: false,
          message: paidAmount < order.amount ? 'Insufficient payment amount' : 'Payment amount mismatch',
        };
      }

      // Chặn tái sử dụng transactionId đã dùng cho đơn hàng khác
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

    const order = await Order.findById(returnResult.orderId).populate('courseId', '_id title slug');
    if (!order) {
      throw Errors.notFound('Không tìm thấy thông tin đơn hàng.');
    }

    const buildSafePayload = (doc: any) => {
      const courseDoc = doc?.courseId && typeof doc.courseId === 'object' ? doc.courseId : null;
      return {
        order: doc
          ? {
              _id: doc._id,
              status: doc.status,
              amount: doc.amount,
              paymentMethod: doc.paymentMethod,
            }
          : null,
        course: courseDoc
          ? {
              _id: courseDoc._id,
              title: courseDoc.title,
              slug: courseDoc.slug,
            }
          : null,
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

    // Chỉ gateway có chữ ký cryptographic trên Return URL (như VNPay) mới được phép cập nhật trạng thái đơn hàng pending
    const supportsVerifiedReturn = gatewayName === 'vnpay';

    if (supportsVerifiedReturn && returnResult.isSuccess && order.status === 'pending') {
      const rawCurrency = query?.vnp_CurrCode || query?.currency;
      const currencyValid = !rawCurrency || String(rawCurrency).toUpperCase() === 'VND';
      const paidAmount = Number(returnResult.amount);
      const amountMatches = Number.isFinite(paidAmount) && paidAmount > 0 && paidAmount === order.amount;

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
        await this.completeOrder(order.id, returnResult.transactionId || `return_${order.id}_${Date.now()}`);
      }
    } else if (supportsVerifiedReturn && !returnResult.isSuccess && order.status === 'pending') {
      order.status = 'failed';
      await order.save();
    }

    const reloadedOrder = await Order.findById(returnResult.orderId).populate('courseId', '_id title slug');
    const isOrderCompleted = reloadedOrder?.status === 'completed';
    const safe = buildSafePayload(reloadedOrder);

    return {
      success: supportsVerifiedReturn ? (returnResult.isSuccess && isOrderCompleted) : isOrderCompleted,
      ...safe,
      message: supportsVerifiedReturn
        ? (isOrderCompleted ? returnResult.message : 'Giao dịch chưa được xác nhận hoàn tất.')
        : (isOrderCompleted ? returnResult.message : 'Đơn hàng đang chờ xác nhận thanh toán từ hệ thống.'),
    };
  }

  /**
   * 4. Hoàn tất đơn hàng, kích hoạt/tái kích hoạt Enrollment và ghi nhận doanh thu (Atomic Idempotency)
   */
  static async completeOrder(orderId: string, transactionId: string) {
    // Atomic state transition: chỉ cho phép chuyển từ pending/failed -> completed (chặn replay lên completed/cancelled/refunded)
    const order = await Order.findOneAndUpdate(
      { _id: orderId, status: { $in: ['pending', 'failed'] } },
      { $set: { status: 'completed', transactionId } },
      { new: true }
    );

    if (!order) {
      const existingOrder = await Order.findById(orderId);
      if (!existingOrder) throw Errors.notFound('Đơn hàng');
      return existingOrder; // Đã completed, cancelled hoặc refunded -> trả về idempotent, không kích hoạt lại
    }

    // Sinh mới hoặc tái kích hoạt Enrollment nếu trước đó đã bị cancelled/expired (ví dụ mua lại sau hoàn tiền)
    const existingEnrollment = await Enrollment.findOne({
      userId: order.userId,
      courseId: order.courseId,
    });

    let activatedEnrollment = false;

    if (!existingEnrollment) {
      try {
        await Enrollment.create({
          userId: order.userId,
          courseId: order.courseId,
          price: order.amount,
          status: 'active',
          paymentId: transactionId,
        });
        activatedEnrollment = true;
      } catch (err: any) {
        if (err?.code === 11000) {
          return order;
        }
        throw err;
      }
    } else if (existingEnrollment.status === 'cancelled' || existingEnrollment.status === 'expired') {
      const reactivated = await Enrollment.findOneAndUpdate(
        {
          _id: existingEnrollment._id,
          status: { $in: ['cancelled', 'expired'] },
        },
        {
          $set: {
            status: 'active',
            price: order.amount,
            paymentId: transactionId,
            enrolledAt: new Date(),
            completedAt: null,
            expiresAt: null,
          },
        },
        { new: true }
      );
      if (reactivated) {
        activatedEnrollment = true;
      }
    }

    if (activatedEnrollment) {
      // Tăng số lượng học viên
      const course = await Course.findByIdAndUpdate(
        order.courseId,
        { $inc: { enrollmentCount: 1 } },
        { new: true }
      );

      if (course) {
        // Thông báo cho Học viên
        await NotificationService.createNotification({
          userId: order.userId.toString(),
          title: 'Đăng ký khóa học thành công!',
          message: `Bạn đã ghi danh thành công khóa học "${course.title}". Hãy bắt đầu học ngay nhé!`,
          type: 'new_enrollment',
          link: `/courses/${course.slug}/learn`,
        });

        // Thông báo cho Giảng viên
        const instructorEarned =
          course.isFree || order.amount === 0
            ? 0
            : calculateRevenueSplit(order.amount).instructorEarned;
        await NotificationService.createNotification({
          userId: course.instructorId.toString(),
          title: 'Học viên mới tham gia khóa học!',
          message: course.isFree || order.amount === 0
            ? `Có học viên vừa tham gia khóa học miễn phí "${course.title}".`
            : `Có học viên vừa mua khóa học "${course.title}". Doanh thu thực nhận: +${instructorEarned.toLocaleString('vi-VN')} đ.`,
          type: 'new_enrollment',
          link: '/instructor/revenue',
        });
      }
    }

    return order;
  }

  /**
   * Lazy expiration: Tự động hủy các đơn hàng pending quá hạn (mặc định 60 phút)
   * Không dùng setInterval ngầm để tránh open handles và rò rỉ tài nguyên.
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

    const result = await Order.updateMany(query, {
      $set: { status: 'cancelled' },
    });
    return result.modifiedCount || 0;
  }

  /**
   * 5. Lịch sử đơn hàng của người dùng
   */
  static async getUserOrders(userId: string) {
    await this.expireStalePendingOrders({ userId });
    return Order.find({ userId })
      .populate('courseId', 'title slug thumbnail price isFree')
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

    const order = await Order.findOne({ _id: orderId, userId }).populate('courseId');
    if (!order) {
      throw Errors.notFound('Không tìm thấy thông tin đơn hàng.');
    }

    const gateway = PaymentFactory.getGateway('vietqr') as any;
    const bankDetails = gateway.getBankDetails(order.id, order.amount);

    return {
      order,
      course: order.courseId,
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

    const order = await Order.findOne({ _id: orderId, userId }).populate('courseId');
    if (!order) {
      throw Errors.notFound('Không tìm thấy đơn hàng để xác nhận.');
    }

    if (order.status === 'completed') {
      return {
        success: true,
        isEnrolled: true,
        order,
        course: order.courseId,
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
      const completedOrder = await this.completeOrder(order.id, `vqr_confirm_${order.id}_${Date.now()}`);
      return {
        success: true,
        isEnrolled: true,
        order: completedOrder,
        course: order.courseId,
        message: 'Xác nhận thanh toán VietQR thành công! Khóa học đã được kích hoạt.',
      };
    } else {
      return {
        success: false,
        isEnrolled: false,
        order,
        course: order.courseId,
        message:
          'Hệ thống chưa nhận được tiền vào tài khoản MB Bank. Nếu bạn vừa chuyển khoản, vui lòng chờ 5-10 giây để ngân hàng xử lý hoặc kiểm tra lại nội dung chuyển khoản!',
      };
    }
  }

  /**
   * 8. Kiểm tra trạng thái đơn hàng thời gian thực (Real-time polling)
   */
  static async checkOrderStatus(orderId: string, userId: string) {
    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      throw Errors.notFound('Không tìm thấy đơn hàng.');
    }

    await this.expireStalePendingOrders({ orderId, userId });

    const order = await Order.findOne({ _id: orderId, userId }).populate('courseId');
    if (!order) {
      throw Errors.notFound('Không tìm thấy đơn hàng.');
    }
    return {
      orderId: order.id,
      status: order.status,
      isEnrolled: order.status === 'completed',
      course: order.courseId,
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
