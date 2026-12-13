import axios from 'axios';
import { useAuthStore } from '../store/auth.store';
import { useToastStore } from '../store/toast.store';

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

// Quản lý hàng đợi Refresh Token để tránh gọi trùng lặp đồng thời (race condition)
let refreshPromise: Promise<string> | null = null;

// Response Interceptor: Handle 401, 403 & Token Refresh Rotation
apiClient.interceptors.response.use(
  (response) => response.data,
  async (error) => {
    const originalRequest = error.config;
    const errData = error.response?.data;
    const errorMsg = parseErrorMessage(errData) || error.message || '';

    // Nếu tài khoản bị khóa trong khi đang đăng nhập (không phải ở trang login)
    if (
      error.response?.status === 403 &&
      (errorMsg.includes('khóa') || errorMsg.includes('banned')) &&
      !originalRequest?.url?.includes('auth/login')
    ) {
      useAuthStore.getState().logout();
      useToastStore
        .getState()
        .addToast(errorMsg || 'Tài khoản của bạn đã bị khóa bởi Quản trị viên.', 'error');
      window.location.href = '/login';
      return Promise.reject(errData || error);
    }

    // Nếu phiên bị thu hồi do đăng nhập quá 3 thiết bị hoặc bị thu hồi bảo mật
    if (
      error.response?.status === 401 &&
      errData?.code === 'SESSION_REVOKED' &&
      !originalRequest?.url?.includes('auth/login')
    ) {
      useAuthStore.getState().logout();
      window.location.href = '/login';
      return Promise.reject(errData || error);
    }

    // Tự động thử Refresh Token 1 lần khi Access Token hết hạn (401)
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('auth/refresh') &&
      !originalRequest.url?.includes('auth/login') &&
      !originalRequest.url?.includes('auth/register')
    ) {
      originalRequest._retry = true;

      try {
        if (!refreshPromise) {
          refreshPromise = axios
            .post('/api/v1/auth/refresh', {}, { withCredentials: true })
            .then((res) => {
              const newAccessToken = res.data?.accessToken;
              if (!newAccessToken) {
                throw new Error('No access token returned');
              }
              useAuthStore.getState().setAccessToken(newAccessToken);
              return newAccessToken as string;
            })
            .finally(() => {
              refreshPromise = null;
            });
        }

        const newToken = await refreshPromise;
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return apiClient(originalRequest);
      } catch (refreshErr) {
        useAuthStore.getState().logout();
        return Promise.reject(errData || refreshErr);
      }
    }

    // Nếu 401 trên chính endpoint refresh hoặc retry thất bại
    if (
      error.response?.status === 401 &&
      !originalRequest?.url?.includes('auth/login')
    ) {
      useAuthStore.getState().logout();
    }

    return Promise.reject(errData || error);
  }
);

export default apiClient;
