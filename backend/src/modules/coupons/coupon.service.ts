/**
 * backend/src/modules/coupons/coupon.service.ts
 *
 * Quản lý mã giảm giá do Giảng viên tạo, xác thực, phân bổ giảm giá chính xác tới từng VND
 * và giữ chỗ / giải phóng nguyên tử (Atomic Reservation) chống Race Condition.
 */

import { Types } from 'mongoose';
import { Coupon, CouponDiscountType, ICoupon } from './coupon.model';
import { Course } from '../courses/course.model';
import { Errors } from '../../common/errors/AppError';

const COUPON_CODE_RE = /^[A-Z0-9_-]{3,30}$/;

export interface CouponTargetCourse {
  _id: Types.ObjectId | string;
  instructorId: Types.ObjectId | string;
  title: string;
  price: number;
  isFree?: boolean;
  status?: string;
}

export interface CouponValidationItemResult {
  courseId: string;
  originalPrice: number;
  discountAmount: number;
  finalAmount: number;
}

export interface CouponValidationResult {
  coupon: ICoupon;
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  eligibleSubtotal: number;
  totalDiscount: number;
  itemAllocations: Record<string, CouponValidationItemResult>;
}

export class CouponService {
  /**
   * Kiểm tra danh sách courseIds thuộc quyền sở hữu của instructor và đều là khóa trả phí
   */
  private static async verifyOwnedPaidCourses(instructorId: string, rawCourseIds: unknown) {
    if (!Array.isArray(rawCourseIds) || rawCourseIds.length === 0) {
      throw Errors.badRequest('Vui lòng chọn ít nhất 1 khóa học trả phí để áp dụng mã giảm giá.');
    }

    const uniqueIds = Array.from(new Set(rawCourseIds.map((id) => String(id || '').trim())));
    if (uniqueIds.some((id) => !Types.ObjectId.isValid(id))) {
      throw Errors.badRequest('Danh sách mã khóa học không hợp lệ.');
    }

    const courses = await Course.find({ _id: { $in: uniqueIds } })
      .select('_id instructorId title price isFree')
      .lean();

    if (courses.length !== uniqueIds.length) {
      throw Errors.notFound('Một hoặc nhiều khóa học không tồn tại.');
    }

    for (const c of courses) {
      if (c.instructorId.toString() !== instructorId) {
        throw Errors.forbidden('Bạn chỉ được phép tạo mã giảm giá cho khóa học của chính mình.');
      }
      if (c.isFree || !Number.isFinite(c.price) || c.price <= 0) {
        throw Errors.badRequest(
          `Khóa học "${c.title}" là khóa miễn phí, không thể áp dụng mã giảm giá.`
        );
      }
    }

    return courses;
  }

  /**
   * Validate các quy tắc giá trị giảm, hạn dùng & trần maxUses <= 50 cho mã có khả năng giảm về 0đ
   */
  private static validateCouponRules(params: {
    discountType: CouponDiscountType;
    discountValue: number;
    maxDiscountAmount?: number | null;
    minOrderAmount: number;
    maxUses: number;
    startsAt: Date;
    expiresAt: Date;
    courses: Array<{ price: number }>;
  }) {
    const {
      discountType,
      discountValue,
      maxDiscountAmount,
      minOrderAmount,
      maxUses,
      startsAt,
      expiresAt,
      courses,
    } = params;

    if (discountType !== 'percentage' && discountType !== 'fixed') {
      throw Errors.badRequest('Loại giảm giá phải là "percentage" hoặc "fixed".');
    }

    if (!Number.isFinite(discountValue)) {
      throw Errors.badRequest('Giá trị giảm giá không hợp lệ.');
    }

    if (discountType === 'percentage') {
      if (discountValue < 1 || discountValue > 100) {
        throw Errors.badRequest('Mức giảm phần trăm phải nằm trong khoảng từ 1% đến 100%.');
      }
    } else if (discountValue < 1000) {
      throw Errors.badRequest('Mức giảm cố định phải tối thiểu 1.000 VND.');
    }

    if (maxDiscountAmount !== undefined && maxDiscountAmount !== null) {
      if (!Number.isFinite(maxDiscountAmount) || maxDiscountAmount < 1000) {
        throw Errors.badRequest('Trần giảm tối đa (maxDiscountAmount) phải tối thiểu 1.000 VND.');
      }
    }

    if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0) {
      throw Errors.badRequest('Giá trị đơn hàng tối thiểu không hợp lệ.');
    }

