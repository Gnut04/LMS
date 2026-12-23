import apiClient from './api';

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface RegisterCredentials {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role?: 'student' | 'instructor';
}

export interface AuthUser {
  id: string;
  email: string;
  role: 'student' | 'instructor' | 'admin' | 'super_admin';
  instructorStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  name: string;
  avatarUrl?: string;
}

export interface RegisterResponse {
  success: boolean;
  message: string;
  user: {
    id: string;
    email: string;
    role: 'student' | 'instructor' | 'admin' | 'super_admin';
    instructorStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  };
  instructorStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  pendingInstructor?: boolean;
}

export interface LoginResponse {
  success: boolean;
  message?: string;
  accessToken: string;
  user: AuthUser;
}

export type AuthResponse = LoginResponse;

export interface BasicActionResponse {
  success: boolean;
  message: string;
}

export interface ActiveSession {
  sessionId: string;
  userAgent: string;
  ip: string;
  createdAt: string;
  lastRotatedAt?: string;
  expiresAt: string;
  isCurrent: boolean;
}

export const authService = {
  login: async (credentials: LoginCredentials): Promise<LoginResponse> => {
    return apiClient.post('/auth/login', credentials);
  },

  register: async (data: RegisterCredentials): Promise<RegisterResponse> => {
    return apiClient.post('/auth/register', data);
  },

  verifyEmail: async (data: { email: string; otp: string }): Promise<BasicActionResponse & { emailVerified?: boolean }> => {
    return apiClient.post('/auth/verify-email', data);
  },

  resendVerificationOtp: async (data: { email: string }): Promise<BasicActionResponse> => {
    return apiClient.post('/auth/resend-verification-otp', data);
  },

  forgotPassword: async (data: { email: string }): Promise<BasicActionResponse> => {
    return apiClient.post('/auth/forgot-password', data);
  },

  resetPassword: async (data: { email: string; otp: string; newPassword: string }): Promise<BasicActionResponse> => {
    return apiClient.post('/auth/reset-password', data);
  },

  logout: async (): Promise<BasicActionResponse> => {
    return apiClient.post('/auth/logout');
  },

  logoutAll: async (): Promise<BasicActionResponse> => {
    return apiClient.post('/auth/logout-all');
  },

  getMe: async (): Promise<LoginResponse> => {
    return apiClient.get('/auth/me');
  },

  getSessions: async (): Promise<{ success: boolean; data: ActiveSession[] }> => {
    return apiClient.get('/auth/sessions');
  },

  revokeSession: async (sessionId: string): Promise<BasicActionResponse & { sessionId?: string }> => {
    return apiClient.delete(`/auth/sessions/${sessionId}`);
  },
};
