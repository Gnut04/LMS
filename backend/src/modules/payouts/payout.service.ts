/**
 * backend/src/modules/payouts/payout.service.ts
 *
 * Dịch vụ tính toán phân bổ doanh thu & Xử lý yêu cầu rút tiền cho Giảng viên.
 */

import { Payout, IBankInfo } from './payout.model';
import { InstructorWallet } from './instructorWallet.model';
import { Course } from '../courses/course.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { User } from '../users/user.model';
import { NotificationService } from '../notifications/notification.service';
import { Errors } from '../../common/errors/AppError';
import {
  PLATFORM_FEE_RATE,
  INSTRUCTOR_SHARE_RATE,
  calculateRevenueSplit,
} from '../../common/constants/revenue';

export class PayoutService {
  /**
   * Tính toán báo cáo doanh thu chi tiết & số dư khả dụng của Giảng viên
   */
  static async getInstructorRevenueAnalytics(instructorId: string) {
    // 1. Lấy tất cả khóa học của giảng viên
    const courses = await Course.find({ instructorId }).lean();
    const courseIds = courses.map((c) => c._id);

    // 2. Lấy tất cả ghi danh có trả phí của giảng viên
    const enrollments = await Enrollment.find({
      courseId: { $in: courseIds },
      status: { $in: ['active', 'completed'] },
    }).lean();

    // 3. Tính tổng doanh số bán (Gross Sales) theo tỷ lệ 95% Giảng viên / 5% Phí hạ tầng
    const totalGrossSales = enrollments.reduce((sum, e) => sum + (e.price || 0), 0);
    const instructorShareRate = INSTRUCTOR_SHARE_RATE;
    const platformFeeRate = PLATFORM_FEE_RATE;

    const { instructorEarned: totalInstructorEarned, platformFee: totalPlatformFee } =
      calculateRevenueSplit(totalGrossSales);

    // 4. Lấy lịch sử rút tiền của giảng viên
    const payouts = await Payout.find({ instructorId }).sort({ createdAt: -1 }).lean();

    const totalPaidOut = payouts
      .filter((p) => p.status === 'completed')
      .reduce((sum, p) => sum + p.amount, 0);

    const totalPendingPayout = payouts
      .filter((p) => p.status === 'pending' || p.status === 'approved')
      .reduce((sum, p) => sum + p.amount, 0);

    const availableBalance = Math.max(0, totalInstructorEarned - totalPaidOut - totalPendingPayout);

    // 5. Phân tích chi tiết theo từng khóa học
    const coursesBreakdown = courses.map((c: any) => {
      const courseEnrollments = enrollments.filter(
        (e) => e.courseId.toString() === c._id.toString()
      );
      const grossRevenue = courseEnrollments.reduce((sum, e) => sum + (e.price || 0), 0);
      const { instructorEarned: instructorEarnings } = calculateRevenueSplit(grossRevenue);
      const studentCount = courseEnrollments.length;

      return {
        courseId: c._id,
        title: c.title,
        slug: c.slug,
        thumbnail: c.thumbnail,
        price: c.price || 0,
        isFree: c.isFree,
        studentCount,
        grossRevenue,
        instructorEarnings,
        rating: c.rating || 0,
        ratingCount: c.ratingCount || 0,
        status: c.status,
      };
    });

    const uniqueStudents = new Set(enrollments.map((e) => e.userId.toString())).size;

    return {
      totalStudents: uniqueStudents,
      totalEnrollments: enrollments.length,
      totalGrossSales,
      instructorShareRate,
      platformFeeRate,
      totalInstructorEarned,
      totalPlatformFee,
      totalPaidOut,
      totalPendingPayout,
      availableBalance,
      coursesBreakdown,
      payoutsHistory: payouts,
    };
  }

