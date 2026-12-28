import axios from 'axios';
import { queryClient } from '../lib/queryClient';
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

function readHeaderCaseInsensitive(headers: any, name: string): string | null {
  if (!headers) return null;
  if (typeof headers.get === 'function') {
    const val = headers.get(name);
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  if (typeof headers === 'object') {
    const targetLower = name.toLowerCase();
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === targetLower) {
        const raw = headers[key];
        const str = Array.isArray(raw) ? raw[0] : raw;
        if (typeof str === 'string' && str.trim()) return str.trim();
        if (typeof str === 'number' && Number.isFinite(str)) return String(str);
      }
    }
  }
  return null;
}

/**
 * Trích xuất số giây cần chờ trước khi thử lại từ chuẩn HTTP Retry-After,
 * IETF draft-7 RateLimit (`limit=..., remaining=..., reset=<seconds>`), hoặc RateLimit-Reset.
 */
export function extractRetryAfterSeconds(headers: any): number | null {
  if (!headers) return null;

  // 1. Chuẩn Retry-After (số giây hoặc HTTP-date)
  const retryAfterRaw = readHeaderCaseInsensitive(headers, 'retry-after');
  if (retryAfterRaw) {
    if (/^\d+(\.\d+)?$/.test(retryAfterRaw)) {
      const secs = Math.ceil(Number(retryAfterRaw));
      if (secs > 0) return secs;
    } else {
      const targetTimeMs = Date.parse(retryAfterRaw);
      if (!Number.isNaN(targetTimeMs)) {
        const diffSecs = Math.ceil((targetTimeMs - Date.now()) / 1000);
        if (diffSecs > 0) return diffSecs;
      }
    }
  }

  // 2. Chuẩn IETF draft-7 RateLimit (`limit=1000, remaining=0, reset=842` hoặc `;t=842`)
  const rateLimitRaw = readHeaderCaseInsensitive(headers, 'ratelimit');
  if (rateLimitRaw) {
    const resetMatch = rateLimitRaw.match(/\breset=(\d+)/i) || rateLimitRaw.match(/;t=(\d+)/i);
    if (resetMatch?.[1]) {
      const secs = Math.ceil(Number(resetMatch[1]));
      if (Number.isFinite(secs) && secs > 0) return secs;
    }
  }

  // 3. Fallback RateLimit-Reset (số giây delta hoặc Unix epoch seconds)
  const rateLimitResetRaw = readHeaderCaseInsensitive(headers, 'ratelimit-reset');
  if (rateLimitResetRaw && /^\d+(\.\d+)?$/.test(rateLimitResetRaw)) {
    const num = Number(rateLimitResetRaw);
    if (Number.isFinite(num) && num > 0) {
      const secs = num > 1_000_000_000 ? Math.ceil(num - Date.now() / 1000) : Math.ceil(num);
      if (secs > 0) return secs;
    }
  }

  return null;
}

function buildRejectedApiError(axiosError: any): any {
  const status = axiosError?.response?.status ?? axiosError?.status;
  const retryAfterSeconds =
    axiosError?.retryAfterSeconds ?? extractRetryAfterSeconds(axiosError?.response?.headers);
  const errData = axiosError?.response?.data;

  if (errData && typeof errData === 'object' && !Array.isArray(errData)) {
    return {
      ...errData,
      ...(typeof status === 'number' ? { status } : {}),
      ...(typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0
        ? { retryAfterSeconds }
        : {}),
    };
  }

  if (axiosError && typeof axiosError === 'object') {
    if (typeof status === 'number') {
      axiosError.status = status;
    }
    if (typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0) {
      axiosError.retryAfterSeconds = retryAfterSeconds;
    }
    return axiosError;
  }

  return errData || axiosError;
}

// Quản lý hàng đợi Refresh Token duy nhất + phối hợp đa tab (Web Locks + BroadcastChannel)
let refreshPromise: Promise<string> | null = null;
let lastTokenRefreshedAt = 0;

const authSyncChannel: BroadcastChannel | null =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lms-auth-sync') : null;

if (authSyncChannel) {
  authSyncChannel.onmessage = (event: MessageEvent) => {
    const msg = event.data as { type?: string; accessToken?: string; at?: number } | null;
    if (!msg) return;
    if (msg.type === 'TOKEN_REFRESHED' && typeof msg.accessToken === 'string' && msg.accessToken) {
      lastTokenRefreshedAt = typeof msg.at === 'number' ? msg.at : Date.now();
      useAuthStore.getState().setAccessToken(msg.accessToken);
    } else if (msg.type === 'LOGOUT') {
      lastTokenRefreshedAt = 0;
      useAuthStore.getState().logout();
      queryClient.clear();
    }
  };
}

