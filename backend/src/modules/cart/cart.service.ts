/**
 * backend/src/modules/cart/cart.service.ts
 *
 * Quản lý giỏ hàng đa khóa học: đọc giá real-time từ Course, tự lọc khóa đã mua/không còn bán.
 */

import { Types } from 'mongoose';
import { Cart } from './cart.model';
import { Course } from '../courses/course.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { Errors } from '../../common/errors/AppError';

const MAX_CART_ITEMS = 20;

export class CartService {
  /**
   * 1. Lấy giỏ hàng hiện tại, tự lọc các khóa không còn bán / miễn phí / đã sở hữu
   */
  static async getCart(userId: string) {
    const userObjectId = new Types.ObjectId(userId);
    const cart = await Cart.findOne({ userId: userObjectId }).lean();

    if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) {
      return {
        items: [],
        itemCount: 0,
        subtotal: 0,
        removedUnavailableCount: 0,
      };
    }

    const rawCourseIds = cart.items.map((item) => item.courseId);

    const [courses, activeEnrollments] = await Promise.all([
      Course.find({ _id: { $in: rawCourseIds } })
        .select('title slug thumbnail price isFree status instructorId rating ratingCount')
        .populate('instructorId', 'profile.firstName profile.lastName profile.avatar')
        .lean(),
      Enrollment.find({
        userId: userObjectId,
        courseId: { $in: rawCourseIds },
        status: { $in: ['active', 'completed'] },
      })
        .select('courseId')
        .lean(),
    ]);

    const courseMap = new Map<string, any>();
    for (const c of courses) {
      courseMap.set(c._id.toString(), c);
    }

    const enrolledSet = new Set(activeEnrollments.map((e) => e.courseId.toString()));

    const validItems: Array<{ course: any; addedAt: Date }> = [];
    const invalidCourseIds: Types.ObjectId[] = [];

    for (const item of cart.items) {
      const cid = item.courseId.toString();
      const courseDoc = courseMap.get(cid);
      const instructorIdStr =
        courseDoc?.instructorId?._id?.toString() || courseDoc?.instructorId?.toString();

      const isAvailable =
        Boolean(courseDoc) &&
        courseDoc.status === 'published' &&
        !courseDoc.isFree &&
        Number(courseDoc.price) > 0 &&
        !enrolledSet.has(cid) &&
        instructorIdStr !== userId;

      if (isAvailable) {
        validItems.push({ course: courseDoc, addedAt: item.addedAt });
      } else {
        invalidCourseIds.push(item.courseId);
      }
    }

    if (invalidCourseIds.length > 0) {
      await Cart.updateOne(
        { userId: userObjectId },
        { $pull: { items: { courseId: { $in: invalidCourseIds } } } }
      );
    }

    const subtotal = validItems.reduce(
      (sum, entry) => sum + Math.round(Number(entry.course.price || 0)),
      0
    );

    return {
      items: validItems.map((entry) => ({
        courseId: entry.course._id.toString(),
        addedAt: entry.addedAt,
        course: entry.course,
      })),
      itemCount: validItems.length,
      subtotal,
      removedUnavailableCount: invalidCourseIds.length,
    };
  }

  /**
   * 2. Thêm 1 khóa học trả phí vào giỏ hàng (idempotent)
   */
  static async addItem(userId: string, courseId: string) {
    if (!courseId || !Types.ObjectId.isValid(courseId)) {
      throw Errors.badRequest('Mã khóa học không hợp lệ.');
    }

    const course = await Course.findById(courseId)
      .select('_id title status price isFree instructorId')
      .lean();

    if (!course || course.status !== 'published') {
      throw Errors.notFound('Khóa học không tồn tại hoặc chưa được xuất bản.');
    }

    if (course.isFree || Number(course.price) <= 0) {
      throw Errors.badRequest(
        'Khóa học miễn phí không cần thêm vào giỏ hàng, hãy đăng ký học ngay.'
      );
    }

    if (course.instructorId.toString() === userId) {
      throw Errors.forbidden('Bạn không thể thêm khóa học của chính mình vào giỏ hàng.');
    }

    const existingEnrollment = await Enrollment.findOne({
      userId,
      courseId,
      status: { $in: ['active', 'completed'] },
    }).lean();

    if (existingEnrollment) {
      throw Errors.conflict('Bạn đã sở hữu khóa học này rồi.');
    }

    const userObjectId = new Types.ObjectId(userId);
    const courseObjectId = new Types.ObjectId(courseId);

    const existingCart = await Cart.findOne({ userId: userObjectId });
    if (existingCart) {
      const alreadyInCart = existingCart.items.some(
        (i) => i.courseId.toString() === courseId
      );
      if (!alreadyInCart) {
        if (existingCart.items.length >= MAX_CART_ITEMS) {
          throw Errors.badRequest(`Giỏ hàng chỉ chứa tối đa ${MAX_CART_ITEMS} khóa học.`);
        }
        existingCart.items.push({ courseId: courseObjectId, addedAt: new Date() });
        await existingCart.save();
      }
    } else {
      await Cart.create({
        userId: userObjectId,
        items: [{ courseId: courseObjectId, addedAt: new Date() }],
      });
    }

    return this.getCart(userId);
  }

  /**
   * 3. Xóa 1 khóa học khỏi giỏ hàng
   */
  static async removeItem(userId: string, courseId: string) {
    if (!courseId || !Types.ObjectId.isValid(courseId)) {
      throw Errors.badRequest('Mã khóa học không hợp lệ.');
    }

    await Cart.updateOne(
      { userId: new Types.ObjectId(userId) },
      { $pull: { items: { courseId: new Types.ObjectId(courseId) } } }
    );

    return this.getCart(userId);
  }

  /**
   * 4. Xóa toàn bộ giỏ hàng
   */
  static async clearCart(userId: string) {
    await Cart.updateOne(
      { userId: new Types.ObjectId(userId) },
      { $set: { items: [] } }
    );

    return {
      items: [],
      itemCount: 0,
      subtotal: 0,
      removedUnavailableCount: 0,
    };
  }

  /**
   * 5. Helper nội bộ: gỡ các khóa học vừa mua thành công khỏi Cart của user
   */
  static async removeCoursesFromCart(
    userId: string | Types.ObjectId,
    courseIds: Array<string | Types.ObjectId>
  ) {
    if (!courseIds || courseIds.length === 0) return;
    const objectIds = courseIds
      .map((id) => (Types.ObjectId.isValid(id.toString()) ? new Types.ObjectId(id.toString()) : null))
      .filter((id): id is Types.ObjectId => id !== null);
    if (objectIds.length === 0) return;

    await Cart.updateOne(
      { userId: new Types.ObjectId(userId.toString()) },
      { $pull: { items: { courseId: { $in: objectIds } } } }
    );
  }
}