  /**
   * Giảng viên tạo yêu cầu rút tiền (Atomic Reservation chống Race Condition / Double-Spend)
   */
  static async requestPayout(
    instructorId: string,
    data: { amount: number; bankInfo: IBankInfo; idempotencyKey?: string }
  ) {
    const { amount, bankInfo, idempotencyKey } = data;
    const normalizedKey = typeof idempotencyKey === 'string' && idempotencyKey.trim() ? idempotencyKey.trim() : undefined;

    if (!amount || !Number.isFinite(amount) || amount < 200000) {
      throw Errors.badRequest('Hạn mức rút tiền tối thiểu là 200,000 VND.');
    }

    if (!bankInfo || !bankInfo.bankName || !bankInfo.accountNumber || !bankInfo.accountHolderName) {
      throw Errors.badRequest('Vui lòng điền đầy đủ thông tin tài khoản ngân hàng thụ hưởng.');
    }

    if (normalizedKey) {
      const existingByKey = await Payout.findOne({ instructorId, idempotencyKey: normalizedKey });
      if (existingByKey) {
        if (existingByKey.amount !== amount) {
          throw Errors.conflict('Idempotency key đã được sử dụng cho yêu cầu rút tiền khác.');
        }
        return existingByKey;
      }
    }

    // Tính tổng thu nhập và số tiền đã chi trả thực tế
    const analytics = await this.getInstructorRevenueAnalytics(instructorId);

    // Đảm bảo InstructorWallet tồn tại (khởi tạo reservedBalance & paidOutBalance từ dữ liệu hiện hữu nếu có)
    await InstructorWallet.findOneAndUpdate(
      { instructorId },
      {
        $setOnInsert: {
          instructorId,
          reservedBalance: analytics.totalPendingPayout,
          paidOutBalance: analytics.totalPaidOut,
        },
      },
      { upsert: true, new: true }
    );

    // Giữ chỗ nguyên tử (Atomic Reservation): chỉ thành công khi paidOutBalance + reservedBalance + amount <= tổng thu nhập
    const maxCombinedBalance = analytics.totalInstructorEarned - amount;
    if (maxCombinedBalance < 0) {
      throw Errors.badRequest(
        `Số dư khả dụng hiện tại (${analytics.availableBalance.toLocaleString('vi-VN')} đ) không đủ để rút ${amount.toLocaleString('vi-VN')} đ.`
      );
    }

    const reservedWallet = await InstructorWallet.findOneAndUpdate(
      {
        instructorId,
        $expr: {
          $lte: [
            { $add: ['$reservedBalance', { $ifNull: ['$paidOutBalance', 0] }] },
            maxCombinedBalance,
          ],
        },
      },
      {
        $inc: { reservedBalance: amount },
      },
      { new: true }
    );

    if (!reservedWallet) {
      throw Errors.badRequest('Số dư khả dụng không đủ hoặc đang có yêu cầu rút tiền khác được xử lý.');
    }

    let payout;
    try {
      payout = await Payout.create({
        instructorId,
        amount,
        platformFeeRate: PLATFORM_FEE_RATE,
        instructorShareRate: INSTRUCTOR_SHARE_RATE,
        netAmount: amount,
        bankInfo: {
          bankName: bankInfo.bankName.trim(),
          accountNumber: bankInfo.accountNumber.trim(),
          accountHolderName: bankInfo.accountHolderName.trim().toUpperCase(),
          branch: bankInfo.branch?.trim() || undefined,
        },
        idempotencyKey: normalizedKey,
        status: 'pending',
      });
    } catch (err: any) {
      // Rollback reservation nếu tạo Payout thất bại
      await InstructorWallet.updateOne(
        { instructorId, reservedBalance: { $gte: amount } },
        { $inc: { reservedBalance: -amount } }
      );
      if (err?.code === 11000 && normalizedKey) {
        const concurrentExisting = await Payout.findOne({ instructorId, idempotencyKey: normalizedKey });
        if (concurrentExisting) return concurrentExisting;
      }
      throw err;
    }

    // Thông báo cho toàn bộ Admin có yêu cầu rút tiền mới
    await NotificationService.notifyAdmins(
      'Yêu cầu rút tiền mới',
      `Giảng viên vừa tạo yêu cầu rút ${amount.toLocaleString('vi-VN')} đ về tài khoản ${bankInfo.bankName}.`,
      'payout_requested',
      `/admin/payouts?payoutId=${payout._id.toString()}`
    );

    return payout;
  }

