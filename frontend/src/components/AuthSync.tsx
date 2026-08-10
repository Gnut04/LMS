import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { authService } from '@/services/auth.service';
import { useAuthStore } from '@/store/auth.store';

/**
 * Tự động đồng bộ vai trò (Role), quyền hạn và phiên làm việc
 * khi Admin phân quyền hoặc cập nhật tài khoản mà không cần học viên phải đăng xuất.
 */
export function AuthSync() {
  const { isAuthenticated, accessToken, setAuth } = useAuthStore();

  const { data } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => authService.getMe(),
    enabled: isAuthenticated && !!accessToken,
    refetchInterval: 8000, // Tự động kiểm tra quyền mỗi 8 giây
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
