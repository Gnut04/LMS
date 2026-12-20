import { User } from '../users/user.model';
import { Course } from '../courses/course.model';
import { Category } from '../courses/category.model';
import { Order } from '../orders/order.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { buildVietnameseRegex } from '../../utils/vietnamese';
import { NotificationService } from '../notifications/notification.service';

export class AdminService {
  /**
   * Thống kê tổng quan hệ thống cho Admin kèm lọc và nhóm theo ngày
   */
  static async getSystemStats(queryDate?: string): Promise<any> {
    // 1. Thống kê người dùng
    const [totalUsers, studentsCount, instructorsCount, adminsCount] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'student' }),
      User.countDocuments({ role: 'instructor' }),
      User.countDocuments({ role: { $in: ['admin', 'super_admin'] } }),
    ]);

    // 2. Thống kê khóa học
    const [totalCourses, publishedCoursesCount, draftCoursesCount, pendingCoursesCount, rejectedCoursesCount] = await Promise.all([
      Course.countDocuments(),
      Course.countDocuments({ status: 'published' }),
      Course.countDocuments({ status: 'draft' }),
      Course.countDocuments({ status: 'pending_review' }),
      Course.countDocuments({ status: 'rejected' }),
    ]);

    // 3. Thống kê tất cả đơn hàng completed
    const completedOrders = await Order.find({ status: 'completed' })
      .populate('userId', 'email profile.firstName profile.lastName avatar')
      .populate('courseId', 'title slug price thumbnail')
      .sort({ createdAt: -1 })
      .lean();

    const totalRevenue = completedOrders.reduce((sum, order) => sum + (order.amount || 0), 0);
    const totalEnrollments = await Enrollment.countDocuments({ status: { $in: ['active', 'completed'] } });

    // 4. Nhóm tất cả giao dịch theo ngày (YYYY-MM-DD)
    const groupedByDate: Record<string, { date: string; revenue: number; count: number; orders: any[] }> = {};
    for (const order of completedOrders) {
      const orderDate = new Date(order.createdAt);
      // Format YYYY-MM-DD theo giờ địa phương
      const dateKey = orderDate.toISOString().split('T')[0];
      if (!groupedByDate[dateKey]) {
        groupedByDate[dateKey] = {
          date: dateKey,
          revenue: 0,
          count: 0,
          orders: [],
        };
      }
      groupedByDate[dateKey].revenue += order.amount || 0;
      groupedByDate[dateKey].count += 1;
      groupedByDate[dateKey].orders.push(order);
    }

    const dailyBreakdown = Object.values(groupedByDate).sort((a, b) => b.date.localeCompare(a.date));

    // Lọc theo ngày được chọn nếu có
    let selectedDateStats = null;
    let filteredOrders = completedOrders;

    if (queryDate && queryDate.trim()) {
      const trimmedDate = queryDate.trim();
      if (groupedByDate[trimmedDate]) {
        selectedDateStats = {
          date: trimmedDate,
          revenue: groupedByDate[trimmedDate].revenue,
          count: groupedByDate[trimmedDate].count,
        };
        filteredOrders = groupedByDate[trimmedDate].orders;
      } else {
        selectedDateStats = {
          date: trimmedDate,
          revenue: 0,
          count: 0,
        };
        filteredOrders = [];
      }
    }

    // 5. Thống kê danh mục khóa học
    const categories = await Category.find().lean();
    const categoriesStats = await Promise.all(
      categories.map(async (cat) => {
        const count = await Course.countDocuments({ categoryId: cat._id });
        return {
          ...cat,
          courseCount: count,
        };
      })
    );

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
      },
      selectedDateStats,
      dailyBreakdown,
      filteredOrders,
      recentOrders: completedOrders.slice(0, 10),
      categoriesStats,
    };
  }

  /**
   * Lấy danh sách khóa học cho Admin kèm tìm kiếm và lọc trạng thái
   */
  static async getAllCourses(query: any) {
    const { q, status, categoryId, page = 1, limit = 15 } = query;
    const filter: any = {};

    if (q && q.trim()) {
      const vRegex = buildVietnameseRegex(q);
      filter.title = { $regex: vRegex };
    }

    if (status && status !== 'all') {
      filter.status = status;
    }

    if (categoryId && categoryId !== 'all') {
      filter.categoryId = categoryId;
    }

    const skip = (Number(page) - 1) * Number(limit);
    const total = await Course.countDocuments(filter);

    const [courses, pendingCount] = await Promise.all([
      Course.find(filter)
        .populate('instructorId', 'email profile.firstName profile.lastName avatar')
        .populate('categoryId', 'name slug')
        .sort({ updatedAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      Course.countDocuments({ status: 'pending_review' }),
    ]);

    return {
      courses,
      pendingCount,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(total / Number(limit)),
      },
    };
  }

  /**
   * Phê duyệt khóa học (Pending -> Published)
   */
  static async approveCourse(_adminUserId: string, courseId: string) {
    const course = await Course.findById(courseId);
    if (!course) throw new Error('Khóa học không tồn tại');

    course.status = 'published';
    course.publishedAt = new Date();
    course.rejectionReason = undefined;
    await course.save();

    // Gửi thông báo cho Giảng viên
    await NotificationService.createNotification({
      userId: course.instructorId.toString(),
      title: 'Khóa học đã được phê duyệt!',
      message: `Khóa học "${course.title}" của bạn đã được Ban Quản trị phê duyệt và chính thức xuất bản.`,
      type: 'course_approved',
      link: `/courses/${course.slug}`,
    });

    return {
      success: true,
      message: `Đã phê duyệt và xuất bản khóa học "${course.title}"`,
      course,
    };
  }

  /**
   * Từ chối phê duyệt khóa học (Pending -> Rejected)
   */
  static async rejectCourse(_adminUserId: string, courseId: string, reason: string) {
    if (!reason || !reason.trim()) {
      throw new Error('Vui lòng cung cấp lý do từ chối để giảng viên có thể hoàn thiện khóa học');
    }

    const course = await Course.findById(courseId);
    if (!course) throw new Error('Khóa học không tồn tại');

    course.status = 'rejected';
    course.rejectionReason = reason.trim();
    await course.save();

    // Gửi thông báo cho Giảng viên
    await NotificationService.createNotification({
      userId: course.instructorId.toString(),
      title: 'Khóa học cần chỉnh sửa thêm',
      message: `Khóa học "${course.title}" bị từ chối phê duyệt. Lý do: "${reason.trim()}". Vui lòng chỉnh sửa lại giáo trình.`,
      type: 'course_rejected',
      link: `/instructor/courses/${course._id}/edit`,
    });

    return {
      success: true,
      message: `Đã từ chối phê duyệt khóa học "${course.title}"`,
      course,
    };
  }

  /**
   * Gỡ xuất bản khóa học (Published -> Draft)
   */
  static async unpublishCourse(_adminUserId: string, courseId: string) {
    const course = await Course.findById(courseId);
    if (!course) throw new Error('Khóa học không tồn tại');

    course.status = 'draft';
    await course.save();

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
    const category = await Category.findById(categoryId).lean();
    if (!category) throw new Error('Danh mục không tồn tại');

    const courses = await Course.find({ categoryId })
      .populate('instructorId', 'email profile.firstName profile.lastName avatar')
      .sort({ createdAt: -1 })
      .lean();

    return {
      category,
      courses,
      totalCourses: courses.length,
    };
  }

  /**
   * Lấy danh sách tất cả người dùng kèm tìm kiếm, lọc và phân trang
   */
  static async getAllUsers(query: any) {
    const { q, role, status, page = 1, limit = 15 } = query;
    const filter: any = {};

    if (q && q.trim()) {
      const vRegex = buildVietnameseRegex(q);
      filter.$or = [
        { email: { $regex: q.trim(), $options: 'i' } },
        { 'profile.firstName': { $regex: vRegex } },
        { 'profile.lastName': { $regex: vRegex } },
      ];
    }

    if (role && role !== 'all') {
      filter.role = role;
    }

    if (status && status !== 'all') {
      filter.status = status;
    }

    const skip = (Number(page) - 1) * Number(limit);
    const total = await User.countDocuments(filter);
    const users = await User.find(filter)
      .select('-passwordHash')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit))
      .lean();

    return {
      users,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(total / Number(limit)),
      },
    };
  }

  /**
   * Đổi vai trò người dùng (Student <-> Instructor <-> Admin)
   */
  static async updateUserRole(adminUserId: string, targetUserId: string, newRole: string) {
    if (!['student', 'instructor', 'admin'].includes(newRole)) {
      throw new Error('Vai trò không hợp lệ');
    }

    const currentAdmin = await User.findById(adminUserId);
    if (!currentAdmin) throw new Error('Không có quyền thực hiện thao tác');
    const isSuperAdmin = currentAdmin.role === 'super_admin';

    const targetUser = await User.findById(targetUserId);
    if (!targetUser) throw new Error('Không tìm thấy người dùng');

    if (targetUser.role === 'super_admin') {
      throw new Error('Không thể thay đổi vai trò của Quản trị viên cấp cao');
    }

    // Admin thường không thể thay đổi vai trò của Admin khác
    if (targetUser.role === 'admin' && !isSuperAdmin) {
      throw new Error('Chỉ Quản trị viên cấp cao (Super Admin) mới có quyền thay đổi vai trò của Quản trị viên khác');
    }

    // Admin thường không thể tự ý cấp quyền Admin cho người khác
    if (newRole === 'admin' && !isSuperAdmin) {
      throw new Error('Chỉ Quản trị viên cấp cao (Super Admin) mới có quyền cấp quyền Quản trị viên');
    }

    if (targetUser._id.toString() === adminUserId && newRole !== 'admin') {
      throw new Error('Bạn không thể tự hạ quyền của chính mình');
    }

    if (newRole === 'instructor') {
      targetUser.role = 'instructor';
      targetUser.instructorStatus = 'approved';
    } else if (newRole === 'student') {
      targetUser.role = 'student';
      if (targetUser.instructorStatus === 'approved') {
        targetUser.instructorStatus = 'none';
      }
    } else {
      targetUser.role = newRole as any;
    }

    await targetUser.save();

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
   * Khóa / Mở khóa tài khoản người dùng
   */
  static async toggleUserBan(adminUserId: string, targetUserId: string, isBanned: boolean) {
    const currentAdmin = await User.findById(adminUserId);
    if (!currentAdmin) throw new Error('Không có quyền thực hiện thao tác');
    const isSuperAdmin = currentAdmin.role === 'super_admin';

    const targetUser = await User.findById(targetUserId);
    if (!targetUser) throw new Error('Không tìm thấy người dùng');

    if (targetUser.role === 'super_admin') {
      throw new Error('Không thể khóa tài khoản của Quản trị viên cấp cao');
    }

    // Admin thường không thể khóa/mở khóa Admin khác
    if (targetUser.role === 'admin' && !isSuperAdmin) {
      throw new Error('Chỉ Quản trị viên cấp cao (Super Admin) mới có quyền khóa/mở khóa tài khoản của Quản trị viên khác');
    }

    if (targetUser._id.toString() === adminUserId) {
      throw new Error('Bạn không thể tự khóa tài khoản của chính mình');
    }

    targetUser.status = isBanned ? 'banned' : 'active';
    await targetUser.save();

    if (isBanned) {
      const { AuthService } = await import('../auth/auth.service');
      await AuthService.revokeAllUserSessions(targetUser._id.toString(), 'admin_ban');
    }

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
   * Tạo danh mục khóa học mới
   */
  static async createCategory(data: { name: string; slug?: string; description?: string; icon?: string }) {
    const { name, description, icon } = data;
    if (!name || !name.trim()) throw new Error('Tên danh mục không được để trống');

    const slug = data.slug?.trim() || name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
    const existing = await Category.findOne({ slug });
    if (existing) throw new Error('Danh mục với đường dẫn (slug) này đã tồn tại');

    const category = await Category.create({
      name: name.trim(),
      slug,
      description: description?.trim() || '',
      icon: icon?.trim() || 'BookOpen',
    });

    return category;
  }

  /**
   * Cập nhật danh mục khóa học
   */
  static async updateCategory(categoryId: string, data: any) {
    const { name, slug, description, icon } = data;
    const category = await Category.findById(categoryId);
    if (!category) throw new Error('Danh mục không tồn tại');

    if (name) category.name = name.trim();
    if (slug) category.slug = slug.trim();
    if (description !== undefined) category.description = description.trim();
    if (icon !== undefined) category.icon = icon.trim();

    await category.save();
    return category;
  }

  /**
   * Xóa danh mục khóa học
   */
  static async deleteCategory(categoryId: string) {
    const courseCount = await Course.countDocuments({ categoryId });
    if (courseCount > 0) {
      throw new Error(`Không thể xóa danh mục này vì đang có ${courseCount} khóa học liên quan`);
    }

    await Category.findByIdAndDelete(categoryId);
    return { success: true, message: 'Đã xóa danh mục thành công' };
  }

  // ─── Instructor Approval ──────────────────────────────────────────────────────

  /**
   * Lấy danh sách yêu cầu đăng ký Giảng viên đang chờ duyệt
   */
  static async getInstructorRequests(query: any) {
    const { status = 'pending', page = 1, limit = 15 } = query;

    const validStatuses = ['pending', 'approved', 'rejected'];
    const filter: any = {
      instructorStatus: validStatuses.includes(status) ? status : 'pending',
    };

    const skip = (Number(page) - 1) * Number(limit);
    const total = await User.countDocuments(filter);
    const users = await User.find(filter)
      .select('email profile instructorStatus instructorRejectionReason createdAt role status')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit))
      .lean();

    return {
      users,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(total / Number(limit)),
      },
    };
  }

  /**
   * Phê duyệt yêu cầu đăng ký Giảng viên (set role instructor + instructorStatus approved)
   */
  static async approveInstructor(adminUserId: string, targetUserId: string) {
    const targetUser = await User.findById(targetUserId);
    if (!targetUser) throw new Error('Không tìm thấy người dùng');

    if (targetUser.instructorStatus !== 'pending') {
      throw new Error('Yêu cầu này không ở trạng thái chờ duyệt');
    }

    targetUser.role = 'instructor';
    targetUser.instructorStatus = 'approved';
    targetUser.instructorRejectionReason = null;
    await targetUser.save();

    // Gửi thông báo trong hệ thống
    await NotificationService.createNotification({
      userId: targetUser._id.toString(),
      title: 'Yêu cầu Giảng viên đã được phê duyệt!',
      message: 'Chúc mừng! Tài khoản Giảng viên của bạn đã được Ban Quản trị phê duyệt. Bạn có thể bắt đầu tạo khóa học ngay hôm nay.',
      type: 'system',
      link: '/instructor/courses',
    });

    // Gửi email thông báo
    const { EmailService } = await import('../../services/email.service');
    const displayName = targetUser.fullName || targetUser.email;
    await EmailService.sendInstructorApprovalEmail(targetUser.email, displayName, true);

    return {
      success: true,
      message: `Đã phê duyệt tài khoản Giảng viên cho ${targetUser.email}`,
    };
  }

  /**
   * Từ chối yêu cầu đăng ký Giảng viên
   */
  static async rejectInstructor(adminUserId: string, targetUserId: string, reason?: string) {
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason) {
      const { Errors } = await import('../../common/errors/AppError');
      throw Errors.badRequest('Vui lòng nhập lý do từ chối yêu cầu đăng ký Giảng viên.');
    }

    const targetUser = await User.findById(targetUserId);
    if (!targetUser) {
      const { Errors } = await import('../../common/errors/AppError');
      throw Errors.notFound('Không tìm thấy người dùng');
    }

    if (targetUser.instructorStatus !== 'pending') {
      const { Errors } = await import('../../common/errors/AppError');
      throw Errors.badRequest('Yêu cầu này không ở trạng thái chờ duyệt');
    }

    targetUser.instructorStatus = 'rejected';
    targetUser.instructorRejectionReason = trimmedReason;
    // Giữ role student, không thay đổi
    await targetUser.save();

    // Gửi thông báo trong hệ thống
    await NotificationService.createNotification({
      userId: targetUser._id.toString(),
      title: 'Yêu cầu Giảng viên chưa được phê duyệt',
      message: `Yêu cầu đăng ký Giảng viên của bạn chưa được phê duyệt. Lý do: "${trimmedReason}".`,
      type: 'system',
      link: '/profile',
    });

    // Gửi email thông báo
    const { EmailService } = await import('../../services/email.service');
    const displayName = targetUser.fullName || targetUser.email;
    await EmailService.sendInstructorApprovalEmail(targetUser.email, displayName, false, trimmedReason);

    return {
      success: true,
      message: `Đã từ chối yêu cầu Giảng viên của ${targetUser.email}`,
    };
  }
}