  /**
   * Giảng viên tự hủy yêu cầu rút tiền đang ở trạng thái pending (Atomic release 1 lần)
   */
  static async cancelPayout(instructorId: string, payoutId: string) {
    if (!payoutId || !/^[0-9a-fA-F]{24}$/.test(payoutId)) {
      throw Errors.badRequest('Mã yêu cầu rút tiền không hợp lệ.');
    }

    const cancelled = await Payout.findOneAndUpdate(
      { _id: payoutId, instructorId, status: 'pending' },
      {
        $set: {
          status: 'cancelled',
          adminNote: 'Giảng viên tự hủy yêu cầu rút tiền',
          processedAt: new Date(),
        },
      },
      { new: true }
    );

    if (!cancelled) {
      const existing = await Payout.findById(payoutId).lean();
      if (!existing) {
        throw Errors.notFound('Yêu cầu rút tiền');
      }
      if (existing.instructorId.toString() !== instructorId) {
        throw Errors.forbidden('Bạn không có quyền hủy yêu cầu rút tiền này.');
      }
      throw Errors.conflict('Chỉ có thể hủy yêu cầu rút tiền đang ở trạng thái chờ xử lý (pending).');
    }

    // Hoàn trả số dư giữ chỗ vào ví khả dụng đúng 1 lần duy nhất
    await InstructorWallet.updateOne(
      { instructorId: cancelled.instructorId, reservedBalance: { $gte: cancelled.amount } },
      { $inc: { reservedBalance: -cancelled.amount } }
    );

    return cancelled;
  }

  /**
   * Admin: Lấy danh sách tất cả các yêu cầu rút tiền trên hệ thống
   */
  static async adminGetAllPayouts(status?: string) {
    const filter: any = {};
    if (status && status !== 'all') {
      filter.status = status;
    }

    const payouts = await Payout.find(filter)
      .populate('instructorId', 'email profile role')
      .populate('processedBy', 'email profile')
      .sort({ createdAt: -1 })
      .lean();

    return payouts;
  }

