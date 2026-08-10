import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false, // Tắt tự động load lại khi chuyển qua lại giữa các tab trình duyệt
      refetchOnMount: true,        // Đồng bộ dữ liệu mới nhất khi người dùng chủ động điều hướng trang
      staleTime: 0,
    },
  },
});
