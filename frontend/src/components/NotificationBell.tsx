/**
 * frontend/src/components/NotificationBell.tsx
 *
 * Chuông thông báo In-app thời gian thực trên Header kèm Dropdown tương tác.
 */

import { useState, useRef, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  CheckCircle2,
  XCircle,
  Clock,
  DollarSign,
  Wallet,
  GraduationCap,
  MessageSquare,
  Star,
  Info
} from 'lucide-react';
import { notificationService, type NotificationItem, type NotificationType } from '@/services/notification.service';
import { useAuthStore } from '@/store/auth.store';

function formatRelativeTime(dateString: string): string {
  const now = new Date();
  const date = new Date(dateString);
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffInSeconds < 60) return 'Vừa xong';
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return `${diffInMinutes} phút trước`;
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return `${diffInHours} giờ trước`;
  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 7) return `${diffInDays} ngày trước`;

  return date.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function getNotificationIcon(type: NotificationType) {
  switch (type) {
    case 'course_approved':
      return { icon: CheckCircle2, bg: 'bg-emerald-50 text-emerald-600 border-emerald-200' };
    case 'course_rejected':
      return { icon: XCircle, bg: 'bg-red-50 text-red-600 border-red-200' };
    case 'course_submitted':
      return { icon: Clock, bg: 'bg-amber-50 text-amber-600 border-amber-200' };
    case 'new_enrollment':
      return { icon: DollarSign, bg: 'bg-blue-50 text-blue-600 border-blue-200' };
    case 'payout_completed':
      return { icon: Wallet, bg: 'bg-emerald-50 text-emerald-600 border-emerald-200' };
    case 'payout_rejected':
      return { icon: XCircle, bg: 'bg-red-50 text-red-600 border-red-200' };
    case 'payout_requested':
      return { icon: Wallet, bg: 'bg-amber-50 text-amber-600 border-amber-200' };
    case 'student_passed_quiz':
      return { icon: GraduationCap, bg: 'bg-purple-50 text-purple-600 border-purple-200' };
    case 'qa_question':
    case 'qa_reply':
      return { icon: MessageSquare, bg: 'bg-indigo-50 text-indigo-600 border-indigo-200' };
    case 'course_review':
      return { icon: Star, bg: 'bg-amber-50 text-amber-600 border-amber-200' };
    default:
      return { icon: Info, bg: 'bg-slate-50 text-slate-600 border-slate-200' };
  }
}

export function NotificationBell() {
  const { isAuthenticated, accessToken } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [openedPathname, setOpenedPathname] = useState<string | null>(null);
  const isOpen = openedPathname === location.pathname;
  const setIsOpen = (next: boolean) => setOpenedPathname(next ? location.pathname : null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Đếm số lượng chưa đọc (Chỉ kích hoạt khi đã có accessToken trong RAM)
  const { data: unreadCount = 0 } = useQuery({
    queryKey: ['notifications-unread-count'],
    queryFn: () => notificationService.getUnreadCount(),
    enabled: !!isAuthenticated && !!accessToken,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });

  // Lấy danh sách thông báo
  const { data: notifications = [], isLoading } = useQuery({
    queryKey: ['notifications-list'],
    queryFn: () => notificationService.getMyNotifications(20),
    enabled: !!isAuthenticated && !!accessToken && isOpen,
    refetchInterval: isOpen ? 30000 : false,
    refetchIntervalInBackground: false,
  });

  // Mutation Đánh dấu 1 thông báo là đã đọc
  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationService.markAsRead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
    },
  });

  // Mutation Đánh dấu tất cả là đã đọc
  const markAllReadMutation = useMutation({
    mutationFn: () => notificationService.markAllAsRead(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
    },
  });

  // Đóng dropdown khi click ra ngoài
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setOpenedPathname(null);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  if (!isAuthenticated) return null;

  const handleNotificationClick = (item: NotificationItem) => {
    if (!item.isRead) {
      markReadMutation.mutate(item._id);
    }
    setIsOpen(false);
    if (item.link && item.link.startsWith('/')) {
      navigate(item.link, { state: { highlightNonce: Date.now() } });
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Nút Chuông Icon */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="relative p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors focus:outline-none cursor-pointer"
        aria-label="Thông báo"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 min-w-[18px] h-[18px] bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center px-1 animate-in zoom-in duration-150 shadow-xs">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[calc(100vw-1rem)] bg-white rounded-2xl shadow-xl border border-slate-200 z-50 overflow-hidden animate-in fade-in zoom-in duration-150">
          {/* Header của Dropdown */}
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
            <div className="flex items-center gap-2">
              <h4 className="font-bold text-sm text-slate-900">Thông báo</h4>
              {unreadCount > 0 && (
                <span className="bg-red-100 text-red-700 text-[11px] font-bold px-2 py-0.2 rounded-full">
                  {unreadCount} mới
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                onClick={() => markAllReadMutation.mutate()}
                disabled={markAllReadMutation.isPending}
                className="text-[11px] text-blue-600 hover:text-blue-700 font-semibold flex items-center gap-1 hover:underline cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Đọc tất cả
              </button>
            )}
          </div>

          {/* Danh sách Thông báo */}
          <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
            {isLoading ? (
              <div className="py-8 text-center text-xs text-slate-400">Đang tải thông báo...</div>
            ) : notifications.length === 0 ? (
              <div className="py-12 text-center text-slate-400 space-y-2">
                <Bell className="w-8 h-8 mx-auto text-slate-300" />
                <p className="text-xs font-medium">Bạn chưa có thông báo nào.</p>
              </div>
            ) : (
              notifications.map((item) => {
                const { icon: IconComp, bg } = getNotificationIcon(item.type);

                return (
                  <div
                    key={item._id}
                    onClick={() => handleNotificationClick(item)}
                    className={`p-3.5 flex items-start gap-3 hover:bg-slate-50 transition-colors cursor-pointer text-left relative ${!item.isRead ? 'bg-blue-50/40' : ''
                      }`}
                  >
                    {/* Icon loại thông báo */}
                    <div className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${bg}`}>
                      <IconComp className="w-4 h-4" />
                    </div>

                    {/* Nội dung thông báo */}
                    <div className="flex-1 min-w-0 pr-2">
                      <div className="flex items-center justify-between gap-1">
                        <h5 className={`text-xs truncate ${!item.isRead ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}`}>
                          {item.title}
                        </h5>
                        <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2 leading-relaxed">
                        {item.message}
                      </p>
                    </div>

                    {/* Chấm tròn chưa đọc */}
                    {!item.isRead && (
                      <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0 self-center" />
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Footer: Xem tất cả thông báo */}
          <div className="border-t border-slate-100 bg-slate-50/70 p-2">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                navigate('/notifications');
              }}
              className="w-full py-1.5 rounded-xl text-xs font-semibold text-blue-600 hover:text-blue-700 hover:bg-blue-50/80 transition-colors cursor-pointer"
            >
              Xem tất cả thông báo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
