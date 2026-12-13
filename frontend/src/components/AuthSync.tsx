import { useEffect, useRef } from 'react';
import axios from 'axios';
import { useQuery } from '@tanstack/react-query';
import { authService } from '@/services/auth.service';
import { useAuthStore } from '@/store/auth.store';

/**
 * Tự động khôi phục Access Token vào memory qua HttpOnly Refresh Cookie khi reload trang,
 * và đồng bộ vai trò (Role), quyền hạn của phiên làm việc hiện tại.
 */
export function AuthSync() {
  const { isAuthenticated, accessToken, setAuth, setAccessToken, logout } = useAuthStore();
  const restoredAttemptedRef = useRef(false);

  useEffect(() => {
    if (!isAuthenticated || accessToken || restoredAttemptedRef.current) return;
    restoredAttemptedRef.current = true;

    axios
      .post('/api/v1/auth/refresh', {}, { withCredentials: true })
      .then((res) => {
        const token = res.data?.accessToken;
        if (token) {
          setAccessToken(token);
        } else {
          logout();
        }
      })
      .catch(() => {
        logout();
      });
  }, [isAuthenticated, accessToken, setAccessToken, logout]);

  const { data } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => authService.getMe(),
    enabled: isAuthenticated && !!accessToken,
    refetchInterval: 8000,
    refetchOnWindowFocus: true,
    retry: false,
  });

  useEffect(() => {
    if (data?.user && data?.accessToken) {
      setAuth(data.user, data.accessToken);
    }
  }, [data, setAuth]);

  return null;
}
