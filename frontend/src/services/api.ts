import axios from 'axios';
import { useAuthStore } from '../store/auth.store';

// We rely on Vite's proxy for development, so the base URL is simply /api/v1
const apiClient = axios.create({
  baseURL: '/api/v1',
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true, // Crucial for sending/receiving HTTP-Only cookies (refresh token)
});

// Request Interceptor: Attach Access Token
apiClient.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
}, (error) => {
  return Promise.reject(error);
});

// Helper lấy nội dung text từ error payload
export function parseErrorMessage(error: any): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (typeof error.error === 'string') return error.error;
  if (typeof error.error?.message === 'string') return error.error.message;
  if (typeof error.message === 'string') return error.message;
  return '';
}

// Response Interceptor: Handle 401, 403 & Token Refresh
apiClient.interceptors.response.use(
  (response) => response.data,
  async (error) => {
    const errData = error.response?.data;
    const errorMsg = parseErrorMessage(errData) || error.message || '';

    // Nếu tài khoản bị khóa trong khi đang đăng nhập (không phải ở trang login)
    if (
      error.response?.status === 403 &&
      (errorMsg.includes('khóa') || errorMsg.includes('banned')) &&
      !error.config?.url?.includes('auth/login')
    ) {
      useAuthStore.getState().logout();
      alert(errorMsg || 'Tài khoản của bạn đã bị khóa bởi Quản trị viên.');
      window.location.href = '/login';
      return Promise.reject(errData || error);
    }

    // Nếu 401 hết hạn phiên và không phải trang login/refresh
    if (
      error.response?.status === 401 &&
      !error.config?.url?.includes('auth/refresh') &&
      !error.config?.url?.includes('auth/login')
    ) {
      useAuthStore.getState().logout();
    }

    return Promise.reject(errData || error);
  }
);

export default apiClient;
