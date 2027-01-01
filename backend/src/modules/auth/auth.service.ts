/**
 * backend/src/modules/auth/auth.service.ts
 */

import crypto from 'crypto';
import { User } from '../users/user.model';
import { RefreshToken } from './refreshToken.model';
import { hashPassword, comparePassword } from '../../utils/hash';
import { generateAccessToken, generateRefreshToken } from '../../utils/jwt';
import { AppError, Errors } from '../../common/errors/AppError';
import { EmailService } from '../../services/email.service';
import { isValidPasswordPolicy, PASSWORD_POLICY_MESSAGE } from '../../utils/passwordPolicy';

export const MAX_ACTIVE_SESSIONS = 3;
export const MAX_OTP_ATTEMPTS = 5;
export const MAX_LOGIN_ATTEMPTS = 5;
export const LOGIN_LOCK_DURATION_MS = 15 * 60 * 1000;
export const OTP_TTL_MS = 15 * 60 * 1000;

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
    const email = String(data.email || '').trim().toLowerCase();
    const { password } = data;

    if (!isValidPasswordPolicy(password)) {
      throw Errors.badRequest(PASSWORD_POLICY_MESSAGE);
    }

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
    const otpExpires = new Date(Date.now() + OTP_TTL_MS);

    const user = await User.create({
      email,
      passwordHash,
      role: assignedRole,
      instructorStatus,
      status: 'active',
      emailVerified: false,
      emailVerificationToken: otpHash,
      emailVerificationExpires: otpExpires,
      emailVerificationAttempts: 0,
      passwordResetAttempts: 0,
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
   * Xác thực tài khoản bằng mã OTP (bộ đếm riêng emailVerificationAttempts, atomic pipeline chống race condition)
   */
  static async verifyEmail(rawEmail: string, otp: string) {
    const email = String(rawEmail || '').trim().toLowerCase();
    const now = new Date();
    const user = await User.findOne({ email }).select(
      '+emailVerificationToken +emailVerificationExpires +emailVerificationAttempts'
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
      user.emailVerificationExpires! > now &&
      (user.emailVerificationAttempts ?? 0) < MAX_OTP_ATTEMPTS &&
      AuthService.timingSafeEqualHex(user.emailVerificationToken!, inputHash);

    if (!isTokenValid) {
      if (user.emailVerificationToken) {
        await User.updateOne(
          { _id: user._id, emailVerificationToken: { $ne: null } },
          [
            {
              $set: {
                _nextEmailOtpAttempts: {
                  $add: [{ $ifNull: ['$emailVerificationAttempts', 0] }, 1],
                },
              },
            },
            {
              $set: {
                emailVerificationToken: {
                  $cond: [
                    { $gte: ['$_nextEmailOtpAttempts', MAX_OTP_ATTEMPTS] },
                    null,
                    '$emailVerificationToken',
                  ],
                },
                emailVerificationExpires: {
                  $cond: [
                    { $gte: ['$_nextEmailOtpAttempts', MAX_OTP_ATTEMPTS] },
                    null,
                    '$emailVerificationExpires',
                  ],
                },
                emailVerificationAttempts: {
                  $cond: [
                    { $gte: ['$_nextEmailOtpAttempts', MAX_OTP_ATTEMPTS] },
                    0,
                    '$_nextEmailOtpAttempts',
                  ],
                },
              },
            },
            { $unset: '_nextEmailOtpAttempts' },
          ]
        );
      }
      throw Errors.badRequest('Mã OTP xác thực không chính xác hoặc đã hết hạn (15 phút).');
    }

    const consumed = await User.findOneAndUpdate(
      {
        _id: user._id,
        emailVerified: false,
        emailVerificationToken: user.emailVerificationToken,
        emailVerificationExpires: { $gt: new Date() },
        emailVerificationAttempts: { $lt: MAX_OTP_ATTEMPTS },
      },
      {
        $set: {
          emailVerified: true,
          status: 'active',
          emailVerificationToken: null,
          emailVerificationExpires: null,
          emailVerificationAttempts: 0,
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
   * Gửi lại mã OTP xác thực email (atomic update, không ảnh hưởng passwordResetAttempts, chống User Enumeration)
   */
  static async resendVerificationOtp(rawEmail: string) {
    const email = String(rawEmail || '').trim().toLowerCase();
    const neutralResponse = {
      success: true,
      message: 'Nếu tài khoản tồn tại và chưa xác thực, mã OTP mới đã được gửi đến email của bạn.',
    };

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpHash = AuthService.hashOtp(otp);
    const otpExpires = new Date(Date.now() + OTP_TTL_MS);

    const updatedUser = await User.findOneAndUpdate(
      { email, emailVerified: false, status: { $ne: 'banned' } },
      {
        $set: {
          emailVerificationToken: otpHash,
          emailVerificationExpires: otpExpires,
          emailVerificationAttempts: 0,
        },
      },
      { new: true }
    );

    if (!updatedUser) {
      return neutralResponse;
    }

    const displayName = updatedUser.fullName || email;
    await EmailService.sendVerificationEmail(email, otp, displayName);

    return neutralResponse;
  }

  /**
   * Yêu cầu khôi phục mật khẩu (atomic update, không ảnh hưởng emailVerificationAttempts, chống User Enumeration)
   */
  static async forgotPassword(rawEmail: string) {
    const email = String(rawEmail || '').trim().toLowerCase();
    const neutralResponse = {
      success: true,
      message: 'Nếu tài khoản tồn tại, hướng dẫn khôi phục mật khẩu đã được gửi đến email của bạn.',
    };

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpHash = AuthService.hashOtp(otp);
    const otpExpires = new Date(Date.now() + OTP_TTL_MS);

    const updatedUser = await User.findOneAndUpdate(
      { email, status: { $ne: 'banned' } },
      {
        $set: {
          passwordResetToken: otpHash,
          passwordResetExpires: otpExpires,
          passwordResetAttempts: 0,
        },
      },
      { new: true }
    );

    if (!updatedUser) {
      return neutralResponse;
    }

    const displayName = updatedUser.fullName || email;
    await EmailService.sendPasswordResetEmail(email, otp, displayName);

    return neutralResponse;
  }

  /**
   * Đặt lại mật khẩu mới bằng mã OTP (bộ đếm riêng passwordResetAttempts, atomic pipeline chống race condition)
   */
  static async resetPassword(data: { email: string; otp: string; newPassword: string }) {
    const email = String(data.email || '').trim().toLowerCase();
    const { otp, newPassword } = data;
    const now = new Date();

    if (!isValidPasswordPolicy(newPassword)) {
      throw Errors.badRequest(PASSWORD_POLICY_MESSAGE);
    }

    const user = await User.findOne({ email }).select(
      '+passwordHash +passwordResetToken +passwordResetExpires +passwordResetAttempts'
    );
    if (!user) {
      throw Errors.badRequest('Mã OTP khôi phục mật khẩu không chính xác hoặc đã hết hạn.');
    }

    const inputHash = AuthService.hashOtp(otp);
    const isTokenValid =
      Boolean(user.passwordResetToken) &&
      Boolean(user.passwordResetExpires) &&
      user.passwordResetExpires! > now &&
      (user.passwordResetAttempts ?? 0) < MAX_OTP_ATTEMPTS &&
      AuthService.timingSafeEqualHex(user.passwordResetToken!, inputHash);

    if (!isTokenValid) {
      if (user.passwordResetToken) {
        await User.updateOne(
          { _id: user._id, passwordResetToken: { $ne: null } },
          [
            {
              $set: {
                _nextResetOtpAttempts: {
                  $add: [{ $ifNull: ['$passwordResetAttempts', 0] }, 1],
                },
              },
            },
            {
              $set: {
                passwordResetToken: {
                  $cond: [
                    { $gte: ['$_nextResetOtpAttempts', MAX_OTP_ATTEMPTS] },
                    null,
                    '$passwordResetToken',
                  ],
                },
                passwordResetExpires: {
                  $cond: [
                    { $gte: ['$_nextResetOtpAttempts', MAX_OTP_ATTEMPTS] },
                    null,
                    '$passwordResetExpires',
                  ],
                },
                passwordResetAttempts: {
                  $cond: [
                    { $gte: ['$_nextResetOtpAttempts', MAX_OTP_ATTEMPTS] },
                    0,
                    '$_nextResetOtpAttempts',
                  ],
                },
              },
            },
            { $unset: '_nextResetOtpAttempts' },
          ]
        );
      }
      throw Errors.badRequest('Mã OTP khôi phục mật khẩu không chính xác hoặc đã hết hạn.');
    }

    const newHash = await hashPassword(newPassword);
    const consumed = await User.findOneAndUpdate(
      {
        _id: user._id,
        passwordResetToken: user.passwordResetToken,
        passwordResetExpires: { $gt: new Date() },
        passwordResetAttempts: { $lt: MAX_OTP_ATTEMPTS },
      },
      {
        $set: {
          passwordHash: newHash,
          passwordResetToken: null,
          passwordResetExpires: null,
          passwordResetAttempts: 0,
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
   * Login user and return tokens (Atomic lockout, Email verification guard, Max 3 active sessions FIFO)
   */
  static async login(rawEmail: string, password: string, ip?: string, userAgent?: string) {
    const email = String(rawEmail || '').trim().toLowerCase();
    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user) {
      throw Errors.badRequest('Email hoặc mật khẩu không chính xác');
    }

    // Check if user is banned or inactive/soft-deleted
    if (user.status === 'banned') {
      throw Errors.accountBanned('Tài khoản của bạn đã bị khóa bởi Quản trị viên. Vui lòng liên hệ hỗ trợ để biết thêm chi tiết.');
    }
    if (Boolean(user.deletedAt) || user.status === 'inactive') {
      throw new AppError(
        'Tài khoản của bạn hiện không hoạt động hoặc đã bị vô hiệu hóa.',
        403,
        'ACCOUNT_INACTIVE'
      );
    }

    // Check brute force lock
    const initialNow = new Date();
    if (user.lockUntil && user.lockUntil > initialNow) {
      throw Errors.forbidden('Tài khoản tạm thời bị khóa do nhập sai mật khẩu quá 5 lần. Vui lòng thử lại sau 15 phút.');
    }

    const isMatch = await comparePassword(password, user.passwordHash);
    if (!isMatch) {
      const attemptNow = new Date();
      const lockUntilDate = new Date(attemptNow.getTime() + LOGIN_LOCK_DURATION_MS);

      // Atomic pipeline: tăng loginAttempts và chỉ đặt lockUntil đúng ở lần chạm ngưỡng 5;
      // các request đồng thời đến sau khi đã khóa không khớp filter nên không ghi đè/kéo dài lockUntil.
      const failedUpdate = await User.findOneAndUpdate(
        {
          _id: user._id,
          $or: [{ lockUntil: null }, { lockUntil: { $lte: attemptNow } }],
        },
        [
          {
            $set: {
              _baseLoginAttempts: {
                $cond: [
                  {
                    $and: [
                      { $ne: [{ $ifNull: ['$lockUntil', null] }, null] },
                      { $lte: ['$lockUntil', attemptNow] },
                    ],
                  },
                  0,
                  { $ifNull: ['$loginAttempts', 0] },
                ],
              },
            },
          },
          {
            $set: {
              _nextLoginAttempts: { $add: ['$_baseLoginAttempts', 1] },
            },
          },
          {
            $set: {
              loginAttempts: '$_nextLoginAttempts',
              lockUntil: {
                $cond: [
                  { $gte: ['$_nextLoginAttempts', MAX_LOGIN_ATTEMPTS] },
                  lockUntilDate,
                  null,
                ],
              },
            },
          },
          { $unset: ['_baseLoginAttempts', '_nextLoginAttempts'] },
        ],
        { new: true }
      );

      if (!failedUpdate) {
        throw Errors.forbidden('Tài khoản tạm thời bị khóa do nhập sai mật khẩu quá 5 lần. Vui lòng thử lại sau 15 phút.');
      }

      throw Errors.badRequest('Email hoặc mật khẩu không chính xác');
    }

    // Xác minh tài khoản chưa bị khóa bởi một request song song ngay trước đó
    const postVerifyNow = new Date();
    const currentlyLocked = await User.exists({
      _id: user._id,
      lockUntil: { $gt: postVerifyNow },
    });
    if (currentlyLocked) {
      throw Errors.forbidden('Tài khoản tạm thời bị khóa do nhập sai mật khẩu quá 5 lần. Vui lòng thử lại sau 15 phút.');
    }

    // Kiểm tra xác thực email SAU khi đã xác minh mật khẩu đúng (chống dò trạng thái verify khi chưa biết mật khẩu)
    if (!user.emailVerified) {
      throw new AppError(
        'Tài khoản chưa được xác thực email. Vui lòng nhập mã OTP đã gửi tới email của bạn.',
        403,
        'EMAIL_NOT_VERIFIED'
      );
    }

    // Reset login attempts atomically & đảm bảo tài khoản đang active và chưa bị xóa mềm
    const activeUser = await User.findOneAndUpdate(
      {
        _id: user._id,
        status: 'active',
        emailVerified: true,
        $and: [
          { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] },
          { $or: [{ lockUntil: null }, { lockUntil: { $lte: postVerifyNow } }] },
        ],
      },
      {
        $set: {
          loginAttempts: 0,
          lockUntil: null,
          lastLoginAt: postVerifyNow,
          ...(ip ? { lastLoginIp: ip } : {}),
        },
      },
      { new: true }
    );

    if (!activeUser) {
      throw Errors.forbidden('Tài khoản tạm thời bị khóa hoặc không hợp lệ. Vui lòng thử lại sau.');
    }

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
      role: activeUser.role,
      sessionId,
    });

    return {
      user: activeUser,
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
      throw Errors.accountBanned('Tài khoản của bạn đã bị khóa bởi Quản trị viên.');
    }

    if (Boolean(user.deletedAt) || user.status !== 'active') {
      await AuthService.revokeAllUserSessions(user._id.toString(), 'user_inactive');
      throw new AppError(
        'Tài khoản của bạn hiện không hoạt động hoặc đã bị vô hiệu hóa.',
        403,
        'ACCOUNT_INACTIVE'
      );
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
   * Logout user and revoke ONLY the verified current session (idempotent, never trusts client-supplied sessionId)
   */
  static async logout(
    refreshTokenString?: string,
    verifiedSession?: { userId: string; sessionId?: string }
  ) {
    const now = new Date();

    if (typeof refreshTokenString === 'string' && refreshTokenString.trim().length > 0) {
      const tokenHash = crypto.createHash('sha256').update(refreshTokenString.trim()).digest('hex');
      await RefreshToken.findOneAndUpdate(
        {
          tokenHash,
          isRevoked: false,
          expiresAt: { $gt: now },
        },
        {
          $set: {
            isRevoked: true,
            revokedAt: now,
            revokedReason: 'single_logout',
          },
        }
      );
    }

    if (
      verifiedSession?.userId &&
      verifiedSession?.sessionId &&
      /^[0-9a-fA-F]{24}$/.test(verifiedSession.sessionId)
    ) {
      await RefreshToken.findOneAndUpdate(
        {
          _id: verifiedSession.sessionId,
          userId: verifiedSession.userId,
          isRevoked: false,
          expiresAt: { $gt: now },
        },
        {
          $set: {
            isRevoked: true,
            revokedAt: now,
            revokedReason: 'single_logout',
          },
        }
      );
    }

    return { success: true };
  }

  /**
   * Lấy danh sách các phiên đăng nhập đang hoạt động của chính người dùng (tối đa 3 thiết bị)
   * Tuyệt đối không trả về tokenHash hoặc previousTokenHash.
   */
  static async getActiveSessions(userId: string, currentSessionId?: string) {
    const sessions = await RefreshToken.find({
      userId,
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    })
      .select('_id userAgent ip createdAt lastRotatedAt expiresAt')
      .sort({ lastRotatedAt: -1, createdAt: -1 })
      .lean();

    return sessions.map((doc) => ({
      sessionId: doc._id.toString(),
      userAgent: doc.userAgent || '',
      ip: doc.ip || '',
      createdAt: doc.createdAt,
      lastRotatedAt: doc.lastRotatedAt || doc.createdAt,
      expiresAt: doc.expiresAt,
      isCurrent: Boolean(currentSessionId && doc._id.toString() === currentSessionId),
    }));
  }

  /**
   * Thu hồi 1 phiên đăng nhập cụ thể trên thiết bị khác (chống IDOR + chặn thu hồi phiên hiện tại)
   */
  static async revokeSessionById(
    userId: string,
    sessionId: string,
    currentSessionId?: string
  ) {
    if (!sessionId || !/^[0-9a-fA-F]{24}$/.test(sessionId)) {
      throw Errors.notFound('Phiên đăng nhập');
    }

    if (currentSessionId && sessionId === currentSessionId) {
      throw Errors.badRequest(
        'Không thể thu hồi phiên hiện tại tại đây. Vui lòng sử dụng chức năng Đăng xuất.'
      );
    }

    const revoked = await RefreshToken.findOneAndUpdate(
      {
        _id: sessionId,
        userId,
        isRevoked: false,
      },
      {
        $set: {
          isRevoked: true,
          revokedAt: new Date(),
          revokedReason: 'revoked_by_user',
        },
      },
      { new: true }
    );

    if (!revoked) {
      throw Errors.notFound('Phiên đăng nhập');
    }

    return {
      success: true,
      message: 'Đã đăng xuất khỏi thiết bị được chọn thành công.',
      sessionId: revoked._id.toString(),
    };
  }
}