export function broadcastAuthLogout(): void {
  lastTokenRefreshedAt = 0;
  try {
    authSyncChannel?.postMessage({ type: 'LOGOUT' });
  } catch {
    // Bỏ qua nếu kênh đã đóng
  }
}

async function performSingleRefreshRequest(): Promise<string> {
  // Nếu tab khác vừa làm mới accessToken thành công trong 8 giây qua, dùng lại luôn tránh gọi trùng gây Reuse Detection
  const currentStoreToken = useAuthStore.getState().accessToken;
  if (currentStoreToken && Date.now() - lastTokenRefreshedAt < 8000) {
    useAuthStore.getState().setAuthInitializing(false);
    return currentStoreToken;
  }

  const res = await axios.post(
    '/api/v1/auth/refresh',
    {},
    {
      withCredentials: true,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
    }
  );

  const newAccessToken = res.data?.accessToken;
  if (!newAccessToken || typeof newAccessToken !== 'string') {
    throw new Error('No access token returned');
  }

  const now = Date.now();
  lastTokenRefreshedAt = now;
  useAuthStore.getState().setAccessToken(newAccessToken);
  try {
    authSyncChannel?.postMessage({
      type: 'TOKEN_REFRESHED',
      accessToken: newAccessToken,
      at: now,
    });
  } catch {
    // Bỏ qua nếu kênh đã đóng
  }
  return newAccessToken;
}

