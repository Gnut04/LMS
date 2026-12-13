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

export const MAX_ACTIVE_SESSIONS = 3;

export class AuthService {
  /**
   * Thu hồi tất cả các phiên đăng nhập đang hoạt động của một người dùng
   * Dùng khi: Logout All, Khóa tài khoản, Đặt lại mật khẩu, Phát hiện Reuse Token
   */
  static async revokeAllUserSessions(userId: string, reason = 'security_revocation'): Promise<void> {
    await RefreshToken.updateMany(
      { userId, isRevoked: false },
      {
        $set: {
          isRevoked: true,
          revokedAt: new Date(),
          revokedReason: reason,
        },
      }
    );
  }

  /**
   * Đảm bảo số phiên đăng nhập hợp lệ của tài khoản không vượt quá MAX_ACTIVE_SESSIONS (FIFO)
   */
  private static async evictOldestSessionsIfNeeded(userId: string, maxAllowedBeforeNew: number): Promise<void> {
    const now = new Date();
    const activeSessions = await RefreshToken.find({
      userId,
      isRevoked: false,
      expiresAt: { $gt: now },
    })
      .sort({ createdAt: 1, _id: 1 }) // Cũ nhất đứng trước (FIFO)
      .select('_id')
      .lean();

    if (activeSessions.length > maxAllowedBeforeNew) {
      const countToRevoke = activeSessions.length - maxAllowedBeforeNew;
      const idsToRevoke = activeSessions.slice(0, countToRevoke).map((s) => s._id);

      await RefreshToken.updateMany(
        { _id: { $in: idsToRevoke }, isRevoked: false },
        {
          $set: {
            isRevoked: true,
            revokedAt: now,
            revokedReason: 'max_sessions_exceeded_fifo',
          },
        }
      );
    }
  }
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

    // Sinh mã OTP 6 chữ số và lưu bản băm HMAC-SHA256
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpHash = AuthService.hashOtp(otp);
    const otpExpires = new Date(Date.now() + 15 * 60 * 1000); // 15 phút

    const user = await User.create({
      email,
      passwordHash,
      role: assignedRole,
      instructorStatus,
      status: 'active',
      emailVerified: false,
      emailVerificationToken: otpHash,
      emailVerificationExpires: otpExpires,
      otpAttempts: 0,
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
      pendingInstructor: instructorStatus === 'pending', // Flag để frontend hiển thị thông báo
    };
  }

  private static hashOtp(otp: string): string {
    const secret =
      process.env.OTP_HASH_SECRET ||
      (process.env.NODE_ENV !== 'production' ? process.env.JWT_ACCESS_SECRET : '');
    if (!secret) {
      throw new Error('OTP_HASH_SECRET is required in production');
    }
    return crypto.createHmac('sha256', secret).update(String(otp).trim()).digest('hex');
  }

  private static timingSafeEqualHex(a: string, b: string): boolean {
    if (!a || !b || a.length !== b.length) return false;
    try {
      return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
    } catch {
      return false;
    }
  }

  /**
   * Xác thực tài khoản bằng mã OTP (giới hạn 5 lần thử, chống brute-force & race condition)
   */
  static async verifyEmail(email: string, otp: string) {
    const user = await User.findOne({ email }).select(
      '+emailVerificationToken +emailVerificationExpires +otpAttempts'
    );
    if (!user) {
      throw Errors.badRequest('Mã OTP xác thực không chính xác hoặc đã hết hạn (15 phút).');
    }

    if (user.emailVerified) {
      return { success: true, message: 'Email đã được xác thực trước đó.' };
    }

    const inputHash = AuthService.hashOtp(otp);
    const isTokenValid =
      Boolean(user.emailVerificationToken) &&
      Boolean(user.emailVerificationExpires) &&
      user.emailVerificationExpires! >= new Date() &&
      AuthService.timingSafeEqualHex(user.emailVerificationToken!, inputHash);

    if (!isTokenValid) {
      const updated = await User.findOneAndUpdate(
        { _id: user._id, emailVerificationToken: { $ne: null } },
        { $inc: { otpAttempts: 1 } },
        { new: true }
      ).select('+otpAttempts');
      if ((updated?.otpAttempts || 0) >= 5) {
        await User.updateOne(
          { _id: user._id },
          { $set: { emailVerificationToken: null, emailVerificationExpires: null, otpAttempts: 0 } }
        );
      }
      throw Errors.badRequest('Mã OTP xác thực không chính xác hoặc đã hết hạn (15 phút).');
    }

    const consumed = await User.findOneAndUpdate(
      {
        _id: user._id,
        emailVerificationToken: user.emailVerificationToken,
        emailVerificationExpires: { $gte: new Date() },
        otpAttempts: { $lt: 5 },
      },
      {
        $set: {
          emailVerified: true,
          status: 'active',
          emailVerificationToken: null,
          emailVerificationExpires: null,
          otpAttempts: 0,
        },
      },
      { new: true }
    );

    if (!consumed) {
      throw Errors.badRequest('Mã OTP xác thực không chính xác hoặc đã hết hạn (15 phút).');
    }

    return { success: true, message: 'Xác thực email thành công! Bạn có thể đăng nhập ngay.' };
  }

