import { User } from '../users/user.model';
import { Course } from '../courses/course.model';
import { Lesson } from '../lessons/lesson.model';
import { Category } from '../courses/category.model';
import { CategoryService } from '../courses/category.service';
import { Order } from '../orders/order.model';
import { OrderService } from '../orders/order.service';
import { Enrollment } from '../enrollments/enrollment.model';
import { Payout } from '../payouts/payout.model';
import { InstructorWallet } from '../payouts/instructorWallet.model';
import { Review } from '../reviews/review.model';
import { AuditLogService, AUDIT_ACTIONS } from '../system/auditLog.service';
import { buildVietnameseRegex } from '../../utils/vietnamese';
import { NotificationService } from '../notifications/notification.service';
import { Errors } from '../../common/errors/AppError';
import { calculateRevenueSplit } from '../../common/constants/revenue';
import { logger } from '../../utils/logger';

const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

export interface AuditRequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

function escapeRegexLiteral(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export class AdminService {
  /**
   * Thống kê tổng quan hệ thống cho Admin bằng MongoDB Aggregation Pipeline (múi giờ Việt Nam UTC+7)
   * Tránh load toàn bộ Order vào RAM gây OOM và tránh N+1 query trên Category.
   */
  static async getSystemStats(queryDate?: string): Promise<any> {
    const trimmedDate = typeof queryDate === 'string' ? queryDate.trim() : '';
    if (trimmedDate && !ISO_DATE_RE.test(trimmedDate)) {
      throw Errors.badRequest('Định dạng ngày lọc không hợp lệ (yêu cầu YYYY-MM-DD)');
    }

    // 1. Thống kê người dùng, khóa học, ghi danh, rút tiền chờ duyệt song song
    const [
      totalUsers,
      studentsCount,
      instructorsCount,
      adminsCount,
      totalCourses,
      publishedCoursesCount,
      draftCoursesCount,
      pendingCoursesCount,
      rejectedCoursesCount,
      totalEnrollments,
      pendingPayoutsCount,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'student' }),
      User.countDocuments({ role: 'instructor' }),
      User.countDocuments({ role: { $in: ['admin', 'super_admin'] } }),
      Course.countDocuments(),
      Course.countDocuments({ status: 'published' }),
      Course.countDocuments({ status: 'draft' }),
      Course.countDocuments({ status: 'pending_review' }),
      Course.countDocuments({ status: 'rejected' }),
      Enrollment.countDocuments({ status: { $in: ['active', 'completed'] } }),
      Payout.countDocuments({ status: 'pending' }),
    ]);

    // 2. Tổng hợp doanh thu và dailyBreakdown theo múi giờ Việt Nam (Asia/Ho_Chi_Minh) trên MongoDB
    const revenueAgg = await Order.aggregate([
      { $match: { status: 'completed' } },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: null,
                totalRevenue: { $sum: { $ifNull: ['$amount', 0] } },
              },
            },
          ],
          daily: [
            {
              $group: {
                _id: {
                  $dateToString: {
                    format: '%Y-%m-%d',
                    date: '$createdAt',
                    timezone: VN_TIMEZONE,
                  },
                },
                revenue: { $sum: { $ifNull: ['$amount', 0] } },
                count: { $sum: 1 },
              },
            },
            { $sort: { _id: -1 } },
            { $limit: 30 },
            {
              $project: {
                _id: 0,
                date: '$_id',
                revenue: 1,
                count: 1,
              },
            },
          ],
        },
      },
    ]);

    const totalRevenue = revenueAgg[0]?.totals?.[0]?.totalRevenue || 0;
    const dailyBreakdown: Array<{ date: string; revenue: number; count: number }> =
      revenueAgg[0]?.daily || [];

    // 3. Lấy danh sách đơn hàng giới hạn (tối đa 50 cho filteredOrders, 10 cho recentOrders)
    const orderFilter: any = { status: 'completed' };
    let selectedDateStats: { date: string; revenue: number; count: number } | null = null;

    if (trimmedDate) {
      const startOfDayVn = new Date(`${trimmedDate}T00:00:00.000+07:00`);
      const endOfDayVn = new Date(`${trimmedDate}T23:59:59.999+07:00`);
      orderFilter.createdAt = { $gte: startOfDayVn, $lte: endOfDayVn };

      const dayAgg = await Order.aggregate([
        { $match: orderFilter },
        {
          $group: {
            _id: null,
            revenue: { $sum: { $ifNull: ['$amount', 0] } },
            count: { $sum: 1 },
          },
        },
      ]);

      selectedDateStats = {
        date: trimmedDate,
        revenue: dayAgg[0]?.revenue || 0,
        count: dayAgg[0]?.count || 0,
      };
    }

    const [filteredOrders, recentOrders, categories, categoryCourseCounts] = await Promise.all([
      Order.find(orderFilter)
        .populate('userId', 'email profile.firstName profile.lastName profile.avatar')
        .populate('courseId', 'title slug price thumbnail')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      Order.find({ status: 'completed' })
        .populate('userId', 'email profile.firstName profile.lastName profile.avatar')
        .populate('courseId', 'title slug price thumbnail')
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
      Category.find().sort({ order: 1, createdAt: 1 }).lean(),
      Course.aggregate([
        { $group: { _id: '$categoryId', courseCount: { $sum: 1 } } },
      ]),
    ]);

    const countMap = new Map<string, number>();
    for (const item of categoryCourseCounts) {
      if (item._id) {
        countMap.set(item._id.toString(), item.courseCount || 0);
      }
    }

    const categoriesStats = categories.map((cat) => ({
      ...cat,
      courseCount: countMap.get(cat._id.toString()) || 0,
    }));

    return {
      stats: {
        totalRevenue,
        totalEnrollments,
        totalUsers,
        studentsCount,
        instructorsCount,
        adminsCount,
        totalCourses,
        publishedCoursesCount,
        draftCoursesCount,
        pendingCoursesCount,
        rejectedCoursesCount,
        pendingPayoutsCount,
      },
      selectedDateStats,
      dailyBreakdown,
      filteredOrders,
      recentOrders,
      categoriesStats,
    };
  }

  /**
   * Lấy danh sách khóa học cho Admin kèm tìm kiếm và lọc trạng thái
   */
  static async getAllCourses(query: any) {
    const { q, status, categoryId } = query;
    const page = Math.max(1, Math.floor(Number(query?.page)) || 1);
    const limit = Math.min(50, Math.max(1, Math.floor(Number(query?.limit)) || 15));
    const filter: any = {};

    if (typeof q === 'string' && q.trim()) {
      const vRegex = buildVietnameseRegex(q);
      filter.title = { $regex: vRegex };
    }

    if (status && status !== 'all') {
      filter.status = status;
    }

    if (categoryId && categoryId !== 'all') {
      filter.categoryId = categoryId;
    }

    const skip = (page - 1) * limit;
    const total = await Course.countDocuments(filter);

    const [courses, pendingCount] = await Promise.all([
      Course.find(filter)
        .populate('instructorId', 'email profile.firstName profile.lastName profile.avatar')
        .populate('categoryId', 'name slug')
        .sort({ updatedAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Course.countDocuments({ status: 'pending_review' }),
    ]);

    let finalCourses: any[] = courses;
    const focusId = typeof query?.focusId === 'string' ? query.focusId.trim() : '';
    if (
      page === 1 &&
      focusId &&
      OBJECT_ID_RE.test(focusId) &&
      !courses.some((c: any) => c._id.toString() === focusId)
    ) {
      const focused = await Course.findById(focusId)
        .populate('instructorId', 'email profile.firstName profile.lastName profile.avatar')
        .populate('categoryId', 'name slug')
        .lean();
      if (focused) {
        finalCourses = [focused, ...courses];
      }
    }

    return {
      courses: finalCourses,
      pendingCount,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Phê duyệt khóa học (Atomic Pending -> Published, chặn khóa rỗng 0 bài học)
   */
  static async approveCourse(adminUserId: string, courseId: string, auditMeta?: AuditRequestMeta) {
    if (!courseId || !OBJECT_ID_RE.test(courseId)) {
      throw Errors.badRequest('Mã khóa học không hợp lệ');
    }

    const lessonCount = await Lesson.countDocuments({ courseId });
    if (lessonCount === 0) {
      throw Errors.badRequest('Không thể phê duyệt khóa học chưa có bài giảng nào');
    }

    const course = await Course.findOneAndUpdate(
      { _id: courseId, status: 'pending_review' },
      {
        $set: {
          status: 'published',
          publishedAt: new Date(),
          rejectionReason: null,
        },
      },
      { new: true }
    );

    if (!course) {
      const existing = await Course.findById(courseId).select('status').lean();
      if (!existing) throw Errors.notFound('Khóa học');
      throw Errors.conflict('Khóa học không ở trạng thái chờ phê duyệt hoặc đã được xử lý trước đó');
    }

    // Gửi thông báo cho Giảng viên
    await NotificationService.createNotification({
      userId: course.instructorId.toString(),
      title: 'Khóa học đã được phê duyệt!',
      message: `Khóa học "${course.title}" của bạn đã được Ban Quản trị phê duyệt và chính thức xuất bản.`,
      type: 'course_approved',
      link: `/courses/${course.slug}`,
    });

    await AuditLogService.record({
      userId: adminUserId,
      action: AUDIT_ACTIONS.COURSE_APPROVE,
      resource: 'course',
      resourceId: course._id.toString(),
      changes: {
        status: { before: 'pending_review', after: 'published' },
        title: { before: course.title, after: course.title },
      },
      ip: auditMeta?.ip,
      userAgent: auditMeta?.userAgent,
      status: 'success',
    });

    return {
      success: true,
      message: `Đã phê duyệt và xuất bản khóa học "${course.title}"`,
      course,
    };
  }

  /**
   * Từ chối phê duyệt khóa học (Atomic Pending -> Rejected)
   */
  static async rejectCourse(adminUserId: string, courseId: string, reason: string, auditMeta?: AuditRequestMeta) {
    if (!courseId || !OBJECT_ID_RE.test(courseId)) {
      throw Errors.badRequest('Mã khóa học không hợp lệ');
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason) {
      throw Errors.badRequest('Vui lòng cung cấp lý do từ chối để giảng viên có thể hoàn thiện khóa học');
    }

    const course = await Course.findOneAndUpdate(
      { _id: courseId, status: 'pending_review' },
      {
        $set: {
          status: 'rejected',
          rejectionReason: trimmedReason,
        },
      },
      { new: true }
    );

    if (!course) {
      const existing = await Course.findById(courseId).select('status').lean();
      if (!existing) throw Errors.notFound('Khóa học');
      throw Errors.conflict('Khóa học không ở trạng thái chờ phê duyệt hoặc đã được xử lý trước đó');
    }

    // Gửi thông báo cho Giảng viên
    await NotificationService.createNotification({
      userId: course.instructorId.toString(),
      title: 'Khóa học cần chỉnh sửa thêm',
      message: `Khóa học "${course.title}" bị từ chối phê duyệt. Lý do: "${trimmedReason}". Vui lòng chỉnh sửa lại giáo trình.`,
      type: 'course_rejected',
      link: `/instructor/courses/${course._id}/edit`,
    });

    await AuditLogService.record({
      userId: adminUserId,
      action: AUDIT_ACTIONS.COURSE_REJECT,
      resource: 'course',
      resourceId: course._id.toString(),
      changes: {
        status: { before: 'pending_review', after: 'rejected' },
        rejectionReason: { before: null, after: trimmedReason },
      },
      ip: auditMeta?.ip,
      userAgent: auditMeta?.userAgent,
      status: 'success',
    });

    return {
      success: true,
      message: `Đã từ chối phê duyệt khóa học "${course.title}"`,
      course,
    };
  }

  /**
   * Gỡ xuất bản khóa học (Atomic Published -> Draft, kèm lý do & thông báo cho Giảng viên)
   */
  static async unpublishCourse(adminUserId: string, courseId: string, reason?: string, auditMeta?: AuditRequestMeta) {
    if (!courseId || !OBJECT_ID_RE.test(courseId)) {
      throw Errors.badRequest('Mã khóa học không hợp lệ');
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';

    const course = await Course.findOneAndUpdate(
      { _id: courseId, status: 'published' },
      {
        $set: {
          status: 'draft',
          rejectionReason: trimmedReason || null,
        },
      },
      { new: true }
    );

    if (!course) {
      const existing = await Course.findById(courseId).select('status').lean();
      if (!existing) throw Errors.notFound('Khóa học');
      throw Errors.conflict('Chỉ có thể gỡ xuất bản khóa học đang ở trạng thái đã xuất bản');
    }

    await NotificationService.createNotification({
      userId: course.instructorId.toString(),
      title: 'Khóa học đã được gỡ về trạng thái Bản nháp',
      message: trimmedReason
        ? `Khóa học "${course.title}" đã được Ban Quản trị gỡ về bản nháp. Lý do: "${trimmedReason}".`
        : `Khóa học "${course.title}" đã được Ban Quản trị gỡ tạm thời về trạng thái bản nháp.`,
      type: 'system',
      link: `/instructor/courses/${course._id}/edit`,
    });

    await AuditLogService.record({
      userId: adminUserId,
      action: AUDIT_ACTIONS.COURSE_UNPUBLISH,
      resource: 'course',
      resourceId: course._id.toString(),
      changes: {
        status: { before: 'published', after: 'draft' },
        reason: { before: null, after: trimmedReason || null },
      },
      ip: auditMeta?.ip,
      userAgent: auditMeta?.userAgent,
      status: 'success',
    });

    return {
      success: true,
      message: `Đã gỡ khóa học "${course.title}" về trạng thái bản nháp`,
      course,
    };
  }

  /**
   * Lấy danh sách khóa học thuộc một danh mục cụ thể
   */
  static async getCategoryCourses(categoryId: string) {
    if (!categoryId || !/^[0-9a-fA-F]{24}$/.test(categoryId)) {
      throw Errors.badRequest('Mã danh mục không hợp lệ');
    }

    const category = await Category.findById(categoryId).lean();
    if (!category) throw Errors.notFound('Danh mục');

    const courses = await Course.find({ categoryId })
      .populate('instructorId', 'email profile.firstName profile.lastName profile.avatar')
      .sort({ createdAt: -1 })
      .lean();

    return {
      category,
      courses,
      totalCourses: courses.length,
    };
  }

  /**
   * Lấy danh sách tất cả người dùng kèm tìm kiếm an toàn chống Regex Injection, lọc và phân trang
   */
  static async getAllUsers(query: any) {
    const { q, role, status } = query;
    const page = Math.max(1, Math.floor(Number(query?.page)) || 1);
    const limit = Math.min(50, Math.max(1, Math.floor(Number(query?.limit)) || 15));
    const filter: any = {};

    if (typeof q === 'string' && q.trim()) {
      const trimmedQ = q.trim().slice(0, 100);
      const safeEmailRegex = new RegExp(escapeRegexLiteral(trimmedQ), 'i');
      const vRegex = buildVietnameseRegex(trimmedQ);
      filter.$or = [
        { email: { $regex: safeEmailRegex } },
        { 'profile.firstName': { $regex: vRegex } },
        { 'profile.lastName': { $regex: vRegex } },
        {
          $expr: {
            $regexMatch: {
              input: {
                $concat: [
                  { $ifNull: ['$profile.firstName', ''] },
                  ' ',
                  { $ifNull: ['$profile.lastName', ''] },
                ],
              },
              regex: vRegex.source,
              options: 'i',
            },
          },
        },
      ];
    }

    if (role && role !== 'all') {
      filter.role = role;
    }

    if (status && status !== 'all') {
      filter.status = status;
    }

    const skip = (page - 1) * limit;
    const total = await User.countDocuments(filter);
    const users = await User.find(filter)
      .select('email role status instructorStatus instructorRejectionReason profile emailVerified createdAt lastLoginAt')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    return {
      users,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Đổi vai trò người dùng (Student <-> Instructor <-> Admin)
   * - Thu hồi toàn bộ phiên đăng nhập cũ khi role thay đổi
   * - Bảo vệ tài khoản quản trị hoạt động cuối cùng của hệ thống
   */
  static async updateUserRole(
    adminUserId: string,
    targetUserId: string,
    newRole: string,
    auditMeta?: AuditRequestMeta
  ) {
    if (!['student', 'instructor', 'admin'].includes(newRole)) {
      throw Errors.badRequest('Vai trò không hợp lệ');
    }
    if (!targetUserId || !OBJECT_ID_RE.test(targetUserId)) {
      throw Errors.badRequest('Mã người dùng không hợp lệ');
    }

    const currentAdmin = await User.findById(adminUserId);
    if (!currentAdmin) throw Errors.forbidden('Không có quyền thực hiện thao tác');
    const isSuperAdmin = currentAdmin.role === 'super_admin';

    const targetUser = await User.findById(targetUserId);
    if (!targetUser) throw Errors.notFound('Người dùng');

    if (targetUser.role === 'super_admin') {
      throw Errors.forbidden('Không thể thay đổi vai trò của Quản trị viên cấp cao');
    }

    // Admin thường không thể thay đổi vai trò của Admin khác
    if (targetUser.role === 'admin' && !isSuperAdmin) {
      throw Errors.forbidden('Chỉ Quản trị viên cấp cao (Super Admin) mới có quyền thay đổi vai trò của Quản trị viên khác');
    }

    // Admin thường không thể tự ý cấp quyền Admin cho người khác
    if (newRole === 'admin' && !isSuperAdmin) {
      throw Errors.forbidden('Chỉ Quản trị viên cấp cao (Super Admin) mới có quyền cấp quyền Quản trị viên');
    }

    if (targetUser._id.toString() === adminUserId && newRole !== targetUser.role) {
      throw Errors.forbidden('Bạn không thể tự thay đổi vai trò của chính mình');
    }

    const previousRole = targetUser.role;
    const isDemotingAdmin =
      (previousRole === 'admin' || (previousRole as string) === 'super_admin') &&
      newRole !== 'admin';

    if (isDemotingAdmin) {
      const activeAdminCount = await User.countDocuments({
        role: { $in: ['admin', 'super_admin'] },
        status: 'active',
      });
      if (activeAdminCount <= 1) {
        throw Errors.conflict('Không thể khóa hoặc hạ quyền tài khoản quản trị hoạt động cuối cùng của hệ thống');
      }
    }

    if (newRole === 'instructor') {
      targetUser.role = 'instructor';
      targetUser.instructorStatus = 'approved';
      targetUser.instructorRejectionReason = null;
    } else if (newRole === 'student') {
      targetUser.role = 'student';
      if (targetUser.instructorStatus === 'approved') {
        targetUser.instructorStatus = 'none';
      }
    } else {
      targetUser.role = newRole as any;
    }

    await targetUser.save();

    // Thu hồi ngay lập tức toàn bộ phiên đăng nhập cũ khi thay đổi vai trò
    if (previousRole !== newRole) {
      const { AuthService } = await import('../auth/auth.service');
      await AuthService.revokeAllUserSessions(targetUser._id.toString(), 'role_changed');
    }

    await AuditLogService.record({
      userId: adminUserId,
      action: AUDIT_ACTIONS.USER_ROLE_CHANGE,
      resource: 'user',
      resourceId: targetUser._id.toString(),
      changes: {
        role: { before: previousRole, after: targetUser.role },
        email: { before: targetUser.email, after: targetUser.email },
      },
      ip: auditMeta?.ip,
      userAgent: auditMeta?.userAgent,
      status: 'success',
    });

    return {
      success: true,
      message: `Đã cập nhật vai trò của ${targetUser.email} thành ${newRole}`,
      user: {
        _id: targetUser._id,
        email: targetUser.email,
        role: targetUser.role,
        instructorStatus: targetUser.instructorStatus || 'none',
      },
    };
  }

  /**
   * Khóa / Mở khóa tài khoản người dùng (bảo vệ Admin cuối cùng & thu hồi toàn bộ phiên khi khóa)
   */
  static async toggleUserBan(
    adminUserId: string,
    targetUserId: string,
    isBanned: boolean,
    auditMeta?: AuditRequestMeta
  ) {
    if (!targetUserId || !OBJECT_ID_RE.test(targetUserId)) {
      throw Errors.badRequest('Mã người dùng không hợp lệ');
    }

    const currentAdmin = await User.findById(adminUserId);
    if (!currentAdmin) throw Errors.forbidden('Không có quyền thực hiện thao tác');
    const isSuperAdmin = currentAdmin.role === 'super_admin';

    const targetUser = await User.findById(targetUserId);
    if (!targetUser) throw Errors.notFound('Người dùng');

    if (targetUser._id.toString() === adminUserId) {
      throw Errors.forbidden('Bạn không thể tự khóa tài khoản của chính mình');
    }

    if (targetUser.role === 'super_admin') {
      throw Errors.forbidden('Không thể khóa tài khoản của Quản trị viên cấp cao');
    }

    // Admin thường không thể khóa/mở khóa Admin khác
    if (targetUser.role === 'admin' && !isSuperAdmin) {
      throw Errors.forbidden('Chỉ Quản trị viên cấp cao (Super Admin) mới có quyền khóa/mở khóa tài khoản của Quản trị viên khác');
    }

    if (isBanned && (targetUser.role === 'admin' || (targetUser.role as string) === 'super_admin')) {
      const activeAdminCount = await User.countDocuments({
        role: { $in: ['admin', 'super_admin'] },
        status: 'active',
      });
      if (activeAdminCount <= 1) {
        throw Errors.conflict('Không thể khóa hoặc hạ quyền tài khoản quản trị hoạt động cuối cùng của hệ thống');
      }
    }

    const previousStatus = targetUser.status;
    targetUser.status = isBanned ? 'banned' : 'active';
    await targetUser.save();

    if (isBanned) {
      const { AuthService } = await import('../auth/auth.service');
      await AuthService.revokeAllUserSessions(targetUser._id.toString(), 'admin_ban');
    }

    await AuditLogService.record({
      userId: adminUserId,
      action: AUDIT_ACTIONS.USER_BAN_TOGGLE,
      resource: 'user',
      resourceId: targetUser._id.toString(),
      changes: {
        status: { before: previousStatus, after: targetUser.status },
        email: { before: targetUser.email, after: targetUser.email },
      },
      ip: auditMeta?.ip,
      userAgent: auditMeta?.userAgent,
      status: 'success',
    });

    return {
      success: true,
      message: isBanned
        ? `Đã khóa tài khoản ${targetUser.email}`
        : `Đã mở khóa tài khoản ${targetUser.email}`,
      user: {
        _id: targetUser._id,
        email: targetUser.email,
        status: targetUser.status,
      },
    };
  }

  /**
   * Tạo danh mục khóa học mới (dùng chung CategoryService đảm bảo nhất quán)
   */
  static async createCategory(
    data: { name: string; slug?: string; description?: string; icon?: string },
    adminUserId?: string,
    auditMeta?: AuditRequestMeta
  ) {
    const category = await CategoryService.createCategory(data);
    if (adminUserId) {
      await AuditLogService.record({
        userId: adminUserId,
        action: AUDIT_ACTIONS.CATEGORY_CREATE,
        resource: 'category',
        resourceId: category._id.toString(),
        changes: {
          name: { before: null, after: category.name },
          slug: { before: null, after: category.slug },
        },
        ip: auditMeta?.ip,
        userAgent: auditMeta?.userAgent,
        status: 'success',
      });
    }
    return category;
  }

  /**
   * Cập nhật danh mục khóa học (dùng chung CategoryService chống Mass Assignment & trùng slug)
   */
  static async updateCategory(
    categoryId: string,
    data: any,
    adminUserId?: string,
    auditMeta?: AuditRequestMeta
  ) {
    const beforeCat = OBJECT_ID_RE.test(categoryId)
      ? await Category.findById(categoryId).select('name slug description isActive').lean()
      : null;
    const category = await CategoryService.updateCategory(categoryId, data);
    if (adminUserId) {
      await AuditLogService.record({
        userId: adminUserId,
        action: AUDIT_ACTIONS.CATEGORY_UPDATE,
        resource: 'category',
        resourceId: category._id.toString(),
        changes: {
          before: beforeCat,
          after: {
            name: category.name,
            slug: category.slug,
            description: category.description,
            isActive: category.isActive,
          },
        },
        ip: auditMeta?.ip,
        userAgent: auditMeta?.userAgent,
        status: 'success',
      });
    }
    return category;
  }

  /**
   * Xóa danh mục khóa học (chặn xóa khi còn khóa học liên quan)
   */
  static async deleteCategory(
    categoryId: string,
    adminUserId?: string,
    auditMeta?: AuditRequestMeta
  ) {
    const beforeCat = OBJECT_ID_RE.test(categoryId)
      ? await Category.findById(categoryId).select('name slug').lean()
      : null;
    await CategoryService.deleteCategory(categoryId);
    if (adminUserId) {
      await AuditLogService.record({
        userId: adminUserId,
        action: AUDIT_ACTIONS.CATEGORY_DELETE,
        resource: 'category',
        resourceId: categoryId,
        changes: {
          before: beforeCat,
          after: null,
        },
        ip: auditMeta?.ip,
        userAgent: auditMeta?.userAgent,
        status: 'success',
      });
    }
    return { success: true, message: 'Đã xóa danh mục thành công' };
  }

  /**
   * Chuyển toàn bộ khóa học sang danh mục đích rồi xóa danh mục nguồn
   */
  static async reassignAndDeleteCategory(
    adminUserId: string,
    sourceCategoryId: string,
    targetCategoryId: string,
    auditMeta?: AuditRequestMeta
  ) {
    if (!sourceCategoryId || !OBJECT_ID_RE.test(sourceCategoryId)) {
      throw Errors.badRequest('Mã danh mục nguồn không hợp lệ');
    }
    if (!targetCategoryId || !OBJECT_ID_RE.test(targetCategoryId)) {
      throw Errors.badRequest('Mã danh mục đích không hợp lệ');
    }
    if (sourceCategoryId === targetCategoryId) {
      throw Errors.badRequest('Danh mục đích phải khác danh mục nguồn');
    }

    const [sourceCat, targetCat] = await Promise.all([
      Category.findById(sourceCategoryId).lean(),
      Category.findById(targetCategoryId).lean(),
    ]);

    if (!sourceCat) throw Errors.notFound('Danh mục nguồn');
    if (!targetCat) throw Errors.notFound('Danh mục đích');

    const updateResult = await Course.updateMany(
      { categoryId: sourceCategoryId },
      { $set: { categoryId: targetCategoryId } }
    );

    await Category.findByIdAndDelete(sourceCategoryId);

    const movedCoursesCount = updateResult.modifiedCount || 0;

    await AuditLogService.record({
      userId: adminUserId,
      action: AUDIT_ACTIONS.CATEGORY_REASSIGN_DELETE,
      resource: 'category',
      resourceId: sourceCategoryId,
      changes: {
        sourceCategory: { before: { _id: sourceCategoryId, name: sourceCat.name }, after: null },
        targetCategory: {
          before: null,
          after: { _id: targetCategoryId, name: targetCat.name, movedCoursesCount },
        },
      },
      ip: auditMeta?.ip,
      userAgent: auditMeta?.userAgent,
      status: 'success',
    });

    return {
      success: true,
      message: `Đã chuyển ${movedCoursesCount} khóa học sang "${targetCat.name}" và xóa danh mục "${sourceCat.name}"`,
      movedCoursesCount,
      targetCategory: targetCat,
    };
  }

  // ─── Instructor Approval ──────────────────────────────────────────────────────

  /**
   * Lấy danh sách yêu cầu đăng ký Giảng viên
   */
  static async getInstructorRequests(query: any) {
    const { status = 'pending' } = query;
    const page = Math.max(1, Math.floor(Number(query?.page)) || 1);
    const limit = Math.min(50, Math.max(1, Math.floor(Number(query?.limit)) || 15));

    const validStatuses = ['pending', 'approved', 'rejected'];
    const filter: any =
      status === 'all'
        ? { instructorStatus: { $in: validStatuses } }
        : { instructorStatus: validStatuses.includes(status) ? status : 'pending' };

    const skip = (page - 1) * limit;
    const total = await User.countDocuments(filter);
    const users = await User.find(filter)
      .select('email profile instructorStatus instructorRejectionReason createdAt role status')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    let finalUsers: any[] = users;
    const focusId = typeof query?.focusId === 'string' ? query.focusId.trim() : '';
    if (
      page === 1 &&
      focusId &&
      OBJECT_ID_RE.test(focusId) &&
      !users.some((u: any) => u._id.toString() === focusId)
    ) {
      const focused = await User.findOne({
        _id: focusId,
        instructorStatus: { $in: validStatuses },
      })
        .select('email profile instructorStatus instructorRejectionReason createdAt role status')
        .lean();
      if (focused) {
        finalUsers = [focused, ...users];
      }
    }

    return {
      users: finalUsers,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Phê duyệt yêu cầu đăng ký Giảng viên (Atomic + bọc lỗi SMTP không gây HTTP 500)
   */
  static async approveInstructor(
    adminUserId: string,
    targetUserId: string,
    auditMeta?: AuditRequestMeta
  ) {
    if (!targetUserId || !OBJECT_ID_RE.test(targetUserId)) {
      throw Errors.badRequest('Mã người dùng không hợp lệ');
    }

    const targetUser = await User.findOneAndUpdate(
      { _id: targetUserId, instructorStatus: 'pending' },
      {
        $set: {
          role: 'instructor',
          instructorStatus: 'approved',
          instructorRejectionReason: null,
        },
      },
      { new: true }
    );

    if (!targetUser) {
      const existing = await User.findById(targetUserId).select('instructorStatus').lean();
      if (!existing) throw Errors.notFound('Người dùng');
      throw Errors.conflict('Yêu cầu này không ở trạng thái chờ duyệt hoặc đã được xử lý trước đó');
    }

    // Gửi thông báo trong hệ thống
    await NotificationService.createNotification({
      userId: targetUser._id.toString(),
      title: 'Yêu cầu Giảng viên đã được phê duyệt!',
      message: 'Chúc mừng! Tài khoản Giảng viên của bạn đã được Ban Quản trị phê duyệt. Bạn có thể bắt đầu tạo khóa học ngay hôm nay.',
      type: 'system',
      link: '/instructor/courses',
    });

    // Gửi email thông báo (non-blocking lỗi SMTP để không làm fail HTTP 500 sau khi DB đã lưu)
    try {
      const { EmailService } = await import('../../services/email.service');
      const displayName = targetUser.fullName || targetUser.email;
      await EmailService.sendInstructorApprovalEmail(targetUser.email, displayName, true);
    } catch (emailErr: any) {
      logger.warn(`[AdminService] Không thể gửi email phê duyệt giảng viên cho ${targetUser.email}: ${emailErr?.message || emailErr}`);
    }

    await AuditLogService.record({
      userId: adminUserId,
      action: AUDIT_ACTIONS.INSTRUCTOR_APPROVE,
      resource: 'user',
      resourceId: targetUser._id.toString(),
      changes: {
        instructorStatus: { before: 'pending', after: 'approved' },
        role: { before: 'student', after: 'instructor' },
      },
      ip: auditMeta?.ip,
      userAgent: auditMeta?.userAgent,
      status: 'success',
    });

    return {
      success: true,
      message: `Đã phê duyệt tài khoản Giảng viên cho ${targetUser.email}`,
    };
  }

  /**
   * Từ chối yêu cầu đăng ký Giảng viên (Atomic + lưu lý do + bọc lỗi SMTP)
   */
  static async rejectInstructor(
    adminUserId: string,
    targetUserId: string,
    reason?: string,
    auditMeta?: AuditRequestMeta
  ) {
    if (!targetUserId || !OBJECT_ID_RE.test(targetUserId)) {
      throw Errors.badRequest('Mã người dùng không hợp lệ');
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason) {
      throw Errors.badRequest('Vui lòng nhập lý do từ chối yêu cầu đăng ký Giảng viên.');
    }

    const targetUser = await User.findOneAndUpdate(
      { _id: targetUserId, instructorStatus: 'pending' },
      {
        $set: {
          instructorStatus: 'rejected',
          instructorRejectionReason: trimmedReason,
        },
      },
      { new: true }
    );

    if (!targetUser) {
      const existing = await User.findById(targetUserId).select('instructorStatus').lean();
      if (!existing) throw Errors.notFound('Người dùng');
      throw Errors.conflict('Yêu cầu này không ở trạng thái chờ duyệt hoặc đã được xử lý trước đó');
    }

    // Gửi thông báo trong hệ thống
    await NotificationService.createNotification({
      userId: targetUser._id.toString(),
      title: 'Yêu cầu Giảng viên chưa được phê duyệt',
      message: `Yêu cầu đăng ký Giảng viên của bạn chưa được phê duyệt. Lý do: "${trimmedReason}".`,
      type: 'system',
      link: '/profile',
    });

    // Gửi email thông báo (non-blocking lỗi SMTP)
    try {
      const { EmailService } = await import('../../services/email.service');
      const displayName = targetUser.fullName || targetUser.email;
      await EmailService.sendInstructorApprovalEmail(targetUser.email, displayName, false, trimmedReason);
    } catch (emailErr: any) {
      logger.warn(`[AdminService] Không thể gửi email từ chối giảng viên cho ${targetUser.email}: ${emailErr?.message || emailErr}`);
    }

    await AuditLogService.record({
      userId: adminUserId,
      action: AUDIT_ACTIONS.INSTRUCTOR_REJECT,
      resource: 'user',
      resourceId: targetUser._id.toString(),
      changes: {
        instructorStatus: { before: 'pending', after: 'rejected' },
        reason: { before: null, after: trimmedReason },
      },
      ip: auditMeta?.ip,
      userAgent: auditMeta?.userAgent,
      status: 'success',
    });

    return {
      success: true,
      message: `Đã từ chối yêu cầu Giảng viên của ${targetUser.email}`,
    };
  }

  // ─── Orders & Refund Management ──────────────────────────────────────────────

  /**
   * Quản lý danh sách đơn hàng cho Admin (phân trang, lọc, tìm kiếm an toàn + thống kê nhanh)
   */
  static async getAdminOrders(query: any) {
    await OrderService.expireStalePendingOrders();

    const page = Math.max(1, Math.floor(Number(query?.page)) || 1);
    const limit = Math.min(50, Math.max(1, Math.floor(Number(query?.limit)) || 20));
    const filter: Record<string, any> = {};

    const validStatuses = ['pending', 'completed', 'cancelled', 'failed', 'refunded'];
    if (typeof query?.status === 'string' && validStatuses.includes(query.status)) {
      filter.status = query.status;
    }

    if (
      typeof query?.paymentMethod === 'string' &&
      query.paymentMethod.trim() &&
      query.paymentMethod !== 'all'
    ) {
      filter.paymentMethod = query.paymentMethod.trim();
    }

    const fromStr = typeof query?.from === 'string' ? query.from.trim() : '';
    const toStr = typeof query?.to === 'string' ? query.to.trim() : '';
    if (fromStr || toStr) {
      filter.createdAt = {};
      if (fromStr) {
        if (!ISO_DATE_RE.test(fromStr)) {
          throw Errors.badRequest('Định dạng ngày bắt đầu (from) không hợp lệ (yêu cầu YYYY-MM-DD)');
        }
        filter.createdAt.$gte = new Date(`${fromStr}T00:00:00.000+07:00`);
      }
      if (toStr) {
        if (!ISO_DATE_RE.test(toStr)) {
          throw Errors.badRequest('Định dạng ngày kết thúc (to) không hợp lệ (yêu cầu YYYY-MM-DD)');
        }
        filter.createdAt.$lte = new Date(`${toStr}T23:59:59.999+07:00`);
      }
    }

    if (typeof query?.q === 'string' && query.q.trim()) {
      const trimmedQ = query.q.trim().slice(0, 100);
      const safeRegex = new RegExp(escapeRegexLiteral(trimmedQ), 'i');
      const vRegex = buildVietnameseRegex(trimmedQ);

      const [matchedUsers, matchedCourses] = await Promise.all([
        User.find({ email: { $regex: safeRegex } }).select('_id').limit(200).lean(),
        Course.find({ title: { $regex: vRegex } }).select('_id').limit(200).lean(),
      ]);

      const orConditions: any[] = [
        { orderCode: { $regex: safeRegex } },
        { transactionId: { $regex: safeRegex } },
      ];
      if (matchedUsers.length > 0) {
        orConditions.push({ userId: { $in: matchedUsers.map((u) => u._id) } });
      }
      if (matchedCourses.length > 0) {
        const matchedCourseIds = matchedCourses.map((c) => c._id);
        orConditions.push({ courseId: { $in: matchedCourseIds } });
        orConditions.push({ 'items.courseId': { $in: matchedCourseIds } });
      }
      filter.$or = orConditions;
    }

    const skip = (page - 1) * limit;
    const [summaryAgg, orders] = await Promise.all([
      Order.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            totalAmount: { $sum: { $ifNull: ['$amount', 0] } },
          },
        },
      ]),
      Order.find(filter)
        .populate('userId', 'email profile.firstName profile.lastName')
        .populate('courseId', 'title slug price thumbnail')
        .populate('items.courseId', 'title slug price thumbnail')
        .populate('refundedBy', 'email profile.firstName profile.lastName')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
    ]);

    let finalOrders: any[] = orders;
    const focusId = typeof query?.focusId === 'string' ? query.focusId.trim() : '';
    if (
      page === 1 &&
      focusId &&
      OBJECT_ID_RE.test(focusId) &&
      !orders.some((o: any) => o._id.toString() === focusId)
    ) {
      const focused = await Order.findById(focusId)
        .populate('userId', 'email profile.firstName profile.lastName')
        .populate('courseId', 'title slug price thumbnail')
        .populate('items.courseId', 'title slug price thumbnail')
        .populate('refundedBy', 'email profile.firstName profile.lastName')
        .lean();
      if (focused) {
        finalOrders = [focused, ...orders];
      }
    }

    const totalOrders = summaryAgg[0]?.totalOrders || 0;
    const totalAmount = summaryAgg[0]?.totalAmount || 0;

    return {
      orders: finalOrders,
      summary: {
        totalOrders,
        totalAmount,
      },
      pagination: {
        total: totalOrders,
        page,
        limit,
        totalPages: Math.ceil(totalOrders / limit),
      },
    };
  }

  /**
   * Hoàn tiền đơn hàng (Atomic completed -> refunded)
   * - Hủy Enrollment tương ứng & giảm Course.enrollmentCount an toàn
   * - Cảnh báo nếu ví giảng viên bị âm sau khi hoàn tiền
   * - Gửi thông báo học viên + giảng viên và ghi AuditLog
   */
  static async refundOrder(
    adminUserId: string,
    orderId: string,
    reason: string,
    auditMeta?: AuditRequestMeta
  ) {
    if (!orderId || !OBJECT_ID_RE.test(orderId)) {
      throw Errors.badRequest('Mã đơn hàng không hợp lệ');
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (trimmedReason.length < 3) {
      throw Errors.badRequest('Vui lòng nhập lý do hoàn tiền (tối thiểu 3 ký tự)');
    }

    const order = await Order.findOneAndUpdate(
      { _id: orderId, status: 'completed' },
      {
        $set: {
          status: 'refunded',
          refundReason: trimmedReason,
          refundedAt: new Date(),
          refundedBy: adminUserId,
        },
      },
      { new: true }
    );

    if (!order) {
      const existing = await Order.findById(orderId).select('status').lean();
      if (!existing) throw Errors.notFound('Đơn hàng');
      throw Errors.conflict('Chỉ có thể hoàn tiền cho đơn hàng đang ở trạng thái đã hoàn thành');
    }

    // Hủy quyền học (Enrollment) cho toàn bộ khóa học trong đơn (hỗ trợ cả đơn đa khóa học & đơn cũ)
    const targetCourseIds =
      Array.isArray(order.items) && order.items.length > 0
        ? Array.from(new Set(order.items.map((it) => it.courseId.toString())))
        : [order.courseId.toString()];

    const cancelledCourseIds: string[] = [];
    const affectedCourses: Array<{ _id: any; title: string; instructorId: any }> = [];

    for (const cid of targetCourseIds) {
      const cancelledEnrollment = await Enrollment.findOneAndUpdate(
        {
          userId: order.userId,
          courseId: cid,
          status: { $in: ['active', 'completed'] },
        },
        { $set: { status: 'cancelled' } },
        { new: true }
      );

      const courseDoc = await Course.findById(cid);
      if (courseDoc) {
        affectedCourses.push({
          _id: courseDoc._id,
          title: courseDoc.title,
          instructorId: courseDoc.instructorId,
        });
        if (cancelledEnrollment) {
          cancelledCourseIds.push(cid);
          courseDoc.enrollmentCount = Math.max(0, (courseDoc.enrollmentCount || 0) - 1);
          await courseDoc.save();
        }
      }
    }

    // Kiểm tra cảnh báo vượt số dư ví cho TẤT CẢ Giảng viên bị ảnh hưởng sau hoàn tiền
    let walletOverdrawnWarning = false;
    const uniqueInstructorIds = Array.from(
      new Set(affectedCourses.map((c) => c.instructorId.toString()))
    );

    for (const instId of uniqueInstructorIds) {
      const instructorCourses = await Course.find({ instructorId: instId }).select('_id').lean();
      const instCourseIds = instructorCourses.map((c) => c._id);

      const [activeEnrollments, completedPayouts, wallet] = await Promise.all([
        Enrollment.find({
          courseId: { $in: instCourseIds },
          status: { $in: ['active', 'completed'] },
        })
          .select('price')
          .lean(),
        Payout.find({ instructorId: instId, status: 'completed' }).select('amount').lean(),
        InstructorWallet.findOne({ instructorId: instId }).lean(),
      ]);

      const remainingGross = activeEnrollments.reduce((sum, e) => sum + (e.price || 0), 0);
      const { instructorEarned: newNetEarned } = calculateRevenueSplit(remainingGross);
      const totalPaidOut = completedPayouts.reduce((sum, p) => sum + (p.amount || 0), 0);
      const reservedBalance = wallet?.reservedBalance || 0;

      if (totalPaidOut + reservedBalance > newNetEarned) {
        walletOverdrawnWarning = true;
      }
    }

    // Thông báo cho Học viên & từng Giảng viên bị ảnh hưởng
    const courseSummaryLabel =
      affectedCourses.length > 1
        ? `${affectedCourses.length} khóa học (${affectedCourses.map((c) => c.title).join(', ')})`
        : affectedCourses[0]?.title || 'khóa học';

    await Promise.all([
      NotificationService.createNotification({
        userId: order.userId.toString(),
        title: 'Đơn hàng đã được hoàn tiền',
        message: `Đơn hàng ${order.orderCode || order._id.toString()} cho "${courseSummaryLabel}" đã được hoàn tiền. Lý do: "${trimmedReason}".`,
        type: 'system',
        link: `/my-orders?orderId=${order._id.toString()}`,
      }),
      ...uniqueInstructorIds.map((instId) => {
        const instCourses = affectedCourses.filter((c) => c.instructorId.toString() === instId);
        const instCourseTitles = instCourses.map((c) => c.title).join(', ');
        const firstCourseId = instCourses[0]?._id?.toString();
        return NotificationService.createNotification({
          userId: instId,
          title: 'Thông báo hoàn tiền đơn hàng',
          message: `Một đơn hàng (${order.orderCode || order._id.toString()}) của khóa học "${instCourseTitles}" đã được Ban Quản trị hoàn tiền. Lý do: "${trimmedReason}".`,
          type: 'system',
          link: firstCourseId
            ? `/instructor/revenue?tab=courses&courseId=${firstCourseId}`
            : '/instructor/revenue?tab=courses',
        });
      }),
    ]);

    await AuditLogService.record({
      userId: adminUserId,
      action: AUDIT_ACTIONS.ORDER_REFUND,
      resource: 'order',
      resourceId: order._id.toString(),
      changes: {
        status: { before: 'completed', after: 'refunded' },
        refundReason: { before: null, after: trimmedReason },
        amount: { before: order.amount, after: order.amount },
        cancelledCourseIds: { before: [], after: cancelledCourseIds },
        enrollmentCancelled: { before: false, after: cancelledCourseIds.length > 0 },
        walletOverdrawnWarning: { before: false, after: walletOverdrawnWarning },
      },
      ip: auditMeta?.ip,
      userAgent: auditMeta?.userAgent,
      status: 'success',
    });

    return {
      success: true,
      message: walletOverdrawnWarning
        ? 'Đã hoàn tiền đơn hàng thành công (Lưu ý: số dư ví Giảng viên hiện đang vượt quá doanh thu thực nhận sau hoàn tiền).'
        : 'Đã hoàn tiền đơn hàng và thu hồi quyền truy cập khóa học thành công.',
      order,
      walletOverdrawnWarning,
    };
  }

  // ─── Community Moderation (Reviews) ──────────────────────────────────────────

  /**
   * Admin xóa đánh giá vi phạm & tính lại chính xác rating + ratingCount của khóa học
   */
  static async deleteReview(
    adminUserId: string,
    reviewId: string,
    auditMeta?: AuditRequestMeta
  ) {
    if (!reviewId || !OBJECT_ID_RE.test(reviewId)) {
      throw Errors.badRequest('Mã đánh giá không hợp lệ');
    }

    const review = await Review.findByIdAndDelete(reviewId);
    if (!review) {
      throw Errors.notFound('Đánh giá');
    }

    const statsAgg = await Review.aggregate([
      { $match: { courseId: review.courseId } },
      {
        $group: {
          _id: null,
          avgRating: { $avg: '$rating' },
          count: { $sum: 1 },
        },
      },
    ]);

    const ratingCount = statsAgg[0]?.count || 0;
    const rating = ratingCount > 0 ? Math.round((statsAgg[0].avgRating || 0) * 10) / 10 : 0;

    await Course.findByIdAndUpdate(review.courseId, {
      $set: { rating, ratingCount },
    });

    await AuditLogService.record({
      userId: adminUserId,
      action: AUDIT_ACTIONS.REVIEW_DELETE,
      resource: 'review',
      resourceId: review._id.toString(),
      changes: {
        before: {
          courseId: review.courseId.toString(),
          userId: review.userId.toString(),
          rating: review.rating,
          comment: review.comment,
        },
        after: { courseRating: rating, courseRatingCount: ratingCount },
      },
      ip: auditMeta?.ip,
      userAgent: auditMeta?.userAgent,
      status: 'success',
    });

    return {
      success: true,
      message: 'Đã xóa đánh giá thành công',
      courseStats: { rating, ratingCount },
    };
  }
}
