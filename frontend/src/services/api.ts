import axios from 'axios';
import { useAuthStore } from '../store/auth.store';
import { useToastStore } from '../store/toast.store';

// We rely on Vite's proxy for development, so the base URL is simply /api/v1
const apiClient = axios.create({
  baseURL: '/api/v1',
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
  withCredentials: true, // Crucial for sending/receiving HTTP-Only cookies (refresh token)
});

function isSingleLogoutUrl(url?: string): boolean {
  if (!url) return false;
  return /(^|\/)auth\/logout(\?|$)/.test(url);
}

function isBypassRefreshUrl(url?: string): boolean {
  if (!url) return false;
  return (
    url.includes('auth/refresh') ||
    url.includes('auth/login') ||
    url.includes('auth/register') ||
    url.includes('auth/verify-email') ||
    url.includes('auth/resend-verification-otp') ||
    url.includes('auth/forgot-password') ||
    url.includes('auth/reset-password') ||
    isSingleLogoutUrl(url)
  );
}

// Quản lý hàng đợi Refresh Token duy nhất trên toàn ứng dụng để chống race condition & Reuse Detection khi F5
let refreshPromise: Promise<string> | null = null;

export function refreshAccessToken(): Promise<string> {
  if (refreshPromise) {
    return refreshPromise;
  }

  useAuthStore.getState().setAuthInitializing(true);

  refreshPromise = axios
    .post(
      '/api/v1/auth/refresh',
      {},
      {
        withCredentials: true,
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
      }
    )
    .then((res) => {
      const newAccessToken = res.data?.accessToken;
      if (!newAccessToken || typeof newAccessToken !== 'string') {
        throw new Error('No access token returned');
      }
      // Cập nhật accessToken vào store TRƯỚC khi resolve cho các request đang chờ retry
      useAuthStore.getState().setAccessToken(newAccessToken);
      return newAccessToken;
    })
    .catch((err) => {
      // Xóa trạng thái xác thực không còn hợp lệ & kết thúc trạng thái khởi tạo phiên
      useAuthStore.getState().logout();
      throw err;
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}

// Request Interceptor: Attach Access Token (hoặc chờ khôi phục phiên nếu vừa F5)
apiClient.interceptors.request.use(
  async (config) => {
    let token = useAuthStore.getState().accessToken;
    const { isAuthenticated } = useAuthStore.getState();

    if (!token && isAuthenticated && !isBypassRefreshUrl(config.url)) {
      try {
        token = await refreshAccessToken();
      } catch {
        token = null;
      }
    }

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Helper lấy nội dung text từ error payload
export function parseErrorMessage(error: any): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (typeof error.error === 'string') return error.error;
  if (typeof error.error?.message === 'string') return error.error.message;
  if (typeof error.message === 'string') return error.message;
  return '';
}

// Response Interceptor: Handle 401, 403 & Token Refresh Rotation
apiClient.interceptors.response.use(
  (response) => response.data,
  async (error) => {
    const originalRequest = error.config;
    const errData = error.response?.data;
    const errorMsg = parseErrorMessage(errData) || error.message || '';
    const errCode = errData?.code || errData?.error?.code;

    // Nếu tài khoản bị khóa trong khi đang đăng nhập (không phải ở trang login)
    if (
      error.response?.status === 403 &&
      errCode !== 'EMAIL_NOT_VERIFIED' &&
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
      errCode === 'SESSION_REVOKED' &&
      !originalRequest?.url?.includes('auth/login')
    ) {
      useAuthStore.getState().logout();
      window.location.href = '/login';
      return Promise.reject(errData || error);
    }

    const hadAuthContext =
      Boolean(originalRequest?.headers?.Authorization) ||
      useAuthStore.getState().isAuthenticated;

    // Tự động thử Refresh Token tối đa 1 lần khi Access Token hết hạn (401)
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      hadAuthContext &&
      !isBypassRefreshUrl(originalRequest.url)
    ) {
      originalRequest._retry = true;

      try {
        const newToken = await refreshAccessToken();
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return apiClient(originalRequest);
      } catch (refreshErr) {
        return Promise.reject(errData || refreshErr);
      }
    }

    // Nếu 401 trên chính endpoint refresh hoặc retry thất bại (trừ các endpoint auth công khai)
    if (
      error.response?.status === 401 &&
      !isBypassRefreshUrl(originalRequest?.url)
    ) {
      useAuthStore.getState().logout();
    }

    return Promise.reject(errData || error);
  }
);

export default apiClient;
