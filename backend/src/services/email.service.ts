/**
 * backend/src/services/email.service.ts
 *
 * Dịch vụ gửi email thông báo, mã OTP xác thực và khôi phục mật khẩu.
 * Hỗ trợ tự động chuẩn hóa mật khẩu ứng dụng Gmail (loại bỏ khoảng trắng).
 */

import nodemailer from 'nodemailer';
import { logger } from '../utils/logger';
import { env } from '../config/env';

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class EmailService {
  private static transporter: nodemailer.Transporter | null = null;

  private static getTransporter(): nodemailer.Transporter {
    if (!this.transporter) {
      const host = process.env.SMTP_HOST || 'smtp.gmail.com';
      const port = Number(process.env.SMTP_PORT) || 587;
      const user = (process.env.SMTP_USER || '').trim();
      const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();

      if (user && pass) {
        this.transporter = nodemailer.createTransport({
          host,
          port,
          secure: port === 465,
          auth: { user, pass },
        });
      } else {
        // Mock transporter nếu chưa cấu hình SMTP credentials
        this.transporter = nodemailer.createTransport({
          streamTransport: true,
          newline: 'windows',
          buffer: true,
        });
      }
    }
    return this.transporter;
  }

  /**
   * Gửi mã OTP xác thực email đăng ký tài khoản
   */
  static async sendVerificationEmail(to: string, otp: string, fullName: string): Promise<boolean> {
    try {
      const user = (process.env.SMTP_USER || '').trim();
      const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();
      const isDevFallback = process.env.NODE_ENV === 'development' && !(user && pass);

      if (isDevFallback) {
        console.log(`[DEV-MAIL-FALLBACK] Verification OTP for ${to}: ${otp} (TTL 15m)`);
      }

      const safeFullName = escapeHtml(fullName);
      const safeOtp = escapeHtml(otp);

      const htmlContent = `
        <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background-color: #f8fafc; border-radius: 16px; border: 1px solid #e2e8f0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <h1 style="color: #2563eb; margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px;">LMS PLATFORM</h1>
            <p style="color: #64748b; font-size: 14px; margin-top: 4px;">Nền tảng Học tập & Đào tạo Trực tuyến</p>
          </div>
          <div style="background-color: #ffffff; padding: 32px; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
            <h2 style="color: #0f172a; font-size: 20px; font-weight: 700; margin-top: 0;">Xin chào ${safeFullName},</h2>
            <p style="color: #475569; font-size: 14px; line-height: 1.6;">
              Cảm ơn bạn đã đăng ký tài khoản tại hệ thống LMS. Vui lòng sử dụng mã OTP bên dưới để hoàn tất việc xác thực địa chỉ email của bạn:
            </p>
            <div style="text-align: center; margin: 32px 0;">
              <div style="display: inline-block; background-color: #eff6ff; border: 2px dashed #3b82f6; border-radius: 12px; padding: 16px 36px;">
                <span style="font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #1d4ed8;">${safeOtp}</span>
              </div>
            </div>
            <p style="color: #64748b; font-size: 12px; line-height: 1.5; margin-bottom: 0;">
              * Mã OTP này có hiệu lực trong vòng <strong>15 phút</strong>. Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.
            </p>
          </div>
          <div style="text-align: center; margin-top: 24px; color: #94a3b8; font-size: 12px;">
            © ${new Date().getFullYear()} LMS Platform. All rights reserved.
          </div>
        </div>
      `;

      if (user && pass) {
        const transporter = this.getTransporter();
        const info = await transporter.sendMail({
          from: `"LMS Platform" <${user}>`,
          to,
          subject: '[LMS] Mã xác thực đăng ký tài khoản',
          html: htmlContent,
        });
        logger.info(`[EmailService] Đã gửi email xác thực thành công tới: ${to} (MessageID: ${info.messageId})`);
        return true;
      }

      if (process.env.NODE_ENV === 'production') {
        logger.error('[EmailService] Thiếu cấu hình SMTP_USER/SMTP_PASS trên môi trường Production, không thể gửi email xác thực');
        return false;
      }

      return true;
    } catch (error) {
      logger.error('[EmailService] Lỗi khi gửi email xác thực', {
        message: error instanceof Error ? error.message : 'Unknown mail error',
      });
      return false;
    }
  }

  /**
   * Gửi mã OTP khôi phục mật khẩu
   */
  static async sendPasswordResetEmail(to: string, otp: string, fullName: string): Promise<boolean> {
    try {
      const user = (process.env.SMTP_USER || '').trim();
      const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();
      const isDevFallback = process.env.NODE_ENV === 'development' && !(user && pass);

      if (isDevFallback) {
        console.log(`[DEV-MAIL-FALLBACK] Password reset OTP for ${to}: ${otp} (TTL 15m)`);
      }

      const safeFullName = escapeHtml(fullName);
      const safeOtp = escapeHtml(otp);

      const htmlContent = `
        <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background-color: #f8fafc; border-radius: 16px; border: 1px solid #e2e8f0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <h1 style="color: #dc2626; margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px;">LMS PLATFORM</h1>
            <p style="color: #64748b; font-size: 14px; margin-top: 4px;">Khôi phục mật khẩu tài khoản</p>
          </div>
          <div style="background-color: #ffffff; padding: 32px; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
            <h2 style="color: #0f172a; font-size: 20px; font-weight: 700; margin-top: 0;">Xin chào ${safeFullName},</h2>
            <p style="color: #475569; font-size: 14px; line-height: 1.6;">
              Hệ thống nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Vui lòng nhập mã xác thực OTP bên dưới để tiến hành thiết lập mật khẩu mới:
            </p>
            <div style="text-align: center; margin: 32px 0;">
              <div style="display: inline-block; background-color: #fef2f2; border: 2px dashed #ef4444; border-radius: 12px; padding: 16px 36px;">
                <span style="font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #b91c1c;">${safeOtp}</span>
              </div>
            </div>
            <p style="color: #64748b; font-size: 12px; line-height: 1.5; margin-bottom: 0;">
              * Mã OTP này có hiệu lực trong vòng <strong>15 phút</strong>. Tuyệt đối không chia sẻ mã này cho bất kỳ ai để đảm bảo an toàn tài khoản.
            </p>
          </div>
          <div style="text-align: center; margin-top: 24px; color: #94a3b8; font-size: 12px;">
            © ${new Date().getFullYear()} LMS Platform. All rights reserved.
          </div>
        </div>
      `;

      if (user && pass) {
        const transporter = this.getTransporter();
        const info = await transporter.sendMail({
          from: `"LMS Security" <${user}>`,
          to,
          subject: '[LMS] Yêu cầu khôi phục mật khẩu tài khoản',
          html: htmlContent,
        });
        logger.info(`[EmailService] Đã gửi email khôi phục mật khẩu thành công tới: ${to} (MessageID: ${info.messageId})`);
        return true;
      }

      if (process.env.NODE_ENV === 'production') {
        logger.error('[EmailService] Thiếu cấu hình SMTP_USER/SMTP_PASS trên môi trường Production, không thể gửi email khôi phục mật khẩu');
        return false;
      }

      return true;
    } catch (error) {
      logger.error('[EmailService] Lỗi khi gửi email khôi phục mật khẩu', {
        message: error instanceof Error ? error.message : 'Unknown mail error',
      });
      return false;
    }
  }

  /**
   * Gửi email thông báo đăng ký Giảng viên đang chờ Admin xét duyệt
   */
  static async sendInstructorPendingEmail(to: string, fullName: string): Promise<boolean> {
    try {
      const safeFullName = escapeHtml(fullName);
      const htmlContent = `
        <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background-color: #f8fafc; border-radius: 16px; border: 1px solid #e2e8f0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <h1 style="color: #2563eb; margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px;">LMS PLATFORM</h1>
            <p style="color: #64748b; font-size: 14px; margin-top: 4px;">Nền tảng Học tập & Đào tạo Trực tuyến</p>
          </div>
          <div style="background-color: #ffffff; padding: 32px; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
            <h2 style="color: #0f172a; font-size: 20px; font-weight: 700; margin-top: 0;">Xin chào ${safeFullName},</h2>
            <p style="color: #475569; font-size: 14px; line-height: 1.6;">
              Chúng tôi đã nhận được yêu cầu đăng ký trở thành <strong>Giảng viên</strong> của bạn trên hệ thống LMS Platform.
            </p>
            <div style="background-color: #fefce8; border: 1px solid #fbbf24; border-radius: 10px; padding: 16px 20px; margin: 24px 0;">
              <p style="margin: 0; color: #92400e; font-size: 14px; font-weight: 600;">⏳ Yêu cầu của bạn đang chờ xét duyệt</p>
              <p style="margin: 8px 0 0; color: #78350f; font-size: 13px; line-height: 1.5;">
                Ban Quản trị sẽ xem xét và phản hồi trong vòng <strong>1–3 ngày làm việc</strong>. Chúng tôi sẽ thông báo kết quả qua email này.
              </p>
            </div>
            <p style="color: #64748b; font-size: 13px; line-height: 1.5;">
              Trong thời gian chờ đợi, bạn vẫn có thể sử dụng tài khoản với vai trò Học viên. Nếu có thắc mắc, vui lòng liên hệ đội hỗ trợ.
            </p>
          </div>
          <div style="text-align: center; margin-top: 24px; color: #94a3b8; font-size: 12px;">
            © ${new Date().getFullYear()} LMS Platform. All rights reserved.
          </div>
        </div>
      `;

      const user = (process.env.SMTP_USER || '').trim();
      const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();

      if (user && pass) {
        const transporter = this.getTransporter();
        await transporter.sendMail({
          from: `"LMS Platform" <${user}>`,
          to,
          subject: `[LMS] Yêu cầu đăng ký Giảng viên đang chờ xét duyệt`,
          html: htmlContent,
        });
        return true;
      }

      if (process.env.NODE_ENV === 'production') {
        logger.error('[EmailService] Thiếu cấu hình SMTP_USER/SMTP_PASS trên môi trường Production, không thể gửi email thông báo giảng viên');
        return false;
      }

      return true;
    } catch (error) {
      logger.error('[EmailService] Lỗi khi gửi email thông báo đăng ký giảng viên', {
        message: error instanceof Error ? error.message : 'Unknown mail error',
      });
      return false;
    }
  }

  /**
   * Gửi email thông báo kết quả xét duyệt Giảng viên (duyệt/từ chối)
   */
  static async sendInstructorApprovalEmail(
    to: string,
    fullName: string,
    approved: boolean,
    reason?: string,
  ): Promise<boolean> {
    try {
      const safeFullName = escapeHtml(fullName);
      const safeReason = reason ? escapeHtml(reason) : '';
      const htmlContent = approved
        ? `
        <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background-color: #f8fafc; border-radius: 16px; border: 1px solid #e2e8f0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <h1 style="color: #2563eb; margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px;">LMS PLATFORM</h1>
          </div>
          <div style="background-color: #ffffff; padding: 32px; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
            <h2 style="color: #0f172a; font-size: 20px; font-weight: 700; margin-top: 0;">Xin chào ${safeFullName},</h2>
            <div style="background-color: #f0fdf4; border: 1px solid #86efac; border-radius: 10px; padding: 20px; margin: 20px 0; text-align: center;">
              <p style="margin: 0; color: #166534; font-size: 18px; font-weight: 700;">🎉 Chúc mừng! Yêu cầu đã được phê duyệt</p>
              <p style="margin: 8px 0 0; color: #15803d; font-size: 14px;">Bạn đã chính thức trở thành <strong>Giảng viên</strong> trên LMS Platform.</p>
            </div>
            <p style="color: #475569; font-size: 14px; line-height: 1.6;">
              Từ giờ, bạn có thể đăng nhập vào <strong>Studio Giảng viên</strong> để tạo và quản lý khóa học của mình.
            </p>
            <div style="text-align: center; margin-top: 24px;">
              <a href="${process.env.FRONTEND_URL || env.CLIENT_URL}/instructor/courses" style="display: inline-block; background-color: #2563eb; color: #ffffff; font-size: 14px; font-weight: 600; padding: 12px 28px; border-radius: 8px; text-decoration: none;">
                Vào Studio Giảng viên →
              </a>
            </div>
          </div>
          <div style="text-align: center; margin-top: 24px; color: #94a3b8; font-size: 12px;">
            © ${new Date().getFullYear()} LMS Platform. All rights reserved.
          </div>
        </div>`
        : `
        <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background-color: #f8fafc; border-radius: 16px; border: 1px solid #e2e8f0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <h1 style="color: #2563eb; margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px;">LMS PLATFORM</h1>
          </div>
          <div style="background-color: #ffffff; padding: 32px; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
            <h2 style="color: #0f172a; font-size: 20px; font-weight: 700; margin-top: 0;">Xin chào ${safeFullName},</h2>
            <div style="background-color: #fef2f2; border: 1px solid #fca5a5; border-radius: 10px; padding: 20px; margin: 20px 0;">
              <p style="margin: 0; color: #991b1b; font-size: 16px; font-weight: 700;">Yêu cầu đăng ký Giảng viên chưa được phê duyệt</p>
              ${safeReason ? `<p style="margin: 10px 0 0; color: #7f1d1d; font-size: 13px; line-height: 1.5;"><strong>Lý do:</strong> ${safeReason}</p>` : ''}
            </div>
            <p style="color: #475569; font-size: 14px; line-height: 1.6;">
              Bạn vẫn có thể tiếp tục sử dụng tài khoản với vai trò Học viên. Nếu muốn gửi lại yêu cầu hoặc cần hỗ trợ, vui lòng liên hệ đội ngũ quản trị.
            </p>
          </div>
          <div style="text-align: center; margin-top: 24px; color: #94a3b8; font-size: 12px;">
            © ${new Date().getFullYear()} LMS Platform. All rights reserved.
          </div>
        </div>`;

      const user = (process.env.SMTP_USER || '').trim();
      const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();

      if (user && pass) {
        const transporter = this.getTransporter();
        await transporter.sendMail({
          from: `"LMS Platform" <${user}>`,
          to,
          subject: approved
            ? `[LMS] Yêu cầu Giảng viên của bạn đã được phê duyệt 🎉`
            : `[LMS] Thông báo kết quả xét duyệt yêu cầu Giảng viên`,
          html: htmlContent,
        });
        return true;
      }

      if (process.env.NODE_ENV === 'production') {
        logger.error('[EmailService] Thiếu cấu hình SMTP_USER/SMTP_PASS trên môi trường Production, không thể gửi email kết quả xét duyệt giảng viên');
        return false;
      }

      return true;
    } catch (error) {
      logger.error('[EmailService] Lỗi khi gửi email kết quả xét duyệt giảng viên', {
        message: error instanceof Error ? error.message : 'Unknown mail error',
      });
      return false;
    }
  }
}
