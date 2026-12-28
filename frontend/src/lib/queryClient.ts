import { QueryClient } from '@tanstack/react-query';

const NON_RETRYABLE_HTTP_STATUSES = new Set([400, 401, 403, 404, 409, 422, 429]);

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false, // Tắt tự động load lại khi chuyển qua lại giữa các tab trình duyệt
      refetchOnMount: true,        // Đồng bộ dữ liệu mới nhất khi người dùng chủ động điều hướng trang
      staleTime: 20_000,           // Giảm refetch lặp trong 20 giây khi lướt SPA; mutation vẫn invalidate tức thời
      retry: (failureCount, error: unknown) => {
        const errObj = error as { status?: number; response?: { status?: number } } | null;
        const status = errObj?.status ?? errObj?.response?.status;
        if (typeof status === 'number' && NON_RETRYABLE_HTTP_STATUSES.has(status)) {
          return false;
        }
        return failureCount < 1;
      },
    },
    mutations: {
      retry: false,
    },
  },
});