  /**
   * Admin: Phê duyệt chuyển khoản hoặc Từ chối yêu cầu rút tiền (Atomic state transition)
   */
  static async adminProcessPayout(
    payoutId: string,
    adminId: string,
    data: { status: 'completed' | 'rejected'; adminNote?: string }
  ) {
    const { status, adminNote } = data;

    if (!['completed', 'rejected'].includes(status)) {
      throw Errors.badRequest('Trạng thái xử lý không hợp lệ. Chỉ chấp nhận completed hoặc rejected.');
    }

    const trimmedNote = typeof adminNote === 'string' ? adminNote.trim() : '';
    if (trimmedNote.length < 3) {
      throw Errors.badRequest(
        status === 'completed'
          ? 'Vui lòng nhập mã giao dịch hoặc chứng từ chuyển khoản đối soát (tối thiểu 3 ký tự).'
          : 'Vui lòng nhập lý do từ chối yêu cầu rút tiền (tối thiểu 3 ký tự).'
      );
    }

    let payout: any = null;

    if (status === 'completed') {
      const pendingPayout = await Payout.findOne({
        _id: payoutId,
        status: { $in: ['pending', 'approved'] },
      }).lean();

      if (!pendingPayout) {
        const existing = await Payout.findById(payoutId).lean();
        if (!existing) {
          throw Errors.notFound('Không tìm thấy yêu cầu rút tiền.');
        }
        throw Errors.badRequest('Yêu cầu rút tiền này đã được xử lý trước đó.');
      }

      // [AUD-P1-03] Kiểm tra lại số dư thực tế sau hoàn tiền và cập nhật nguyên tử (reservedBalance -> paidOutBalance)
      const analytics = await this.getInstructorRevenueAnalytics(
        pendingPayout.instructorId.toString()
      );
      await InstructorWallet.findOneAndUpdate(
        { instructorId: pendingPayout.instructorId },
        {
          $setOnInsert: {
            instructorId: pendingPayout.instructorId,
            reservedBalance: analytics.totalPendingPayout,
            paidOutBalance: analytics.totalPaidOut,
          },
        },
        { upsert: true, new: true }
      );

      const maxAllowedPaidOut = analytics.totalInstructorEarned - pendingPayout.amount;
      if (maxAllowedPaidOut < 0) {
        throw Errors.conflict(
          'Số dư thực tế của giảng viên hiện không đủ để phê duyệt chi trả (có thể do đơn hàng vừa được hoàn tiền). Vui lòng từ chối hoặc đối soát lại.'
        );
      }

      const settledWallet = await InstructorWallet.findOneAndUpdate(
        {
          instructorId: pendingPayout.instructorId,
          reservedBalance: { $gte: pendingPayout.amount },
          $expr: {
            $lte: [{ $ifNull: ['$paidOutBalance', 0] }, maxAllowedPaidOut],
          },
        },
        {
          $inc: {
            reservedBalance: -pendingPayout.amount,
            paidOutBalance: pendingPayout.amount,
          },
        },
        { new: true }
      );

      if (!settledWallet) {
        const latestPayout = await Payout.findById(payoutId).lean();
        if (latestPayout && !['pending', 'approved'].includes(latestPayout.status)) {
          throw Errors.badRequest('Yêu cầu rút tiền này đã được xử lý trước đó.');
        }
        throw Errors.conflict(
          'Số dư khả dụng hoặc giữ chỗ của giảng viên không đủ để hoàn tất chi trả (có thể do đơn hàng đã hoàn tiền hoặc có lệnh xử lý song song).'
        );
      }

      payout = await Payout.findOneAndUpdate(
        { _id: payoutId, status: { $in: ['pending', 'approved'] } },
        {
          $set: {
            status: 'completed',
            adminNote: trimmedNote,
            processedBy: adminId as any,
            processedAt: new Date(),
          },
        },
        { new: true }
      );

      if (!payout) {
        // Rollback atomic wallet update nếu payout vừa bị tiến trình khác xử lý đồng thời
        await InstructorWallet.updateOne(
          { instructorId: pendingPayout.instructorId },
          {
            $inc: {
              reservedBalance: pendingPayout.amount,
              paidOutBalance: -pendingPayout.amount,
            },
          }
        );
        throw Errors.badRequest('Yêu cầu rút tiền này đã được xử lý trước đó.');
      }
    } else {
      payout = await Payout.findOneAndUpdate(
        { _id: payoutId, status: { $in: ['pending', 'approved'] } },
        {
          $set: {
            status: 'rejected',
            adminNote: trimmedNote,
            processedBy: adminId as any,
            processedAt: new Date(),
          },
        },
        { new: true }
      );

      if (!payout) {
        const existing = await Payout.findById(payoutId).lean();
        if (!existing) {
          throw Errors.notFound('Không tìm thấy yêu cầu rút tiền.');
        }
        throw Errors.badRequest('Yêu cầu rút tiền này đã được xử lý trước đó.');
      }

      // Giải phóng reservation đúng một lần khi từ chối
      await InstructorWallet.updateOne(
        { instructorId: payout.instructorId, reservedBalance: { $gte: payout.amount } },
        { $inc: { reservedBalance: -payout.amount } }
      );
    }

    // Gửi thông báo kết quả chi trả cho Giảng viên
    const payoutDeepLink = `/instructor/revenue?tab=payouts&payoutId=${payout._id.toString()}`;
    if (status === 'completed') {
      await NotificationService.createNotification({
        userId: payout.instructorId.toString(),
        title: 'Rút tiền thành công!',
        message: `Yêu cầu rút ${payout.amount.toLocaleString('vi-VN')} đ của bạn đã được chuyển khoản thành công.${
          adminNote ? ` (Mã GD: ${adminNote})` : ''
        }`,
        type: 'payout_completed',
        link: payoutDeepLink,
      });
    } else if (status === 'rejected') {
      await NotificationService.createNotification({
        userId: payout.instructorId.toString(),
        title: 'Yêu cầu rút tiền bị từ chối',
        message: `Yêu cầu rút ${payout.amount.toLocaleString('vi-VN')} đ của bạn bị từ chối.${
          adminNote ? ` Lý do: ${adminNote}` : ''
        } Số tiền đã được hoàn trả lại số dư khả dụng.`,
        type: 'payout_rejected',
        link: payoutDeepLink,
      });
    }

    return payout;
  }

