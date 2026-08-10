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

export interface AuthResponse {
  success: boolean;
  message?: string;
  user: {
    id: string;
    email: string;
    role: 'student' | 'instructor' | 'admin' | 'super_admin';
    instructorStatus?: 'none' | 'pending' | 'approved' | 'rejected';
    name: string;
    avatarUrl?: string;
  };
  instructorStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  pendingInstructor?: boolean;
  accessToken: string;
  otp?: string;
}

export const authService = {
  login: async (credentials: LoginCredentials): Promise<AuthResponse> => {
    return apiClient.post('/auth/login', credentials);
  },

  register: async (data: RegisterCredentials): Promise<AuthResponse> => {
    return apiClient.post('/auth/register', data);
  },

  verifyEmail: async (data: { email: string; otp: string }): Promise<{ success: boolean; message: string }> => {
    return apiClient.post('/auth/verify-email', data);
  },

  resendVerificationOtp: async (data: { email: string }): Promise<{ success: boolean; message: string; otp?: string }> => {
    return apiClient.post('/auth/resend-verification-otp', data);
  },

  forgotPassword: async (data: { email: string }): Promise<{ success: boolean; message: string; otp?: string }> => {
    return apiClient.post('/auth/forgot-password', data);
  },

  resetPassword: async (data: { email: string; otp: string; newPassword: string }): Promise<{ success: boolean; message: string }> => {
    return apiClient.post('/auth/reset-password', data);
  },

  logout: async () => {
    return apiClient.post('/auth/logout');
  },
  
  getMe: async (): Promise<AuthResponse> => {
    return apiClient.get('/auth/me');
  }
};
