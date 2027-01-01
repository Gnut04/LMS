/**
 * backend/src/modules/users/user.service.ts
 *
 * Dịch vụ quản lý hồ sơ người dùng & Thiết lập bảo mật tài khoản.
 */

import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User, IUserProfile } from './user.model';
import { RefreshToken } from '../auth/refreshToken.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { Course } from '../courses/course.model';
import { NotificationService } from '../notifications/notification.service';
import { AppError, Errors } from '../../common/errors/AppError';
import { buildVietnameseRegex } from '../../utils/vietnamese';
import { isValidPasswordPolicy, PASSWORD_POLICY_MESSAGE } from '../../utils/passwordPolicy';

export interface UpdateProfileDTO {
  firstName?: string;
  lastName?: string;
  avatar?: string;
  bio?: string;
  phone?: string;
  dateOfBirth?: Date | string;
  gender?: 'male' | 'female' | 'other';
}

export interface ChangePasswordDTO {
  currentPassword: string;
  newPassword: string;
}

export class UserService {
  /**
   * Lấy thông tin hồ sơ chi tiết của người dùng hiện tại kèm số liệu thống kê
   */
  static async getMyProfile(userId: string) {
    const user = await User.findById(userId).select('+createdAt +updatedAt');
    if (!user) {
      throw Errors.notFound('Người dùng');
    }

    if (user.status === 'banned') {
      throw Errors.accountBanned('Tài khoản của bạn đã bị khóa bởi Quản trị viên');
    }
    if (user.deletedAt != null || user.status !== 'active') {
      throw new AppError(
        'Tài khoản của bạn hiện không hoạt động hoặc đã bị vô hiệu hóa',
        403,
        'ACCOUNT_INACTIVE'
      );
    }

    // Thống kê hoạt động
    const [enrolledCount, completedCoursesCount, createdCoursesCount] = await Promise.all([
      Enrollment.countDocuments({ userId, status: { $in: ['active', 'completed'] } }),
      Enrollment.countDocuments({ userId, status: 'completed' }),
      user.role === 'instructor' || user.role === 'admin' || (user.role as string) === 'super_admin'
        ? Course.countDocuments({ instructorId: userId })
        : Promise.resolve(0),
    ]);

    return {
      user: {
        id: user._id,
        email: user.email,
        role: user.role,
        instructorStatus: user.instructorStatus || 'none',
        instructorRejectionReason: user.instructorRejectionReason || null,
        status: user.status,
        emailVerified: user.emailVerified,
        fullName: user.fullName || `${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim() || user.email.split('@')[0],
        profile: {
          firstName: user.profile?.firstName || '',
          lastName: user.profile?.lastName || '',
          avatar: user.profile?.avatar || null,
          bio: user.profile?.bio || '',
          phone: user.profile?.phone || '',
          dateOfBirth: user.profile?.dateOfBirth || null,
          gender: user.profile?.gender || null,
        },
        createdAt: user.createdAt,
      },
      stats: {
        enrolledCount,
        completedCoursesCount,
        createdCoursesCount,
      },
    };
  }

  /**
   * Cập nhật thông tin hồ sơ cá nhân
   */
  static async updateProfile(userId: string, data: UpdateProfileDTO) {
    const user = await User.findById(userId);
    if (!user) throw Errors.notFound('Người dùng');

    if (!user.profile) {
      user.profile = {
        firstName: '',
        lastName: '',
      };
    }

    if (data.firstName !== undefined) user.profile.firstName = data.firstName.trim();
    if (data.lastName !== undefined) user.profile.lastName = data.lastName.trim();
    if (data.avatar !== undefined) user.profile.avatar = data.avatar?.trim() || undefined;
    if (data.bio !== undefined) user.profile.bio = data.bio?.trim() || undefined;
    if (data.phone !== undefined) user.profile.phone = data.phone?.trim() || undefined;
    if (data.gender !== undefined) user.profile.gender = data.gender || undefined;
    if (data.dateOfBirth !== undefined) {
      user.profile.dateOfBirth = data.dateOfBirth ? new Date(data.dateOfBirth) : undefined;
    }

    await user.save();

    return {
      id: user._id,
      email: user.email,
      role: user.role,
      fullName: user.fullName || `${user.profile.firstName} ${user.profile.lastName}`.trim() || user.email.split('@')[0],
      profile: user.profile,
    };
  }

  /**
   * Đổi mật khẩu tài khoản & thu hồi toàn bộ phiên đăng nhập trên các thiết bị khác
   */
  static async changePassword(
    userId: string,
    data: ChangePasswordDTO,
    currentSessionId?: string
  ) {
    const { currentPassword, newPassword } = data || ({} as ChangePasswordDTO);

    if (!currentPassword || !newPassword) {
      throw Errors.badRequest('Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới');
    }

    if (!isValidPasswordPolicy(newPassword)) {
      throw Errors.badRequest(PASSWORD_POLICY_MESSAGE);
    }

    // Lấy user kèm passwordHash
    const user = await User.findById(userId).select('+passwordHash');
    if (!user) throw Errors.notFound('Người dùng');

    // Xác thực mật khẩu cũ
    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isMatch) {
      throw Errors.badRequest('Mật khẩu hiện tại không chính xác');
    }

    // Không cho phép trùng mật khẩu cũ
    const isSameAsOld = await bcrypt.compare(newPassword, user.passwordHash);
    if (isSameAsOld) {
      throw Errors.badRequest('Mật khẩu mới không được trùng với mật khẩu hiện tại');
    }

    // Hash mật khẩu mới
    const salt = await bcrypt.genSalt(10);
    user.passwordHash = await bcrypt.hash(newPassword, salt);
    await user.save();

    // Thu hồi toàn bộ phiên trên các thiết bị khác (giữ nguyên phiên hiện tại nếu hợp lệ)
    const revokeFilter: Record<string, any> = {
      userId: user._id,
      isRevoked: false,
    };
    if (currentSessionId && mongoose.Types.ObjectId.isValid(currentSessionId)) {
      revokeFilter._id = { $ne: new mongoose.Types.ObjectId(currentSessionId) };
    }

    await RefreshToken.updateMany(revokeFilter, {
      $set: {
        isRevoked: true,
        revokedAt: new Date(),
        revokedReason: 'password_changed',
      },
    });

    return {
      success: true,
      message: 'Đổi mật khẩu thành công. Các phiên đăng nhập trên thiết bị khác đã được thu hồi.',
    };
  }

  /**
   * Lấy thông tin hồ sơ công khai của một người dùng (Giảng viên / Học viên)
   * Tuyệt đối không trả về: password, email, phone, dateOfBirth, revenue
   */
  static async getPublicProfile(targetUserId: string) {
    if (!targetUserId || !mongoose.Types.ObjectId.isValid(targetUserId)) {
      throw Errors.notFound('Người dùng');
    }

    const user = await User.findById(targetUserId);
    if (!user) {
      throw Errors.notFound('Người dùng');
    }

    if (user.status === 'banned') {
      throw Errors.forbidden('Tài khoản này hiện đang bị tạm khóa');
    }

    const isPublicContactInstructor = user.role === 'instructor';
    const canHavePublishedCourses =
      user.role === 'instructor' ||
      user.role === 'admin' ||
      (user.role as string) === 'super_admin';

    let instructorData: any = null;
    let studentData: any = null;

    if (canHavePublishedCourses) {
      // Lấy danh sách các khóa học đã xuất bản của giảng viên/quản trị viên này
      const publishedCourses = await Course.find({
        instructorId: user._id,
        status: 'published',
      })
        .select('title slug thumbnail price isFree level categoryId rating ratingCount enrollmentCount')
        .populate('categoryId', 'name slug')
        .sort({ createdAt: -1 });

      const totalStudents = publishedCourses.reduce((sum, c: any) => sum + (c.enrollmentCount || 0), 0);
      const coursesWithRating = publishedCourses.filter((c: any) => (c.ratingCount || 0) > 0);
      const averageRating = coursesWithRating.length > 0
        ? Number((coursesWithRating.reduce((sum, c: any) => sum + (c.rating || 0), 0) / coursesWithRating.length).toFixed(1))
        : 0;

      instructorData = {
        courses: publishedCourses,
        totalCourses: publishedCourses.length,
        totalStudents,
        averageRating,
      };
    } else {
      // Học viên: Lấy số khóa học đã hoàn thành
      const completedCount = await Enrollment.countDocuments({ userId: user._id, status: 'completed' });

      studentData = {
        completedCoursesCount: completedCount,
      };
    }

    return {
      user: {
        id: user._id,
        role: user.role,
        fullName: user.fullName || `${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim() || 'Người dùng LMS',
        // Chỉ công khai email & SĐT liên hệ cho role='instructor'; tuyệt đối ẩn với admin/super_admin/student và ẩn dateOfBirth cho mọi vai trò
        email: isPublicContactInstructor ? user.email : undefined,
        profile: {
          firstName: user.profile?.firstName || '',
          lastName: user.profile?.lastName || '',
          avatar: user.profile?.avatar || null,
          bio: user.profile?.bio || '',
          gender: user.profile?.gender || null,
          phone: isPublicContactInstructor ? (user.profile?.phone || null) : null,
        },
        createdAt: user.createdAt,
      },
      instructorData,
      studentData,
    };
  }

  /**
   * Đăng ký hoặc gửi duyệt lại hồ sơ trở thành Giảng viên (không tự nâng role)
   */
  static async applyInstructor(userId: string, data: { bio?: string; phone?: string }) {
    const user = await User.findById(userId);
    if (!user) {
      throw Errors.notFound('Người dùng');
    }

    if (user.status === 'banned') {
      throw Errors.accountBanned('Tài khoản của bạn đã bị khóa bởi Quản trị viên.');
    }

    if (user.role === 'admin' || (user.role as string) === 'super_admin') {
      throw Errors.badRequest('Tài khoản Quản trị viên không cần đăng ký làm Giảng viên.');
    }

    if (user.role === 'instructor' || user.instructorStatus === 'approved') {
      throw Errors.badRequest('Tài khoản của bạn đã được phê duyệt là Giảng viên.');
    }

    if (user.instructorStatus === 'pending') {
      throw Errors.conflict('Hồ sơ Giảng viên của bạn đang trong trạng thái chờ Ban Quản trị xét duyệt.');
    }

    if (!user.profile) {
      user.profile = { firstName: '', lastName: '' };
    }

    if (typeof data.bio === 'string' && data.bio.trim()) {
      user.profile.bio = data.bio.trim().slice(0, 500);
    }
    if (typeof data.phone === 'string' && data.phone.trim()) {
      user.profile.phone = data.phone.trim().slice(0, 30);
    }

    // Tuyệt đối KHÔNG tự nâng role lên 'instructor'; chỉ chuyển instructorStatus -> 'pending'
    user.instructorStatus = 'pending';
    user.instructorRejectionReason = null;
    await user.save();

    const displayName =
      user.fullName ||
      `${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim() ||
      user.email;

    await NotificationService.notifyAdmins(
      'Hồ sơ đăng ký Giảng viên mới',
      `Người dùng ${displayName} (${user.email}) vừa gửi hồ sơ xét duyệt Giảng viên.`,
      'system',
      `/admin/instructor-requests?userId=${user._id.toString()}`
    );

    return {
      id: user._id,
      email: user.email,
      role: user.role,
      instructorStatus: user.instructorStatus,
      instructorRejectionReason: null,
      profile: {
        firstName: user.profile?.firstName || '',
        lastName: user.profile?.lastName || '',
        avatar: user.profile?.avatar || null,
        bio: user.profile?.bio || '',
        phone: user.profile?.phone || '',
      },
    };
  }

  /**
   * Tìm kiếm Giảng viên công khai qua MongoDB Aggregation Pipeline (chính xác sort + pagination, không lộ PII)
   */
  static async searchInstructors(query: any) {
    const rawQ = typeof query?.q === 'string' ? query.q.trim() : '';
    const page = Math.max(1, Math.floor(Number(query?.page)) || 1);
    const limit = Math.min(30, Math.max(1, Math.floor(Number(query?.limit)) || 12));
    const sortKey = typeof query?.sort === 'string' ? query.sort : 'popular';
    const skip = (page - 1) * limit;

    const pipeline: any[] = [
      {
        $match: {
          role: 'instructor',
          status: 'active',
          instructorStatus: { $nin: ['pending', 'rejected'] },
          deletedAt: null,
        },
      },
      {
        $addFields: {
          fullName: {
            $trim: {
              input: {
                $concat: [
                  { $ifNull: ['$profile.firstName', ''] },
                  ' ',
                  { $ifNull: ['$profile.lastName', ''] },
                ],
              },
            },
          },
          reverseFullName: {
            $trim: {
              input: {
                $concat: [
                  { $ifNull: ['$profile.lastName', ''] },
                  ' ',
                  { $ifNull: ['$profile.firstName', ''] },
                ],
              },
            },
          },
        },
      },
    ];

    if (rawQ) {
      const vRegex = buildVietnameseRegex(rawQ);
      pipeline.push({
        $match: {
          $or: [
            { fullName: { $regex: vRegex } },
            { reverseFullName: { $regex: vRegex } },
            { 'profile.firstName': { $regex: vRegex } },
            { 'profile.lastName': { $regex: vRegex } },
            { 'profile.bio': { $regex: vRegex } },
          ],
        },
      });
    }

    pipeline.push(
      {
        $lookup: {
          from: 'courses',
          let: { instId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ['$instructorId', '$$instId'] },
                status: 'published',
              },
            },
            {
              $project: {
                enrollmentCount: { $ifNull: ['$enrollmentCount', 0] },
                rating: { $ifNull: ['$rating', 0] },
                ratingCount: { $ifNull: ['$ratingCount', 0] },
              },
            },
          ],
          as: 'publishedCourses',
        },
      },
      {
        $addFields: {
          publishedCoursesCount: { $size: '$publishedCourses' },
          totalStudents: { $sum: '$publishedCourses.enrollmentCount' },
          totalRatings: { $sum: '$publishedCourses.ratingCount' },
          ratedCourses: {
            $filter: {
              input: '$publishedCourses',
              as: 'c',
              cond: { $gt: ['$$c.ratingCount', 0] },
            },
          },
        },
      },
      {
        $addFields: {
          averageRating: {
            $cond: [
              { $gt: [{ $size: '$ratedCourses' }, 0] },
              { $round: [{ $avg: '$ratedCourses.rating' }, 1] },
              0,
            ],
          },
        },
      }
    );

    let sortStage: Record<string, 1 | -1> = {
      totalStudents: -1,
      publishedCoursesCount: -1,
      createdAt: -1,
    };
    if (sortKey === 'rating') {
      sortStage = { averageRating: -1, totalRatings: -1, totalStudents: -1 };
    } else if (sortKey === 'courses') {
      sortStage = { publishedCoursesCount: -1, totalStudents: -1, createdAt: -1 };
    }

    pipeline.push(
      { $sort: sortStage },
      {
        $facet: {
          items: [
            { $skip: skip },
            { $limit: limit },
            {
              $project: {
                _id: 0,
                id: { $toString: '$_id' },
                fullName: 1,
                profile: {
                  firstName: { $ifNull: ['$profile.firstName', ''] },
                  lastName: { $ifNull: ['$profile.lastName', ''] },
                  avatar: { $ifNull: ['$profile.avatar', null] },
                  bio: { $ifNull: ['$profile.bio', ''] },
                },
                publishedCoursesCount: 1,
                totalStudents: 1,
                totalRatings: 1,
                averageRating: 1,
              },
            },
          ],
          meta: [{ $count: 'total' }],
        },
      }
    );

    const aggResult = await User.aggregate(pipeline);
    const instructors = aggResult[0]?.items || [];
    const total = aggResult[0]?.meta?.[0]?.total || 0;

    return {
      instructors,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
