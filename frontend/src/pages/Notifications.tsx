import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import {
  notificationService,
  type NotificationItem,
  type NotificationType,
} from '@/services/notification.service';
import { useAuthStore } from '@/store/auth.store';
import { parseErrorMessage } from '@/services/api';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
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
  Info,
  Trash2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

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

export function Notifications() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isAuthenticated, accessToken, isAuthInitializing } = useAuthStore();

  const [filterTab, setFilterTab] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const limit = 15;

  useEffect(() => {
    if (!isAuthInitializing && !isAuthenticated) {
      navigate('/login');
    }
  }, [isAuthInitializing, isAuthenticated, navigate]);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['notifications-page', filterTab, page],
    queryFn: () =>
      notificationService.getNotifications({
        page,
        limit,
        unreadOnly: filterTab === 'unread',
      }),
    enabled: isAuthenticated && !!accessToken,
  });

  const pagination = data?.pagination || { total: 0, page: 1, limit, totalPages: 1 };
  const serverTotalPages = data?.pagination?.totalPages;

  useEffect(() => {
    if (!isLoading && !isFetching && typeof serverTotalPages === 'number' && serverTotalPages >= 1 && page > serverTotalPages) {
      setPage(serverTotalPages);
    }
  }, [isLoading, isFetching, serverTotalPages, page]);

  const invalidateAllNotificationQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['notifications-page'] });
    queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
    queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
  };

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationService.markAsRead(id),
    onSuccess: invalidateAllNotificationQueries,
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể đánh dấu đã đọc.');
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => notificationService.markAllAsRead(),
    onSuccess: (res) => {
      invalidateAllNotificationQueries();
      toast.success(res.message || 'Đã đánh dấu tất cả thông báo là đã đọc.');
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể cập nhật trạng thái thông báo.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => notificationService.deleteNotification(id),
    onSuccess: () => {
      invalidateAllNotificationQueries();
      toast.success('Đã xóa thông báo.');
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể xóa thông báo.');
    },
  });

  if (isAuthInitializing || (!isAuthenticated && !accessToken)) {
    return null;
  }

  const notifications: NotificationItem[] = data?.data || [];
  const unreadCount = data?.unreadCount ?? 0;

  const handleOpenNotification = (item: NotificationItem) => {
    if (!item.isRead) {
      markReadMutation.mutate(item._id);
    }
    if (item.link && item.link.startsWith('/')) {
      navigate(item.link, { state: { highlightNonce: Date.now() } });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <Header />

      {/* Hero Header */}
      <section className="bg-slate-900 text-white py-10 px-4 border-b border-slate-800">
        <div className="container mx-auto max-w-4xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-blue-400 text-xs font-semibold uppercase tracking-wider mb-2">
              <Bell className="w-4 h-4" />
              <span>Trung tâm thông báo</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Lịch sử thông báo
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              Cập nhật tiến độ học tập, giao dịch khóa học, hỏi đáp và thông báo hệ thống.
            </p>
          </div>

          {unreadCount > 0 && (
            <Button
              type="button"
              onClick={() => markAllReadMutation.mutate()}
              disabled={markAllReadMutation.isPending}
              className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold self-start sm:self-auto"
            >
              <CheckCheck className="w-4 h-4 mr-1.5" />
              {markAllReadMutation.isPending ? 'Đang xử lý...' : `Đánh dấu tất cả đã đọc (${unreadCount})`}
            </Button>
          )}
        </div>
      </section>

      <main className="container mx-auto max-w-4xl px-4 py-8 flex-1 space-y-5">
        {/* Filter Tabs */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setFilterTab('all');
              setPage(1);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
              filterTab === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            Tất cả
          </button>
          <button
            type="button"
            onClick={() => {
              setFilterTab('unread');
              setPage(1);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 ${
              filterTab === 'unread'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <span>Chưa đọc</span>
            {unreadCount > 0 && (
              <span
                className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                  filterTab === 'unread'
                    ? 'bg-white/20 text-white'
                    : 'bg-red-100 text-red-700'
                }`}
              >
                {unreadCount}
              </span>
            )}
          </button>
        </div>

        {/* Notifications List */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
          {isLoading ? (
            <div className="py-16 text-center space-y-3">
              <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs text-slate-500">Đang tải danh sách thông báo...</p>
            </div>
          ) : notifications.length === 0 ? (
            <div className="py-16 px-6 text-center text-slate-400 space-y-2">
              <Bell className="w-10 h-10 mx-auto text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                {filterTab === 'unread'
                  ? 'Bạn đã đọc hết tất cả thông báo!'
                  : 'Bạn chưa có thông báo nào.'}
              </p>
              <p className="text-xs text-slate-400">
                Mọi cập nhật mới về khóa học, đơn hàng và tương tác sẽ xuất hiện tại đây.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((item) => {
                const { icon: IconComp, bg } = getNotificationIcon(item.type);
                return (
                  <div
                    key={item._id}
                    className={`p-4 sm:p-5 flex items-start gap-3.5 transition-colors hover:bg-slate-50 ${
                      !item.isRead ? 'bg-blue-50/40' : ''
                    }`}
                  >
                    <div
                      onClick={() => handleOpenNotification(item)}
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer ${bg}`}
                    >
                      <IconComp className="w-5 h-5" />
                    </div>

                    <div
                      onClick={() => handleOpenNotification(item)}
                      className="flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <h3
                          className={`text-sm ${
                            !item.isRead
                              ? 'font-bold text-slate-900'
                              : 'font-semibold text-slate-700'
                          }`}
                        >
                          {item.title}
                        </h3>
                        {!item.isRead && (
                          <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">{item.message}</p>
                      <span className="text-[11px] text-slate-400 mt-1.5 block">
                        {new Date(item.createdAt).toLocaleString('vi-VN')}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(item._id)}
                      disabled={deleteMutation.isPending}
                      className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                      title="Xóa thông báo"
                      aria-label="Xóa thông báo"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {pagination.totalPages > 1 && (
            <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 bg-slate-50/50">
              <span>
                Trang <strong>{pagination.page}</strong> / {pagination.totalPages} ({pagination.total} thông báo)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-2.5 rounded-lg text-xs"
                >
                  <ChevronLeft className="w-3.5 h-3.5 mr-1" /> Trước
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="h-8 px-2.5 rounded-lg text-xs"
                >
                  Sau <ChevronRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