  /**
   * Gửi lại mã OTP xác thực email (response trung tính chống User Enumeration)
   */
  static async resendVerificationOtp(email: string) {
    const neutralResponse = {
      success: true,
      message: 'Nếu tài khoản tồn tại và chưa xác thực, mã OTP mới đã được gửi đến email của bạn.',
    };

    const user = await User.findOne({ email }).select('+emailVerificationToken +emailVerificationExpires');
    if (!user || user.emailVerified) {
      return neutralResponse;
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    user.emailVerificationToken = AuthService.hashOtp(otp);
    user.emailVerificationExpires = new Date(Date.now() + 15 * 60 * 1000);
    user.otpAttempts = 0;
    await user.save();

    const displayName = user.fullName || email;
    await EmailService.sendVerificationEmail(email, otp, displayName);

    return neutralResponse;
  }

  /**
   * Yêu cầu khôi phục mật khẩu (response trung tính chống User Enumeration)
   */
  static async forgotPassword(email: string) {
    const neutralResponse = {
      success: true,
      message: 'Nếu tài khoản tồn tại, hướng dẫn khôi phục mật khẩu đã được gửi đến email của bạn.',
    };

    const user = await User.findOne({ email }).select('+passwordResetToken +passwordResetExpires');
    if (!user || user.status === 'banned') {
      return neutralResponse;
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    user.passwordResetToken = AuthService.hashOtp(otp);
    user.passwordResetExpires = new Date(Date.now() + 15 * 60 * 1000);
    user.otpAttempts = 0;
    await user.save();

    const displayName = user.fullName || email;
    await EmailService.sendPasswordResetEmail(email, otp, displayName);

    return neutralResponse;
  }

  /**
   * Đặt lại mật khẩu mới bằng mã OTP (giới hạn 5 lần thử, chống brute-force & race condition)
   */
  static async resetPassword(data: { email: string; otp: string; newPassword: string }) {
    const { email, otp, newPassword } = data;

    if (!newPassword || newPassword.length < 6) {
      throw Errors.badRequest('Mật khẩu mới phải có ít nhất 6 ký tự.');
    }

    const user = await User.findOne({ email }).select(
      '+passwordHash +passwordResetToken +passwordResetExpires +otpAttempts'
    );
    if (!user) {
      throw Errors.badRequest('Mã OTP khôi phục mật khẩu không chính xác hoặc đã hết hạn.');
    }

    const inputHash = AuthService.hashOtp(otp);
    const isTokenValid =
      Boolean(user.passwordResetToken) &&
      Boolean(user.passwordResetExpires) &&
      user.passwordResetExpires! >= new Date() &&
      AuthService.timingSafeEqualHex(user.passwordResetToken!, inputHash);

    if (!isTokenValid) {
      const updated = await User.findOneAndUpdate(
        { _id: user._id, passwordResetToken: { $ne: null } },
        { $inc: { otpAttempts: 1 } },
        { new: true }
      ).select('+otpAttempts');
      if ((updated?.otpAttempts || 0) >= 5) {
        await User.updateOne(
          { _id: user._id },
          { $set: { passwordResetToken: null, passwordResetExpires: null, otpAttempts: 0 } }
        );
      }
      throw Errors.badRequest('Mã OTP khôi phục mật khẩu không chính xác hoặc đã hết hạn.');
    }

    const newHash = await hashPassword(newPassword);
    const consumed = await User.findOneAndUpdate(
      {
        _id: user._id,
        passwordResetToken: user.passwordResetToken,
        passwordResetExpires: { $gte: new Date() },
        otpAttempts: { $lt: 5 },
      },
      {
        $set: {
          passwordHash: newHash,
          passwordResetToken: null,
          passwordResetExpires: null,
          otpAttempts: 0,
          loginAttempts: 0,
          lockUntil: null,
        },
      },
      { new: true }
    );

    if (!consumed) {
      throw Errors.badRequest('Mã OTP khôi phục mật khẩu không chính xác hoặc đã hết hạn.');
    }

    // Thu hồi tất cả các phiên đăng nhập hiện có sau khi đặt lại mật khẩu
    await AuthService.revokeAllUserSessions(user._id.toString(), 'password_reset');

    return {
      success: true,
      message: 'Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.',
    };
  }

  /**
   * Login user and return tokens (Enforces max 3 active sessions with FIFO eviction)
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

    const userIdStr = user._id.toString();

    // 1. Kiểm tra số phiên đang hoạt động và thu hồi phiên cũ nhất (FIFO) để chừa chỗ cho phiên mới
    await AuthService.evictOldestSessionsIfNeeded(userIdStr, MAX_ACTIVE_SESSIONS - 1);

    const refreshToken = generateRefreshToken();
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

    // 2. Tạo phiên đăng nhập mới trong DB
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    const sessionDoc = await RefreshToken.create({
      tokenHash,
      userId: user._id,
      expiresAt,
      ip: ip || null,
      userAgent: userAgent || null,
      isRevoked: false,
    });

    // 3. Chống race condition khi có nhiều request đăng nhập đồng thời: đảm bảo tổng phiên hợp lệ <= 3
    await AuthService.evictOldestSessionsIfNeeded(userIdStr, MAX_ACTIVE_SESSIONS);

    const sessionId = sessionDoc._id.toString();

    // 4. Tạo Access Token có gắn sessionId
    const accessToken = generateAccessToken({
      userId: userIdStr,
      role: user.role,
      sessionId,
    });

    return {
      user,
      accessToken,
      refreshToken,
      sessionId,
    };
  }

  /**
   * Refresh access token with in-place Rotation & Reuse Detection
   */
  static async refreshToken(oldRefreshToken: string, ip?: string, userAgent?: string) {
    if (!oldRefreshToken) {
      throw Errors.unauthorized('No refresh token provided');
    }

    const incomingHash = crypto.createHash('sha256').update(oldRefreshToken).digest('hex');
    const rtDoc = await RefreshToken.findOne({
      $or: [{ tokenHash: incomingHash }, { previousTokenHash: incomingHash }],
    }).select('+tokenHash +previousTokenHash');

    if (!rtDoc) {
      throw Errors.unauthorized('Invalid or expired refresh token');
    }

    // Phát hiện sử dụng lại Refresh Token cũ (Refresh Token Reuse Detection)
    const isReusedOldToken = rtDoc.previousTokenHash === incomingHash && rtDoc.tokenHash !== incomingHash;
    if (isReusedOldToken) {
      // Thu hồi toàn bộ phiên của user theo chính sách bảo mật chống đánh cắp token
      await AuthService.revokeAllUserSessions(rtDoc.userId.toString(), 'refresh_token_reuse_detected');
      throw Errors.unauthorized('Phát hiện sử dụng lại Refresh Token cũ. Tất cả phiên đăng nhập đã bị thu hồi vì lý do bảo mật.');
    }

    if (rtDoc.isRevoked) {
      throw Errors.unauthorized('Phiên đăng nhập đã bị thu hồi hoặc đăng nhập trên thiết bị khác.');
    }

    if (rtDoc.expiresAt < new Date()) {
      rtDoc.isRevoked = true;
      rtDoc.revokedAt = new Date();
      rtDoc.revokedReason = 'expired';
      await rtDoc.save();
      throw Errors.unauthorized('Refresh token expired');
    }

    const user = await User.findById(rtDoc.userId);
    if (!user) {
      throw Errors.unauthorized('User not found');
    }

    if (user.status === 'banned') {
      await AuthService.revokeAllUserSessions(user._id.toString(), 'user_banned');
      throw Errors.forbidden('Tài khoản của bạn đã bị khóa bởi Quản trị viên.');
    }

    // Tạo Refresh Token mới và xoay vòng (Rotation) ngay trên cùng bản ghi phiên (giữ nguyên sessionId)
    const newRefreshToken = generateRefreshToken();
    const newTokenHash = crypto.createHash('sha256').update(newRefreshToken).digest('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const updatedSession = await RefreshToken.findOneAndUpdate(
      {
        _id: rtDoc._id,
        tokenHash: incomingHash,
        isRevoked: false,
      },
      {
        $set: {
          previousTokenHash: incomingHash,
          tokenHash: newTokenHash,
          lastRotatedAt: new Date(),
          expiresAt,
          ip: ip || rtDoc.ip,
          userAgent: userAgent || rtDoc.userAgent,
        },
      },
      { new: true }
    );

    if (!updatedSession) {
      throw Errors.unauthorized('Phiên đăng nhập không hợp lệ hoặc đã được làm mới bởi một yêu cầu khác.');
    }

    const sessionId = updatedSession._id.toString();

    const newAccessToken = generateAccessToken({
      userId: user._id.toString(),
      role: user.role,
      sessionId,
    });

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      user,
      sessionId,
    };
  }

  /**
   * Logout user and revoke ONLY the current session
   */
  static async logout(refreshTokenString?: string, sessionId?: string) {
    const now = new Date();
    if (refreshTokenString) {
      const tokenHash = crypto.createHash('sha256').update(refreshTokenString).digest('hex');
      await RefreshToken.findOneAndUpdate(
        { $or: [{ tokenHash }, { previousTokenHash: tokenHash }] },
        {
          $set: {
            isRevoked: true,
            revokedAt: now,
            revokedReason: 'single_logout',
          },
        }
      );
    }
    if (sessionId && /^[0-9a-fA-F]{24}$/.test(sessionId)) {
      await RefreshToken.findByIdAndUpdate(sessionId, {
        $set: {
          isRevoked: true,
          revokedAt: now,
          revokedReason: 'single_logout',
        },
      });
    }
    return { success: true };
  }
}
