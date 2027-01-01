/**
 * backend/src/modules/auth/auth.controller.ts
 */

import { Request, Response, NextFunction } from 'express';
import { AuthService } from './auth.service';
import { User } from '../users/user.model';
import { generateAccessToken } from '../../utils/jwt';
import { AppError, Errors } from '../../common/errors/AppError';
import { env } from '../../config/env';

function isAllowedClientOrigin(origin: string): boolean {
  if (!origin) return true;
  if (origin === env.CLIENT_URL) return true;
  if (
    env.NODE_ENV !== 'production' &&
    (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'))
  ) {
    return true;
  }
  return false;
}

/**
 * Phòng chống CSRF cho các endpoint POST sử dụng HttpOnly Refresh Cookie (/refresh, /logout):
 * 1. Kết hợp với SameSite=Strict trên cookie.
 * 2. Kiểm tra Origin / Referer khi trình duyệt đính kèm phải khớp CLIENT_URL.
 * 3. Chặn các simple Content-Type của HTML <form> cross-site (urlencoded, multipart, text/plain)
 *    nếu không có custom header X-Requested-With hoặc Authorization Bearer.
 */
export function verifyCookieCsrf(req: Request, res: Response, next: NextFunction): void {
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader.length > 0) {
    if (!isAllowedClientOrigin(originHeader)) {
      res.status(403).json({
        success: false,
        code: 'CSRF_BLOCKED',
        error: { code: 'CSRF_BLOCKED', message: 'Cross-origin cookie request rejected' },
      });
      return;
    }
  } else if (typeof req.headers.referer === 'string' && req.headers.referer.length > 0) {
    try {
      const refererOrigin = new URL(req.headers.referer).origin;
      if (!isAllowedClientOrigin(refererOrigin)) {
        res.status(403).json({
          success: false,
          code: 'CSRF_BLOCKED',
          error: { code: 'CSRF_BLOCKED', message: 'Cross-origin referer request rejected' },
        });
        return;
      }
    } catch {
      res.status(403).json({
        success: false,
        code: 'CSRF_BLOCKED',
        error: { code: 'CSRF_BLOCKED', message: 'Invalid referer header' },
      });
      return;
    }
  }

  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  const isSimpleFormContentType =
    contentType.startsWith('application/x-www-form-urlencoded') ||
    contentType.startsWith('multipart/form-data') ||
    contentType.startsWith('text/plain');
  const hasCustomHeader =
    Boolean(req.headers['x-requested-with']) ||
    Boolean(req.headers.authorization && req.headers.authorization.startsWith('Bearer '));

  if (isSimpleFormContentType && !hasCustomHeader) {
    res.status(403).json({
      success: false,
      code: 'CSRF_BLOCKED',
      error: { code: 'CSRF_BLOCKED', message: 'Simple form POST is not permitted on cookie auth endpoints' },
    });
    return;
  }

  next();
}

