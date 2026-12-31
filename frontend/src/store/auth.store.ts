import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { queryClient } from '@/lib/queryClient';

export interface User {
  id: string;
  email: string;
  role: 'student' | 'instructor' | 'admin' | 'super_admin';
  instructorStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  instructorRejectionReason?: string | null;
  name: string;
  avatarUrl?: string;
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isAuthInitializing: boolean;
  setAuth: (user: User, accessToken: string) => void;
  setAccessToken: (accessToken: string) => void;
  setAuthInitializing: (initializing: boolean) => void;
  setUser: (user: User) => void;
  logout: () => void;
  syncLogoutFromStorage: () => void;
  syncUserFromStorage: (user: User) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      isAuthenticated: false,
      isAuthInitializing: false,
      setAuth: (user, accessToken) => {
        const prevUser = get().user;
        if (prevUser?.id && prevUser.id !== user.id) {
          queryClient.clear();
        }
        set({ user, accessToken, isAuthenticated: true, isAuthInitializing: false });
      },
      setAccessToken: (accessToken) => {
        set({ accessToken, isAuthenticated: true, isAuthInitializing: false });
      },
      setAuthInitializing: (initializing) => {
        set({ isAuthInitializing: initializing });
      },
      setUser: (user) => {
        set({ user });
      },
      logout: () => {
        queryClient.clear(); // Xóa sạch dữ liệu bài học/tiến độ khi đăng xuất
        set({
          user: null,
          accessToken: null,
          isAuthenticated: false,
          isAuthInitializing: false,
        });
      },
      syncLogoutFromStorage: () => {
        queryClient.clear();
        set({
          user: null,
          accessToken: null,
          isAuthenticated: false,
          isAuthInitializing: false,
        });
      },
      syncUserFromStorage: (user) => {
        queryClient.clear();
        set({
          user,
          accessToken: null,
          isAuthenticated: true,
          isAuthInitializing: true,
        });
      },
    }),
    {
      name: 'lms-auth',
      // Chỉ lưu thông tin hiển thị tối thiểu; tuyệt đối không lưu accessToken vào localStorage
      partialize: (state) => ({
        user: state.user,
        isAuthenticated: state.isAuthenticated,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        if (state.isAuthenticated && !state.accessToken) {
          state.setAuthInitializing(true);
        } else {
          state.setAuthInitializing(false);
        }
      },
    }
  )
);
