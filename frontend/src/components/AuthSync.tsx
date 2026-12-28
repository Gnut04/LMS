import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { refreshAccessToken } from '@/services/api';
import { authService } from '@/services/auth.service';
import { useAuthStore } from '@/store/auth.store';

/**
 * Tự động khôi phục Access Token vào memory qua HttpOnly Refresh Cookie khi reload trang
 * bằng đúng singleton refreshAccessToken(), tránh gọi trùng lặp song song.
 */
export function AuthSync() {
  const { isAuthenticated, accessToken, setAuth, setAuthInitializing } = useAuthStore();
  const restoredAttemptedRef = useRef(false);

  useEffect(() => {
    if (!isAuthenticated) {
      restoredAttemptedRef.current = false;
      setAuthInitializing(false);
      return;
    }

    if (accessToken) {
      setAuthInitializing(false);
      return;
    }

    if (restoredAttemptedRef.current) return;
    restoredAttemptedRef.current = true;

    refreshAccessToken().catch(() => {
      // refreshAccessToken() đã tự động xóa trạng thái auth không hợp lệ và tắt isAuthInitializing
    });
  }, [isAuthenticated, accessToken, setAuthInitializing]);

  const { data } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => authService.getMe(),
    enabled: isAuthenticated && !!accessToken,
    refetchInterval: 60000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    retry: false,
  });

  useEffect(() => {
    if (data?.user && data?.accessToken) {
      setAuth(data.user, data.accessToken);
    }
  }, [data, setAuth]);

  return null;
}
