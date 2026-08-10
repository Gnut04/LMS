/**
 * backend/src/modules/auth/auth.service.ts
 */

import crypto from 'crypto';
import { User } from '../users/user.model';
import { RefreshToken } from './refreshToken.model';
import { hashPassword, comparePassword } from '../../utils/hash';
import { generateAccessToken, generateRefreshToken } from '../../utils/jwt';
import { Errors } from '../../common/errors/AppError';
import { EmailService } from '../../services/email.service';

export class AuthService {
  /**
   * Đăng ký tài khoản mới (Học viên hoặc Giảng viên)
   * Tự động sinh mã OTP 6 số và gửi email xác thực
   */
  static async register(data: {
    email: string;
    password: string;
    fullName?: string;
    firstName?: string;
    lastName?: string;
    role?: 'student' | 'instructor';
  }) {
    const { email, password } = data;

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      throw Errors.conflict('Email đã được sử dụng bởi một tài khoản khác.');
    }

    // Role validation: Cho phép student hoặc instructor (chặn admin)
    // Nếu đăng ký là instructor → set role student + instructorStatus pending (chờ Admin duyệt)
    let assignedRole: 'student' | 'instructor' = 'student';
    let instructorStatus: 'none' | 'pending' = 'none';
    if (data.role === 'instructor') {
      assignedRole = 'student'; // Giữ student cho đến khi Admin duyệt
      instructorStatus = 'pending';
    } else if (data.role && data.role !== 'student') {
      throw Errors.badRequest('Vai trò không hợp lệ khi đăng ký.');
    }

    const passwordHash = await hashPassword(password);

    // Tách họ và tên
    let firstName = data.firstName?.trim() || '';
    let lastName = data.lastName?.trim() || '';
    if (!firstName && data.fullName) {
      const names = data.fullName.trim().split(' ');
      firstName = names[0];
      lastName = names.slice(1).join(' ') || '';
    }

    // Sinh mã OTP 6 chữ số
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpires = new Date(Date.now() + 15 * 60 * 1000); // 15 phút

    const user = await User.create({
      email,
      passwordHash,
      role: assignedRole,
      instructorStatus,
      status: 'active',
      emailVerified: false,
      emailVerificationToken: otp,
      emailVerificationExpires: otpExpires,
      profile: {
        firstName: firstName || 'Người dùng',
        lastName: lastName || 'LMS',
      },
    });

    // Gửi email xác thực OTP
    const displayName = [firstName, lastName].filter(Boolean).join(' ') || email;
    await EmailService.sendVerificationEmail(email, otp, displayName);

    // Nếu đăng ký là giảng viên → gửi thêm email thông báo đang chờ Admin duyệt
    if (instructorStatus === 'pending') {
      await EmailService.sendInstructorPendingEmail(email, displayName);
    }

