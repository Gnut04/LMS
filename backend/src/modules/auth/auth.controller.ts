/**
 * backend/src/modules/auth/auth.controller.ts
 */

import { Request, Response, NextFunction } from 'express';
import { AuthService } from './auth.service';
import { User } from '../users/user.model';
import { generateAccessToken } from '../../utils/jwt';
import { Errors } from '../../common/errors/AppError';

export class AuthController {
  /**
   * Helper to set cookie
   */
  private static setTokenCookie(res: Response, token: string) {
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict' as const,
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    };
    res.cookie('refreshToken', token, cookieOptions);
  }

  /**
   * Đăng ký tài khoản mới
   */
  static async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { user, otp, pendingInstructor } = await AuthService.register(req.body);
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
        otp, // Có trong dev mode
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
        accessToken,
        user: {
          id: user._id,
          email: user.email,
          role: user.role,
          instructorStatus: user.instructorStatus || 'none',
          name: user.fullName || user.email.split('@')[0],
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
        throw Errors.forbidden('Tài khoản của bạn đã bị khóa bởi Quản trị viên.');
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
        accessToken: result.accessToken,
      });
    } catch (error: any) {
      res.clearCookie('refreshToken');
      res.status(401).json({
        error: error?.message || 'Session expired, please login again',
        code: 'SESSION_EXPIRED',
      });
    }
  }

  /**
   * Đăng xuất (Chỉ thu hồi phiên hiện tại)
   */
  static async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { refreshToken } = req.cookies;
      await AuthService.logout(refreshToken, req.user?.sessionId);
      
      res.clearCookie('refreshToken');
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
        res.status(401).json({ error: 'Not authorized' });
        return;
      }
      await AuthService.revokeAllUserSessions(userId, 'logout_all');
      res.clearCookie('refreshToken');
      res.status(200).json({
        success: true,
        message: 'Đã đăng xuất khỏi tất cả các thiết bị thành công.',
      });
    } catch (error) {
      next(error);
    }
  }
}