export class AuthController {
  /**
   * Helper to set HttpOnly Refresh Token cookie
   */
  private static setTokenCookie(res: Response, token: string) {
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict' as const,
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    };
    res.cookie('refreshToken', token, cookieOptions);
  }

  /**
   * Helper to clear HttpOnly Refresh Token cookie with matching attributes
   */
  private static clearTokenCookie(res: Response) {
    res.clearCookie('refreshToken', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict' as const,
      path: '/',
    });
  }

  /**
   * Đăng ký tài khoản mới
   */
  static async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { user, pendingInstructor } = await AuthService.register(req.body);
      res.status(201).json({
        success: true,
        message: pendingInstructor
          ? 'Đăng ký tài khoản Giảng viên thành công! Yêu cầu của bạn đang chờ Ban Quản trị xét duyệt. Vui lòng kiểm tra email để xác thực tài khoản.'
          : 'Đăng ký tài khoản thành công! Vui lòng kiểm tra email để nhận mã OTP xác thực.',
        user: {
          id: user._id,
          email: user.email,
          role: user.role,
          instructorStatus: user.instructorStatus || 'none',
        },
        instructorStatus: user.instructorStatus || 'none',
        pendingInstructor: user.instructorStatus === 'pending',
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Xác thực email bằng mã OTP
   */
  static async verifyEmail(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, otp } = req.body;
      if (!email || !otp) {
        throw Errors.badRequest('Vui lòng cung cấp email và mã xác thực OTP.');
      }
      const result = await AuthService.verifyEmail(email, otp);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Gửi lại mã OTP xác thực email
   */
  static async resendVerificationOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email } = req.body;
      if (!email) {
        throw Errors.badRequest('Vui lòng cung cấp email.');
      }
      const result = await AuthService.resendVerificationOtp(email);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Yêu cầu khôi phục mật khẩu
   */
  static async forgotPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email } = req.body;
      if (!email) {
        throw Errors.badRequest('Vui lòng cung cấp địa chỉ email.');
      }
      const result = await AuthService.forgotPassword(email);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Đặt lại mật khẩu mới với mã OTP
   */
  static async resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, otp, newPassword } = req.body;
      if (!email || !otp || !newPassword) {
        throw Errors.badRequest('Vui lòng cung cấp đầy đủ email, mã OTP và mật khẩu mới.');
      }
      const result = await AuthService.resetPassword({ email, otp, newPassword });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Đăng nhập tài khoản
   */
  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, password } = req.body;
      const ip = req.ip || req.connection.remoteAddress;
      const userAgent = req.headers['user-agent'];

      const { user, accessToken, refreshToken } = await AuthService.login(email, password, ip, userAgent);

      AuthController.setTokenCookie(res, refreshToken);

      res.status(200).json({
        success: true,
        message: 'Đăng nhập thành công.',
        accessToken,
        user: {
          id: user._id,
          email: user.email,
          role: user.role,
          instructorStatus: user.instructorStatus || 'none',
          instructorRejectionReason: user.instructorRejectionReason || null,
          name: user.fullName || user.email.split('@')[0],
          avatarUrl: user.profile?.avatar,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Lấy thông tin tài khoản hiện tại
   */
  static async getMe(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await User.findById(req.user!.userId);
      if (!user) {
        throw Errors.unauthorized('User not found');
      }
      if (user.status === 'banned') {
        throw Errors.accountBanned('Tài khoản của bạn đã bị khóa bởi Quản trị viên.');
      }
      if (Boolean(user.deletedAt) || user.status !== 'active') {
        throw new AppError(
          'Tài khoản của bạn hiện không hoạt động hoặc đã bị vô hiệu hóa.',
          403,
          'ACCOUNT_INACTIVE'
        );
      }

      const accessToken = generateAccessToken({
        userId: user._id.toString(),
        role: user.role,
        sessionId: req.user?.sessionId,
      });

      res.status(200).json({
        success: true,
        accessToken,
        user: {
          id: user._id,
          email: user.email,
          role: user.role,
          instructorStatus: user.instructorStatus || 'none',
          instructorRejectionReason: user.instructorRejectionReason || null,
          name: user.fullName || user.email.split('@')[0],
          avatarUrl: user.profile?.avatar,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Refresh Token
   */
  static async refresh(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { refreshToken } = req.cookies;
      const ip = req.ip || req.connection.remoteAddress;
      const userAgent = req.headers['user-agent'];

      const result = await AuthService.refreshToken(refreshToken, ip, userAgent);

      AuthController.setTokenCookie(res, result.refreshToken);

      res.status(200).json({
        success: true,
        message: 'Token refreshed successfully',
        accessToken: result.accessToken,
      });
    } catch (error: any) {
      // Chỉ xóa cookie khi phiên thực sự không hợp lệ / bị khóa (401/403); giữ nguyên cookie khi lỗi 5xx/DB tạm thời
      if (error instanceof AppError && (error.statusCode === 401 || error.statusCode === 403)) {
        AuthController.clearTokenCookie(res);
        res.status(error.statusCode).json({
          success: false,
          error: error.message || 'Session expired, please login again',
          code: error.code || 'SESSION_EXPIRED',
        });
        return;
      }
      next(error);
    }
  }

  /**
   * Đăng xuất (Chỉ thu hồi phiên hiện tại - hoạt động an toàn & idempotent kể cả khi Access Token hết hạn)
   */
  static async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const refreshToken = req.cookies?.refreshToken;
      const verifiedSession = req.user
        ? { userId: req.user.userId, sessionId: req.user.sessionId }
        : undefined;

      await AuthService.logout(refreshToken, verifiedSession);

      AuthController.clearTokenCookie(res);
      res.status(200).json({ success: true, message: 'Logged out successfully' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Đăng xuất khỏi tất cả các phiên / thiết bị
   */
  static async logoutAll(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, error: 'Not authorized' });
        return;
      }
      await AuthService.revokeAllUserSessions(userId, 'logout_all');
      AuthController.clearTokenCookie(res);
      res.status(200).json({
        success: true,
        message: 'Đã đăng xuất khỏi tất cả các thiết bị thành công.',
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Lấy danh sách phiên đăng nhập đang hoạt động của user hiện tại
   */
  static async getSessions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const currentSessionId = req.user?.sessionId;
      const sessions = await AuthService.getActiveSessions(userId, currentSessionId);
      res.status(200).json({
        success: true,
        data: sessions,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Thu hồi 1 phiên đăng nhập cụ thể trên thiết bị khác
   */
  static async revokeSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const currentSessionId = req.user?.sessionId;
      const sessionId = req.params.sessionId as string;
      const result = await AuthService.revokeSessionById(userId, sessionId, currentSessionId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }
}