    if (!Number.isInteger(maxUses) || maxUses < 1) {
      throw Errors.badRequest('Số lượt sử dụng tối đa phải là số nguyên >= 1.');
    }

    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(expiresAt.getTime())) {
      throw Errors.badRequest('Thời gian bắt đầu hoặc hết hạn không hợp lệ.');
    }

    if (expiresAt.getTime() <= startsAt.getTime()) {
      throw Errors.badRequest('Thời gian hết hạn phải lớn hơn thời gian bắt đầu.');
    }

    // Chống lạm dụng mã miễn phí 0đ: tối đa 50 lượt dùng
    const minCoursePrice = Math.min(...courses.map((c) => Number(c.price || 0)));
    const canReduceToZero =
      (discountType === 'percentage' && discountValue === 100 && !maxDiscountAmount) ||
      (discountType === 'fixed' && discountValue >= minCoursePrice);

    if (canReduceToZero && maxUses > 50) {
      throw Errors.badRequest(
        'Mã giảm giá có thể đưa khóa học về 0đ chỉ được phép tối đa 50 lượt sử dụng.'
      );
    }
  }

  /**
   * 1. Giảng viên tạo mã giảm giá mới
   */
  static async createCoupon(instructorId: string, payload: any) {
    const normalizedCode = String(payload?.code || '').trim().toUpperCase();
    if (!COUPON_CODE_RE.test(normalizedCode)) {
      throw Errors.badRequest(
        'Mã giảm giá phải dài 3–30 ký tự và chỉ gồm chữ in hoa, số, dấu gạch dưới (_) hoặc gạch ngang (-).'
      );
    }

    const existing = await Coupon.findOne({ code: normalizedCode }).select('_id').lean();
    if (existing) {
      throw Errors.conflict(`Mã giảm giá "${normalizedCode}" đã tồn tại trên hệ thống.`);
    }

    const courses = await this.verifyOwnedPaidCourses(instructorId, payload?.courseIds);

    const discountType = payload?.discountType as CouponDiscountType;
    const discountValue = Number(payload?.discountValue);
    const maxDiscountAmount =
      payload?.maxDiscountAmount !== undefined &&
      payload?.maxDiscountAmount !== null &&
      payload?.maxDiscountAmount !== ''
        ? Number(payload.maxDiscountAmount)
        : null;
    const minOrderAmount =
      payload?.minOrderAmount !== undefined && payload?.minOrderAmount !== ''
        ? Number(payload.minOrderAmount)
        : 0;
    const maxUses = Math.floor(Number(payload?.maxUses));
    const startsAt = payload?.startsAt ? new Date(payload.startsAt) : new Date();
    const expiresAt = new Date(payload?.expiresAt);

    this.validateCouponRules({
      discountType,
      discountValue,
      maxDiscountAmount,
      minOrderAmount,
      maxUses,
      startsAt,
      expiresAt,
      courses,
    });

    const coupon = await Coupon.create({
      code: normalizedCode,
      instructorId: new Types.ObjectId(instructorId),
      courseIds: courses.map((c) => c._id),
      discountType,
      discountValue,
      maxDiscountAmount: discountType === 'percentage' ? maxDiscountAmount : null,
      minOrderAmount,
      maxUses,
      startsAt,
      expiresAt,
      isActive: payload?.isActive !== undefined ? Boolean(payload.isActive) : true,
    });

    return coupon.populate('courseIds', 'title slug price');
  }

  /**
   * 2. Lấy danh sách mã giảm giá của giảng viên
   */
  static async getInstructorCoupons(
    instructorId: string,
    query: { status?: string; page?: number; limit?: number }
  ) {
    const page = Math.max(1, Math.floor(Number(query?.page)) || 1);
    const limit = Math.min(50, Math.max(1, Math.floor(Number(query?.limit)) || 20));
    const now = new Date();

    const filter: Record<string, any> = { instructorId: new Types.ObjectId(instructorId) };

    if (query?.status === 'active') {
      filter.isActive = true;
      filter.expiresAt = { $gte: now };
      filter.$expr = { $lt: ['$usedCount', '$maxUses'] };
    } else if (query?.status === 'expired') {
      filter.expiresAt = { $lt: now };
    } else if (query?.status === 'inactive') {
      filter.isActive = false;
    }

    const skip = (page - 1) * limit;
    const [coupons, total] = await Promise.all([
      Coupon.find(filter)
        .populate('courseIds', 'title slug price')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Coupon.countDocuments(filter),
    ]);

    return {
      coupons,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * 3. Cập nhật mã giảm giá
   */
  static async updateCoupon(instructorId: string, couponId: string, payload: any) {
    if (!couponId || !Types.ObjectId.isValid(couponId)) {
      throw Errors.badRequest('Mã định danh coupon không hợp lệ.');
    }

    const coupon = await Coupon.findById(couponId);
    if (!coupon) {
      throw Errors.notFound('Mã giảm giá');
    }

    if (coupon.instructorId.toString() !== instructorId) {
      throw Errors.forbidden('Bạn không có quyền chỉnh sửa mã giảm giá này.');
    }

    // Không cho sửa code và discountType khi đã có lượt sử dụng
    if (coupon.usedCount > 0) {
      if (
        payload?.code !== undefined &&
        String(payload.code).trim().toUpperCase() !== coupon.code
      ) {
        throw Errors.badRequest('Không thể thay đổi mã code sau khi đã có học viên sử dụng.');
      }
      if (payload?.discountType !== undefined && payload.discountType !== coupon.discountType) {
        throw Errors.badRequest('Không thể thay đổi loại giảm giá sau khi đã có học viên sử dụng.');
      }
    }

    let nextCode = coupon.code;
    if (payload?.code !== undefined && coupon.usedCount === 0) {
      nextCode = String(payload.code).trim().toUpperCase();
      if (!COUPON_CODE_RE.test(nextCode)) {
        throw Errors.badRequest(
          'Mã giảm giá phải dài 3–30 ký tự và chỉ gồm chữ in hoa, số, dấu gạch dưới (_) hoặc gạch ngang (-).'
        );
      }
      if (nextCode !== coupon.code) {
        const dup = await Coupon.findOne({ code: nextCode, _id: { $ne: coupon._id } })
          .select('_id')
          .lean();
        if (dup) {
          throw Errors.conflict(`Mã giảm giá "${nextCode}" đã tồn tại trên hệ thống.`);
        }
      }
    }

    const courses =
      payload?.courseIds !== undefined
        ? await this.verifyOwnedPaidCourses(instructorId, payload.courseIds)
        : await this.verifyOwnedPaidCourses(
            instructorId,
            coupon.courseIds.map((id) => id.toString())
          );

    const nextDiscountType = (payload?.discountType ?? coupon.discountType) as CouponDiscountType;
    const nextDiscountValue =
      payload?.discountValue !== undefined ? Number(payload.discountValue) : coupon.discountValue;
    const nextMaxDiscountAmount =
      payload?.maxDiscountAmount !== undefined
        ? payload.maxDiscountAmount === null || payload.maxDiscountAmount === ''
          ? null
          : Number(payload.maxDiscountAmount)
        : coupon.maxDiscountAmount ?? null;
    const nextMinOrderAmount =
      payload?.minOrderAmount !== undefined
        ? Number(payload.minOrderAmount)
        : coupon.minOrderAmount;
    const nextMaxUses =
      payload?.maxUses !== undefined ? Math.floor(Number(payload.maxUses)) : coupon.maxUses;
    const nextStartsAt = payload?.startsAt ? new Date(payload.startsAt) : coupon.startsAt;
    const nextExpiresAt = payload?.expiresAt ? new Date(payload.expiresAt) : coupon.expiresAt;

    if (nextMaxUses < coupon.usedCount) {
      throw Errors.badRequest(
        `Số lượt sử dụng tối đa (${nextMaxUses}) không được nhỏ hơn số lượt đã dùng (${coupon.usedCount}).`
      );
    }

    this.validateCouponRules({
      discountType: nextDiscountType,
      discountValue: nextDiscountValue,
      maxDiscountAmount: nextMaxDiscountAmount,
      minOrderAmount: nextMinOrderAmount,
      maxUses: nextMaxUses,
      startsAt: nextStartsAt,
      expiresAt: nextExpiresAt,
      courses,
    });

    coupon.code = nextCode;
    coupon.courseIds = courses.map((c) => c._id);
    coupon.discountType = nextDiscountType;
    coupon.discountValue = nextDiscountValue;
    coupon.maxDiscountAmount = nextDiscountType === 'percentage' ? nextMaxDiscountAmount : null;
    coupon.minOrderAmount = nextMinOrderAmount;
    coupon.maxUses = nextMaxUses;
    coupon.startsAt = nextStartsAt;
    coupon.expiresAt = nextExpiresAt;
    if (payload?.isActive !== undefined) {
      coupon.isActive = Boolean(payload.isActive);
    }

    await coupon.save();
    return coupon.populate('courseIds', 'title slug price');
  }

  /**
   * 4. Xóa hoặc vô hiệu hóa mã giảm giá (nếu usedCount > 0 thì soft-disable)
   */
  static async deleteCoupon(instructorId: string, couponId: string) {
    if (!couponId || !Types.ObjectId.isValid(couponId)) {
      throw Errors.badRequest('Mã định danh coupon không hợp lệ.');
    }

    const coupon = await Coupon.findById(couponId);
    if (!coupon) {
      throw Errors.notFound('Mã giảm giá');
    }

    if (coupon.instructorId.toString() !== instructorId) {
      throw Errors.forbidden('Bạn không có quyền xóa mã giảm giá này.');
    }

    if (coupon.usedCount > 0) {
      coupon.isActive = false;
      await coupon.save();
      return {
        softDisabled: true,
        message: 'Mã giảm giá đã có lượt sử dụng nên đã được vô hiệu hóa để bảo toàn lịch sử đối soát.',
        coupon,
      };
    }

    await Coupon.findByIdAndDelete(coupon._id);
    return {
      softDisabled: false,
      message: 'Đã xóa mã giảm giá thành công.',
    };
  }

  /**
   * 5. Kiểm tra & phân bổ giảm giá chính xác tới từng đồng VND cho danh sách khóa học
   */
  static async validateCouponForCourses(
    userId: string,
    rawCode: string,
    courses: CouponTargetCourse[]
  ): Promise<CouponValidationResult> {
    const normalizedCode = String(rawCode || '').trim().toUpperCase();
    if (!normalizedCode) {
      throw Errors.badRequest('Vui lòng nhập mã giảm giá.');
    }

    const coupon = await Coupon.findOne({ code: normalizedCode });
    if (!coupon) {
      throw Errors.notFound('Mã giảm giá không tồn tại');
    }

    const now = new Date();
    if (!coupon.isActive) {
      throw Errors.badRequest('Mã giảm giá này đã bị vô hiệu hóa.');
    }
    if (now < coupon.startsAt) {
      throw Errors.badRequest('Mã giảm giá chưa đến thời gian áp dụng.');
    }
    if (now > coupon.expiresAt) {
      throw Errors.badRequest('Mã giảm giá đã hết hạn sử dụng.');
    }
    if (coupon.usedCount >= coupon.maxUses) {
      throw Errors.badRequest('Mã giảm giá đã hết lượt sử dụng.');
    }
    if (coupon.usedBy.some((uid) => uid.toString() === userId.toString())) {
      throw Errors.badRequest('Bạn đã sử dụng mã giảm giá này trước đó.');
    }

    // Chặn giảng viên tự áp mã của chính mình
    if (coupon.instructorId.toString() === userId.toString()) {
      throw Errors.forbidden('Giảng viên không thể tự sử dụng mã giảm giá của chính mình.');
    }

    const allowedCourseIdSet = new Set(coupon.courseIds.map((id) => id.toString()));
    const eligibleCourses = courses.filter(
      (c) =>
        allowedCourseIdSet.has(c._id.toString()) &&
        c.instructorId.toString() === coupon.instructorId.toString() &&
        !c.isFree &&
        Number(c.price) > 0
    );

    if (eligibleCourses.length === 0) {
      throw Errors.badRequest('Mã giảm giá không áp dụng cho khóa học này.');
    }

    const eligibleSubtotal = eligibleCourses.reduce((sum, c) => sum + Math.round(Number(c.price)), 0);
    if (eligibleSubtotal < (coupon.minOrderAmount || 0)) {
      throw Errors.badRequest(
        `Đơn hàng cần tối thiểu ${Number(coupon.minOrderAmount).toLocaleString('vi-VN')} đ để áp dụng mã "${coupon.code}".`
      );
    }

    let rawDiscount = 0;
    if (coupon.discountType === 'percentage') {
      rawDiscount = Math.round((eligibleSubtotal * coupon.discountValue) / 100);
      if (coupon.maxDiscountAmount && coupon.maxDiscountAmount > 0) {
        rawDiscount = Math.min(rawDiscount, Math.round(coupon.maxDiscountAmount));
      }
    } else {
      rawDiscount = Math.round(coupon.discountValue);
    }

    const totalDiscount = Math.min(eligibleSubtotal, Math.max(0, rawDiscount));

    // Phân bổ chính xác tới từng đồng VND theo tỷ lệ giá, phần dư cộng vào khóa cuối cùng
    const itemAllocations: Record<string, CouponValidationItemResult> = {};
    let allocatedSoFar = 0;

    for (let i = 0; i < eligibleCourses.length; i++) {
      const c = eligibleCourses[i];
      const cid = c._id.toString();
      const origPrice = Math.round(Number(c.price));

      let itemDiscount: number;
      if (i === eligibleCourses.length - 1) {
        itemDiscount = Math.min(origPrice, Math.max(0, totalDiscount - allocatedSoFar));
      } else {
        itemDiscount = Math.min(
          origPrice,
          Math.floor((totalDiscount * origPrice) / eligibleSubtotal)
        );
      }

      allocatedSoFar += itemDiscount;
      itemAllocations[cid] = {
        courseId: cid,
        originalPrice: origPrice,
        discountAmount: itemDiscount,
        finalAmount: Math.max(0, origPrice - itemDiscount),
      };
    }

    return {
      coupon,
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      eligibleSubtotal,
      totalDiscount: allocatedSoFar,
      itemAllocations,
    };
  }

  /**
   * 6. Endpoint validate coupon cho Frontend
   */
  static async validateCouponEndpoint(
    userId: string,
    code: string,
    rawCourseIds: string[]
  ) {
    const uniqueIds = Array.from(
      new Set((rawCourseIds || []).map((id) => String(id || '').trim()).filter(Boolean))
    );
    if (uniqueIds.length === 0 || uniqueIds.some((id) => !Types.ObjectId.isValid(id))) {
      throw Errors.badRequest('Danh sách khóa học không hợp lệ.');
    }

    const courses = await Course.find({
      _id: { $in: uniqueIds },
      status: 'published',
    })
      .select('_id instructorId title price isFree status')
      .lean();

    if (courses.length === 0) {
      throw Errors.notFound('Khóa học');
    }

    const result = await this.validateCouponForCourses(userId, code, courses);
    const totalOriginal = courses.reduce((sum, c) => sum + Math.round(Number(c.price || 0)), 0);
    const totalDiscount = result.totalDiscount;
    const totalFinal = Math.max(0, totalOriginal - totalDiscount);

    return {
      code: result.code,
      discountType: result.discountType,
      discountValue: result.discountValue,
      maxDiscountAmount: result.coupon.maxDiscountAmount ?? null,
      eligibleCourseIds: Object.keys(result.itemAllocations),
      items: Object.values(result.itemAllocations),
      eligibleSubtotal: result.eligibleSubtotal,
      totalOriginal,
      totalDiscount,
      totalFinal,
    };
  }

  /**
   * 7. Giữ chỗ Coupon nguyên tử (chống Race Condition khi nhiều học viên checkout đồng thời)
   */
  static async reserveCouponAtomic(couponId: string | Types.ObjectId, userId: string | Types.ObjectId) {
    const now = new Date();
    const userObjectId = new Types.ObjectId(userId.toString());

    const reserved = await Coupon.findOneAndUpdate(
      {
        _id: new Types.ObjectId(couponId.toString()),
        isActive: true,
        startsAt: { $lte: now },
        expiresAt: { $gte: now },
        $expr: { $lt: ['$usedCount', '$maxUses'] },
        usedBy: { $ne: userObjectId },
      },
      {
        $inc: { usedCount: 1 },
        $addToSet: { usedBy: userObjectId },
      },
      { new: true }
    );

    if (!reserved) {
      throw Errors.conflict('Mã giảm giá đã hết lượt sử dụng hoặc bạn đã dùng mã này.');
    }

    return reserved;
  }

  /**
   * 8. Giải phóng Coupon nguyên tử (chỉ trừ usedCount nếu userId thực sự nằm trong usedBy)
   */
  static async releaseCouponAtomic(couponId: string | Types.ObjectId, userId: string | Types.ObjectId) {
    const userObjectId = new Types.ObjectId(userId.toString());

    return Coupon.findOneAndUpdate(
      {
        _id: new Types.ObjectId(couponId.toString()),
        usedBy: userObjectId,
        usedCount: { $gt: 0 },
      },
      {
        $inc: { usedCount: -1 },
        $pull: { usedBy: userObjectId },
      },
      { new: true }
    );
  }
}
