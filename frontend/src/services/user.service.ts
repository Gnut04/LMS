/**
 * frontend/src/services/user.service.ts
 */

import apiClient from './api';
import { uploadService } from './upload.service';

export interface UserProfileData {
  firstName: string;
  lastName: string;
  avatar?: string | null;
  bio?: string;
  phone?: string;
  dateOfBirth?: string | null;
  gender?: 'male' | 'female' | 'other' | null;
}

export interface UserProfileResponse {
  user: {
    id: string;
    email: string;
    role: string;
    instructorStatus?: 'none' | 'pending' | 'approved' | 'rejected';
    status: string;
    emailVerified: boolean;
    fullName: string;
    profile: UserProfileData;
    createdAt: string;
  };
  stats: {
    enrolledCount: number;
    completedCoursesCount: number;
    createdCoursesCount: number;
  };
}

export interface UpdateProfilePayload {
  firstName?: string;
  lastName?: string;
  avatar?: string;
  bio?: string;
  phone?: string;
  dateOfBirth?: string;
  gender?: 'male' | 'female' | 'other';
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export const userService = {
  /**
   * Lấy thông tin hồ sơ và số liệu hoạt động của người dùng
   */
  getMyProfile: async () => {
    const res = await apiClient.get<any, { success: boolean; data: UserProfileResponse }>(
      '/users/profile'
    );
    return res.data;
  },

  /**
   * Cập nhật thông tin hồ sơ
   */
  updateProfile: async (data: UpdateProfilePayload) => {
    const res = await apiClient.patch<any, { success: boolean; message: string; data: any }>(
      '/users/profile',
      data
    );
    return res;
  },

  /**
   * Đổi mật khẩu
   */
  changePassword: async (data: ChangePasswordPayload) => {
    const res = await apiClient.patch<any, { success: boolean; message: string }>(
      '/users/change-password',
      data
    );
    return res;
  },

  /**
   * Tải ảnh đại diện lên Cloudflare R2 thông qua Upload API
   */
  uploadAvatar: async (file: File): Promise<string> => {
    const uploadRes = await uploadService.uploadFile(file, 'avatars');
    return uploadRes.url;
  },

  /**
   * Lấy thông tin hồ sơ công khai của Giảng viên hoặc Học viên
   */
  getPublicProfile: async (userId: string) => {
    const res = await apiClient.get<any, { success: boolean; data: any }>(
      `/users/${userId}/public-profile`
    );
    return res.data;
  },
};
