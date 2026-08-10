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
    const course = await Course.findById(courseId);
    if (!course || course.status !== 'published') {
      throw Errors.notFound('Khóa học không tồn tại hoặc chưa được xuất bản.');
    }

    // Nếu khóa học miễn phí (0 đ) -> Tự động chuyển sang chiến lược 'free'
    let selectedMethod = paymentMethod;
    if (course.isFree || course.price === 0) {
      selectedMethod = 'free';
    }

    // Kiểm tra học viên đã sở hữu khóa học chưa
    const existingEnrollment = await Enrollment.findOne({ userId, courseId, status: 'active' });
    if (existingEnrollment) {
      return {
        alreadyEnrolled: true,
        isEnrolled: true,
        message: 'Bạn đã tham gia khóa học này trước đó.',
        course,
      };
    }

    // Lấy Gateway tương ứng từ Factory
    const gateway = PaymentFactory.getGateway(selectedMethod);

    // Tạo đơn hàng ở trạng thái pending
    const order = await Order.create({
      userId,
      courseId,
      amount: selectedMethod === 'free' ? 0 : course.price,
      status: 'pending',
      paymentMethod: gateway.name,
    });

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
      const completedOrder = await this.completeOrder(order.id, `free_${Date.now()}`);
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
      const allPendingOrders = await Order.find({ status: 'pending' }).sort({ createdAt: -1 });
      order = allPendingOrders.find((o) => o.id.toLowerCase().endsWith(ipnResult.orderId.toLowerCase())) || null;
    }

    if (!order) {
      logger.error(`[Payment IPN] Không tìm thấy đơn hàng #${ipnResult.orderId}`);
      return { success: false, message: 'Order not found' };
    }

    if (ipnResult.isSuccess) {
      await this.completeOrder(order.id, ipnResult.transactionId);
      logger.info(`[Payment IPN] Đơn hàng #${order.id} hoàn tất thành công qua [ ${gatewayName} ]`);
    } else {
      order.status = 'failed';
      await order.save();
      logger.warn(`[Payment IPN] Đơn hàng #${order.id} thanh toán thất bại`);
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

    const order = await Order.findById(returnResult.orderId).populate('courseId');
    if (!order) {
      throw Errors.notFound('Không tìm thấy thông tin đơn hàng.');
    }

    if (returnResult.isSuccess && order.status !== 'completed') {
      await this.completeOrder(order.id, returnResult.transactionId || `return_${Date.now()}`);
    } else if (!returnResult.isSuccess && order.status === 'pending') {
      order.status = 'failed';
      await order.save();
    }

    const reloadedOrder = await Order.findById(returnResult.orderId).populate('courseId');

    return {
      success: returnResult.isSuccess,
      order: reloadedOrder,
      course: reloadedOrder?.courseId,
      message: returnResult.message,
    };
  }

  /**
   * 4. Hoàn tất đơn hàng, kích hoạt Enrollment và ghi nhận doanh thu
   */
  static async completeOrder(orderId: string, transactionId: string) {
    const order = await Order.findById(orderId);
    if (!order) throw new Error('Order not found');
    if (order.status === 'completed') return order; // Idempotent check

    // Cập nhật Order
    order.status = 'completed';
    order.transactionId = transactionId;
    await order.save();

    // Sinh Enrollment nếu chưa có
    const existingEnrollment = await Enrollment.findOne({
      userId: order.userId,
      courseId: order.courseId,
    });

    if (!existingEnrollment) {
      await Enrollment.create({
        userId: order.userId,
        courseId: order.courseId,
        price: order.amount,
        status: 'active',
        paymentId: transactionId,
      });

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
        const instructorEarned = course.isFree || order.amount === 0 ? 0 : Math.floor(order.amount * 0.8);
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
   * 5. Lịch sử đơn hàng của người dùng
   */
  static async getUserOrders(userId: string) {
    return Order.find({ userId })
      .populate('courseId', 'title slug thumbnail price isFree')
      .sort({ createdAt: -1 });
  }

  /**
   * 6. Lấy chi tiết thông tin chuyển khoản VietQR cho đơn hàng
   */
  static async getVietqrPaymentDetails(orderId: string, userId: string) {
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

    const autoApprove = process.env.VIETQR_AUTO_APPROVE !== 'false';

    if (autoApprove) {
      const completedOrder = await this.completeOrder(order.id, `vqr_confirm_${Date.now()}`);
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
