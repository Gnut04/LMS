/**
 * frontend/src/store/toast.store.ts
 *
 * Quản lý trạng thái thông báo Toast toàn hệ thống (Zustand).
 */

import { create } from 'zustand';

export type ToastType = 'success' | 'warning' | 'error' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
  duration?: number;
}

interface ToastState {
  toasts: ToastItem[];
  addToast: (message: string, type?: ToastType, duration?: number) => void;
  removeToast: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  addToast: (message, type = 'info', duration = 3500) => {
    const id = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const newToast: ToastItem = { id, message, type, duration };

    set((state) => ({
      toasts: [...state.toasts, newToast],
    }));

    if (duration > 0) {
      setTimeout(() => {
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      }, duration);
    }
  },
  removeToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },
}));

// Helper tiện ích gọi ở bất kỳ đâu
export const toast = {
  success: (message: string, duration = 3500) => useToastStore.getState().addToast(message, 'success', duration),
  warning: (message: string, duration = 3500) => useToastStore.getState().addToast(message, 'warning', duration),
  error: (message: string, duration = 4000) => useToastStore.getState().addToast(message, 'error', duration),
  info: (message: string, duration = 3500) => useToastStore.getState().addToast(message, 'info', duration),
};
