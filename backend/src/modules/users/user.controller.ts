/**
 * backend/src/modules/users/user.controller.ts
 */

import { Request, Response, NextFunction } from 'express';
import { UserService } from './user.service';

export class UserController {
  /**
   * Lấy thông tin hồ sơ của user hiện tại
   */
  static async getMyProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const result = await UserService.getMyProfile(userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Cập nhật thông tin cá nhân
   */
  static async updateProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const updatedUser = await UserService.updateProfile(userId, req.body);
      res.status(200).json({
        success: true,
        message: 'Cập nhật thông tin cá nhân thành công',
        data: updatedUser,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Đổi mật khẩu
   */
  static async changePassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const currentSessionId = req.user?.sessionId;
      const result = await UserService.changePassword(userId, req.body, currentSessionId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Đăng ký / gửi duyệt lại hồ sơ Giảng viên (giữ nguyên role student cho đến khi Admin duyệt)
   */
  static async applyInstructor(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const result = await UserService.applyInstructor(userId, req.body || {});
      res.status(200).json({
        success: true,
        message: 'Đã gửi hồ sơ đăng ký Giảng viên thành công. Vui lòng chờ Ban Quản trị xét duyệt.',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Tìm kiếm danh sách Giảng viên công khai (hỗ trợ tiếng Việt có dấu/không dấu, phân trang, sắp xếp)
   */
  static async searchInstructors(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await UserService.searchInstructors(req.query);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Lấy thông tin hồ sơ công khai của một người dùng
   */
  static async getPublicProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const targetUserId = req.params.id as string;
      const result = await UserService.getPublicProfile(targetUserId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }
}