export function refreshAccessToken(): Promise<string> {
  if (refreshPromise) {
    return refreshPromise;
  }

  useAuthStore.getState().setAuthInitializing(true);

  const executeRefresh = async (): Promise<string> => {
    const webLocks = typeof navigator !== 'undefined' ? (navigator as any).locks : undefined;
    if (webLocks && typeof webLocks.request === 'function') {
      return webLocks.request('lms-auth-refresh', async () => performSingleRefreshRequest());
    }
    return performSingleRefreshRequest();
  };

  refreshPromise = executeRefresh()
    .catch((err) => {
      const refreshStatus = err?.response?.status ?? err?.status;
      if (refreshStatus === 401 || refreshStatus === 403) {
        // Chỉ xóa phiên khi Refresh Token thực sự hết hạn, không hợp lệ hoặc bị thu hồi
        useAuthStore.getState().logout();
        queryClient.clear();
        broadcastAuthLogout();
      } else {
        // Gặp lỗi tạm thời (429 Rate Limit, 5xx, rớt mạng): giữ nguyên phiên đăng nhập của người dùng
        useAuthStore.getState().setAuthInitializing(false);
      }
      throw buildRejectedApiError(err);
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
      // Nếu refresh thất bại tạm thời (429/5xx/mất mạng), reject ngay để không gửi request trần gây gọi refresh lần 2
      token = await refreshAccessToken();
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

/**
 * Helper trích xuất mã lỗi chuẩn từ cả payload đã unwrap lẫn AxiosError gốc
 */
export function extractErrorCode(error: any): string {
  if (!error || typeof error !== 'object') return '';
  const payload = error.response?.data ?? error;
  if (typeof payload?.code === 'string') return payload.code;
  if (typeof payload?.error?.code === 'string') return payload.error.code;
  return '';
}

function extractRawErrorMessage(error: any): string {
  if (!error) return '';
  if (typeof error === 'string') return error;

  const payload = error?.response?.data ?? error;
  if (typeof payload === 'string') return payload;
  if (typeof payload?.error === 'string') return payload.error;

  if (payload?.error && typeof payload.error === 'object') {
    const details = payload.error.details;
    if (details && typeof details === 'object') {
      const firstKey = Object.keys(details)[0];
      const firstDetailList = firstKey ? details[firstKey] : null;
      if (Array.isArray(firstDetailList) && typeof firstDetailList[0] === 'string') {
        return firstDetailList[0];
      }
    }
    if (typeof payload.error.message === 'string') {
      return payload.error.message;
    }
  }

  if (typeof payload?.message === 'string') return payload.message;
  if (typeof error?.message === 'string') return error.message;
  return '';
}

function formatRetryWaitVi(seconds: number): string {
  if (seconds >= 60) {
    return `${Math.ceil(seconds / 60)} phút`;
  }
  return `${Math.max(1, Math.ceil(seconds))} giây`;
}

/**
 * Helper trích xuất chuỗi thông báo lỗi an toàn (luôn trả về string, không bao giờ trả về Object)
 * Kèm định dạng thời gian chờ thân thiện khi nhận HTTP 429 Rate Limit.
 */
export function parseErrorMessage(error: any): string {
  const baseMessage = extractRawErrorMessage(error);
  if (!error || typeof error !== 'object') {
    return baseMessage;
  }

  const status = error?.status ?? error?.response?.status;
  const errCode = extractErrorCode(error);
  const isRateLimited =
    status === 429 ||
    errCode === 'RATE_LIMIT_EXCEEDED' ||
    errCode.endsWith('_RATE_LIMIT_EXCEEDED');

  if (!isRateLimited) {
    return baseMessage;
  }

  const retrySeconds =
    typeof error?.retryAfterSeconds === 'number' && error.retryAfterSeconds > 0
      ? error.retryAfterSeconds
      : extractRetryAfterSeconds(error?.response?.headers);

  const fallbackRateLimitMsg = baseMessage || 'Quá nhiều yêu cầu. Vui lòng thử lại sau.';
  if (!retrySeconds || retrySeconds <= 0) {
    return fallbackRateLimitMsg;
  }

  // Tránh lặp chuỗi nếu thông báo gốc đã nêu rõ số giây/phút chờ
  if (
    /\d+\s*(giây|phút|giờ|seconds?|minutes?)/i.test(fallbackRateLimitMsg) ||
    /\(thử lại sau/i.test(fallbackRateLimitMsg)
  ) {
    return fallbackRateLimitMsg;
  }

  return `${fallbackRateLimitMsg} (thử lại sau ${formatRetryWaitVi(retrySeconds)})`;
}

// Response Interceptor: Handle 401, 403, 429 Metadata & Token Refresh Rotation
apiClient.interceptors.response.use(
  (response) => response.data,
  async (error) => {
    const originalRequest = error.config;
    const rejectedError = buildRejectedApiError(error);
    const errorMsg = parseErrorMessage(rejectedError);
    const errCode = extractErrorCode(rejectedError);

    // Chỉ tự động đăng xuất trên 403 khi tài khoản thực sự bị khóa (ACCOUNT_BANNED), tránh bắt nhầm chữ "khóa" trong "khóa học"
    const isAccountBanned =
      errCode === 'ACCOUNT_BANNED' ||
      /tài khoản.*bị khóa|account.*banned/i.test(errorMsg);

    if (
      error.response?.status === 403 &&
      errCode !== 'EMAIL_NOT_VERIFIED' &&
      isAccountBanned &&
      !originalRequest?.url?.includes('auth/login')
    ) {
      useAuthStore.getState().logout();
      queryClient.clear();
      useToastStore
        .getState()
        .addToast(errorMsg || 'Tài khoản của bạn đã bị khóa bởi Quản trị viên.', 'error');
      window.location.href = '/login';
      return Promise.reject(rejectedError);
    }

    // Nếu phiên bị thu hồi do đăng nhập quá 3 thiết bị hoặc bị thu hồi bảo mật
    if (
      error.response?.status === 401 &&
      errCode === 'SESSION_REVOKED' &&
      !originalRequest?.url?.includes('auth/login')
    ) {
      useAuthStore.getState().logout();
      queryClient.clear();
      window.location.href = '/login';
      return Promise.reject(rejectedError);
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
      } catch (refreshErr: any) {
        const refreshStatus = refreshErr?.status ?? refreshErr?.response?.status;
        if (refreshStatus === 401 || refreshStatus === 403) {
          queryClient.clear();
          return Promise.reject(rejectedError);
        }
        // Nếu refresh thất bại tạm thời do 429 hoặc mất mạng, trả đúng lỗi tạm thời và không xóa phiên
        return Promise.reject(refreshErr);
      }
    }

    // Nếu 401 trực tiếp trên endpoint không bypass (khi retry đã chạy hoặc không có auth context hợp lệ)
    if (
      error.response?.status === 401 &&
      !isBypassRefreshUrl(originalRequest?.url)
    ) {
      useAuthStore.getState().logout();
      queryClient.clear();
    }

    return Promise.reject(rejectedError);
  }
);

export default apiClient;