  /**
   * Sao kê giao dịch trả phí cho Giảng viên (truy vấn trực tiếp từ Enrollment price > 0 để khớp 100% số dư ví)
   */
  static async getInstructorTransactions(
    instructorId: string,
    query: { page?: number; limit?: number; courseId?: string; focusId?: string }
  ) {
    const courses = await Course.find({ instructorId })
      .select('_id title slug price')
      .sort({ createdAt: -1 })
      .lean();

    const ownedCourseIds = courses.map((c) => c._id.toString());
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));

    let targetCourseIds = ownedCourseIds;
    if (query.courseId && query.courseId !== 'all') {
      if (!ownedCourseIds.includes(query.courseId)) {
        return {
          transactions: [],
          courses,
          summary: {
            totalTransactions: 0,
            totalGross: 0,
            totalPlatformFee: 0,
            totalInstructorEarned: 0,
          },
          pagination: { total: 0, page, limit, totalPages: 0 },
        };
      }
      targetCourseIds = [query.courseId];
    }

    if (targetCourseIds.length === 0) {
      return {
        transactions: [],
        courses: [],
        summary: {
          totalTransactions: 0,
          totalGross: 0,
          totalPlatformFee: 0,
          totalInstructorEarned: 0,
        },
        pagination: { total: 0, page, limit, totalPages: 0 },
      };
    }

    const filter: any = {
      courseId: { $in: targetCourseIds },
      status: { $in: ['active', 'completed'] },
      price: { $gt: 0 },
    };

    const skip = (page - 1) * limit;

    const [enrollments, total, allMatchingPrices] = await Promise.all([
      Enrollment.find(filter)
        .populate('userId', 'email profile.firstName profile.lastName')
        .populate('courseId', 'title slug')
        .sort({ enrolledAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Enrollment.countDocuments(filter),
      Enrollment.find(filter).select('price').lean(),
    ]);

    let finalEnrollments: any[] = enrollments;
    const focusId = query.focusId;
    if (
      page === 1 &&
      focusId &&
      /^[0-9a-fA-F]{24}$/.test(focusId) &&
      !enrollments.some((e: any) => e._id.toString() === focusId)
    ) {
      const focused = await Enrollment.findOne({ _id: focusId, ...filter })
        .populate('userId', 'email profile.firstName profile.lastName')
        .populate('courseId', 'title slug')
        .lean();
      if (focused) {
        finalEnrollments = [focused, ...enrollments];
      }
    }

    const totalGross = allMatchingPrices.reduce((sum, e) => sum + (e.price || 0), 0);
    const { instructorEarned: totalInstructorEarned, platformFee: totalPlatformFee } =
      calculateRevenueSplit(totalGross);

    const transactions = finalEnrollments.map((e: any) => {
      const grossAmount = e.price || 0;
      const { instructorEarned, platformFee } = calculateRevenueSplit(grossAmount);
      const studentFirst = e.userId?.profile?.firstName || '';
      const studentLast = e.userId?.profile?.lastName || '';
      const studentName = `${studentFirst} ${studentLast}`.trim() || e.userId?.email || 'Học viên';

      return {
        _id: e._id.toString(),
        enrolledAt: e.enrolledAt || e.createdAt,
        studentName,
        studentEmail: e.userId?.email || '',
        courseId: e.courseId?._id?.toString() || '',
        courseTitle: e.courseId?.title || 'Khóa học',
        courseSlug: e.courseId?.slug || '',
        grossAmount,
        originalPrice: e.originalPrice ?? grossAmount,
        discountAmount: e.discountAmount ?? 0,
        couponCode: e.couponCode || null,
        platformFee,
        instructorEarned,
        status: e.status,
      };
    });

    return {
      transactions,
      courses,
      summary: {
        totalTransactions: total,
        totalGross,
        totalPlatformFee,
        totalInstructorEarned,
      },
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
