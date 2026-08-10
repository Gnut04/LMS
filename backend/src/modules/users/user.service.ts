/**
 * backend/src/modules/users/user.service.ts
 *
 * Dịch vụ quản lý hồ sơ người dùng & Thiết lập bảo mật tài khoản.
 */

import bcrypt from 'bcryptjs';
import { User, IUserProfile } from './user.model';
import { Enrollment } from '../enrollments/enrollment.model';
import { Course } from '../courses/course.model';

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
      throw new Error('Người dùng không tồn tại');
    }

    if (user.status === 'banned') {
      throw new Error('Tài khoản của bạn đã bị khóa bởi Quản trị viên');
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
    if (!user) throw new Error('Người dùng không tồn tại');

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
   * Đổi mật khẩu tài khoản
   */
  static async changePassword(userId: string, data: ChangePasswordDTO) {
    const { currentPassword, newPassword } = data;

    if (!currentPassword || !newPassword) {
      throw new Error('Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới');
    }

    if (newPassword.length < 6) {
      throw new Error('Mật khẩu mới phải có độ dài tối thiểu 6 ký tự');
    }

    // Lấy user kèm passwordHash
    const user = await User.findById(userId).select('+passwordHash');
    if (!user) throw new Error('Người dùng không tồn tại');

    // Xác thực mật khẩu cũ
    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isMatch) {
      throw new Error('Mật khẩu hiện tại không chính xác');
    }

    // Không cho phép trùng mật khẩu cũ
    const isSameAsOld = await bcrypt.compare(newPassword, user.passwordHash);
    if (isSameAsOld) {
      throw new Error('Mật khẩu mới không được trùng với mật khẩu hiện tại');
    }

    // Hash mật khẩu mới
    const salt = await bcrypt.genSalt(10);
    user.passwordHash = await bcrypt.hash(newPassword, salt);
    await user.save();

    return {
      success: true,
      message: 'Đổi mật khẩu thành công. Vui lòng sử dụng mật khẩu mới cho các lần đăng nhập tiếp theo.',
    };
  }

  /**
   * Lấy thông tin hồ sơ công khai của một người dùng (Giảng viên / Học viên)
   * Tuyệt đối không trả về: password, email, phone, dateOfBirth, revenue
   */
  static async getPublicProfile(targetUserId: string) {
    const user = await User.findById(targetUserId);
    if (!user) {
      throw new Error('Người dùng không tồn tại');
    }

    if (user.status === 'banned') {
      throw new Error('Tài khoản này hiện đang bị tạm khóa');
    }

    const isInstructor = user.role === 'instructor' || user.role === 'admin' || (user.role as string) === 'super_admin';

    let instructorData: any = null;
    let studentData: any = null;

    if (isInstructor) {
      // Lấy danh sách các khóa học đã xuất bản của giảng viên này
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
        : 5.0;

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
        email: isInstructor ? user.email : undefined, // Công khai email liên hệ đối với Giảng viên
        profile: {
          firstName: user.profile?.firstName || '',
          lastName: user.profile?.lastName || '',
          avatar: user.profile?.avatar || null,
          bio: user.profile?.bio || '',
          gender: user.profile?.gender || null,
          phone: user.profile?.phone || null,
          dateOfBirth: user.profile?.dateOfBirth || null,
        },
        createdAt: user.createdAt,
      },
      instructorData,
      studentData,
    };
  }
}