    return {
      user,
      otp, // Dành cho logging/testing nếu cần
      pendingInstructor: instructorStatus === 'pending', // Flag để frontend hiển thị thông báo
    };
  }

  /**
   * Xác thực tài khoản bằng mã OTP
   */
  static async verifyEmail(email: string, otp: string) {
    const user = await User.findOne({ email }).select('+emailVerificationToken +emailVerificationExpires');
    if (!user) {
      throw Errors.notFound('Không tìm thấy tài khoản với email này.');
    }

    if (user.emailVerified) {
      return { success: true, message: 'Email đã được xác thực trước đó.' };
    }

    if (
      !user.emailVerificationToken ||
      user.emailVerificationToken !== otp ||
      !user.emailVerificationExpires ||
      user.emailVerificationExpires < new Date()
    ) {
      throw Errors.badRequest('Mã OTP xác thực không chính xác hoặc đã hết hạn (15 phút).');
    }

    user.emailVerified = true;
    user.status = 'active';
    user.emailVerificationToken = undefined;
    user.emailVerificationExpires = undefined;
    await user.save();

    return { success: true, message: 'Xác thực email thành công! Bạn có thể đăng nhập ngay.' };
  }

  /**
   * Gửi lại mã OTP xác thực email
   */
  static async resendVerificationOtp(email: string) {
    const user = await User.findOne({ email }).select('+emailVerificationToken +emailVerificationExpires');
    if (!user) {
      throw Errors.notFound('Không tìm thấy tài khoản với email này.');
    }

    if (user.emailVerified) {
      return { success: true, message: 'Tài khoản này đã được xác thực email trước đó.' };
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    user.emailVerificationToken = otp;
    user.emailVerificationExpires = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    const displayName = user.fullName || email;
    await EmailService.sendVerificationEmail(email, otp, displayName);

    return { success: true, message: 'Đã gửi lại mã xác thực OTP vào email của bạn.', otp };
  }

  /**
   * Yêu cầu khôi phục mật khẩu (Gửi mã OTP qua email)
   */
  static async forgotPassword(email: string) {
    const user = await User.findOne({ email }).select('+passwordResetToken +passwordResetExpires');
    if (!user) {
      throw Errors.notFound('Không tìm thấy tài khoản với email này.');
    }

    if (user.status === 'banned') {
      throw Errors.forbidden('Tài khoản này đang bị khóa bởi Quản trị viên.');
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    user.passwordResetToken = otp;
    user.passwordResetExpires = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    const displayName = user.fullName || email;
    await EmailService.sendPasswordResetEmail(email, otp, displayName);

    return {
      success: true,
      message: 'Mã xác thực khôi phục mật khẩu đã được gửi đến email của bạn.',
      otp,
    };
  }

  /**
   * Đặt lại mật khẩu mới bằng mã OTP
   */
  static async resetPassword(data: { email: string; otp: string; newPassword: string }) {
    const { email, otp, newPassword } = data;

    if (!newPassword || newPassword.length < 6) {
      throw Errors.badRequest('Mật khẩu mới phải có ít nhất 6 ký tự.');
    }

    const user = await User.findOne({ email }).select('+passwordHash +passwordResetToken +passwordResetExpires');
    if (!user) {
      throw Errors.notFound('Không tìm thấy tài khoản với email này.');
    }

    if (
      !user.passwordResetToken ||
      user.passwordResetToken !== otp ||
      !user.passwordResetExpires ||
      user.passwordResetExpires < new Date()
    ) {
      throw Errors.badRequest('Mã OTP khôi phục mật khẩu không chính xác hoặc đã hết hạn.');
    }

    const newHash = await hashPassword(newPassword);
    user.passwordHash = newHash;
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    user.loginAttempts = 0;
    user.lockUntil = undefined;
    await user.save();

    return {
      success: true,
      message: 'Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.',
    };
  }

  /**
   * Login user and return tokens
   */
  static async login(email: string, password: string, ip?: string, userAgent?: string) {
    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user) {
      throw Errors.badRequest('Email hoặc mật khẩu không chính xác');
    }

    // Check if user is banned
    if (user.status === 'banned') {
      throw Errors.forbidden('Tài khoản của bạn đã bị khóa bởi Quản trị viên. Vui lòng liên hệ hỗ trợ để biết thêm chi tiết.');
    }

    // Check brute force
    if (user.lockUntil && user.lockUntil > new Date()) {
      throw Errors.forbidden('Tài khoản tạm thời bị khóa do nhập sai mật khẩu quá 5 lần. Vui lòng thử lại sau 15 phút.');
    }

    const isMatch = await comparePassword(password, user.passwordHash);
    if (!isMatch) {
      user.loginAttempts += 1;
      if (user.loginAttempts >= 5) {
        user.lockUntil = new Date(Date.now() + 15 * 60 * 1000); // lock 15m
      }
      await user.save();
      throw Errors.badRequest('Email hoặc mật khẩu không chính xác');
    }

    // Reset login attempts
    user.loginAttempts = 0;
    user.lockUntil = undefined;
    user.lastLoginAt = new Date();
    await user.save();

    // Generate tokens
    const accessToken = generateAccessToken({
      userId: user._id.toString(),
      role: user.role,
    });

    const refreshToken = generateRefreshToken();
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

    // Save refresh token to DB
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    await RefreshToken.create({
      tokenHash,
      userId: user._id,
      expiresAt,
      ip,
      userAgent,
    });

    return {
      user,
      accessToken,
      refreshToken,
    };
  }

  /**
   * Refresh access token
   */
  static async refreshToken(oldRefreshToken: string, ip?: string, userAgent?: string) {
    if (!oldRefreshToken) {
      throw Errors.unauthorized('No refresh token provided');
    }

    const oldTokenHash = crypto.createHash('sha256').update(oldRefreshToken).digest('hex');
    const rtDoc = await RefreshToken.findOne({ tokenHash: oldTokenHash }).select('+tokenHash');
    if (!rtDoc || rtDoc.isRevoked || rtDoc.expiresAt < new Date()) {
      throw Errors.unauthorized('Invalid or expired refresh token');
    }

    const user = await User.findById(rtDoc.userId);
    if (!user) {
      throw Errors.unauthorized('User not found');
    }

    if (user.status === 'banned') {
      throw Errors.forbidden('Tài khoản của bạn đã bị khóa bởi Quản trị viên.');
    }

    // Revoke old token (Token rotation)
    rtDoc.isRevoked = true;
    await rtDoc.save();

    // Generate new tokens
    const newAccessToken = generateAccessToken({
      userId: user._id.toString(),
      role: user.role,
    });

    const newRefreshToken = generateRefreshToken();
    const newTokenHash = crypto.createHash('sha256').update(newRefreshToken).digest('hex');

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await RefreshToken.create({
      tokenHash: newTokenHash,
      userId: user._id,
      expiresAt,
      ip,
      userAgent,
    });

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      user,
    };
  }

  /**
   * Logout user and revoke token
   */
  static async logout(refreshTokenString?: string) {
    if (refreshTokenString) {
      const tokenHash = crypto.createHash('sha256').update(refreshTokenString).digest('hex');
      await RefreshToken.findOneAndUpdate(
        { tokenHash },
        { isRevoked: true }
      );
    }
    return { success: true };
  }
}
