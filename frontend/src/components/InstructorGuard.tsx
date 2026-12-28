/**
 * frontend/src/components/InstructorGuard.tsx
 *
 * Route Guard dùng chung cho toàn bộ các trang /instructor/*
 * Kiểm soát quyền truy cập và hiển thị màn hình chờ duyệt (Pending Approval)
 */

import { useEffect, useState } from 'react';
import { Outlet, useNavigate, Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth.store';
import { userService } from '@/services/user.service';
import { authService } from '@/services/auth.service';
import { parseErrorMessage, refreshAccessToken } from '@/services/api';
import { toast } from '@/store/toast.store';
import { Header } from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Clock, GraduationCap, ArrowLeft, XCircle, Send, RefreshCw } from 'lucide-react';

export function InstructorGuard() {
  const navigate = useNavigate();
  const { isAuthenticated, accessToken, isAuthInitializing, user, setUser, setAuth } = useAuthStore();
  const [reapplyBio, setReapplyBio] = useState('');
  const [reapplyPhone, setReapplyPhone] = useState('');
  const [isRetryingSession, setIsRetryingSession] = useState(false);

  const handleRetrySessionRestore = async () => {
    if (isRetryingSession) return;
    setIsRetryingSession(true);
    try {
      await refreshAccessToken();
      const me = await authService.getMe();
      if (me?.user && me?.accessToken) {
        setAuth(me.user, me.accessToken);
      }
    } catch (err) {
      toast.error(parseErrorMessage(err) || 'Không thể kết nối lại phiên đăng nhập. Vui lòng thử lại.');
    } finally {
      setIsRetryingSession(false);
    }
  };

  const reapplyMutation = useMutation({
    mutationFn: () =>
      userService.applyInstructor({
        bio: reapplyBio.trim() || undefined,
        phone: reapplyPhone.trim() || undefined,
      }),
    onSuccess: (res) => {
      toast.success(res.message || 'Đã gửi duyệt lại hồ sơ Giảng viên thành công!');
      if (user) {
        setUser({
          ...user,
          instructorStatus: 'pending',
          instructorRejectionReason: null,
        });
      }
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Không thể gửi duyệt lại hồ sơ');
    },
  });

  const isInstructorOrAdmin =
    user?.role === 'instructor' ||
    user?.role === 'admin' ||
    (user?.role as string) === 'super_admin';

  const isPending =
    !isInstructorOrAdmin && user?.instructorStatus === 'pending';

  const isRejected =
    !isInstructorOrAdmin && user?.instructorStatus === 'rejected';

  useEffect(() => {
    if (isAuthInitializing) return;

    // Case 1: Chưa đăng nhập → redirect /login
    if (!isAuthenticated || !user) {
      navigate('/login', { replace: true });
      return;
    }

    // Case 4: Student thông thường (không có yêu cầu giảng viên) → redirect /
    if (!isInstructorOrAdmin && !isPending && !isRejected) {
      navigate('/', { replace: true });
    }
  }, [isAuthInitializing, isAuthenticated, user, isInstructorOrAdmin, isPending, isRejected, navigate]);

  // Đang khôi phục phiên sau F5 hoặc đang redirect
  if (isAuthInitializing || !isAuthenticated || !user) {
    return null;
  }

  // Khôi phục phiên gặp lỗi tạm thời (429 / 5xx / mất mạng) -> hiển thị giao diện thử lại thay vì màn hình trắng
  if (!accessToken) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
        <Header />
        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-8 max-w-md w-full text-center shadow-xs space-y-4">
            <h2 className="text-base font-bold text-slate-900">Tạm thời chưa khôi phục được phiên đăng nhập</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Kết nối tới máy chủ đang gián đoạn hoặc vượt quá giới hạn tần suất tạm thời. Vui lòng thử kết nối lại.
            </p>
            <Button
              onClick={handleRetrySessionRestore}
              disabled={isRetryingSession}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-10 text-xs"
            >
              <RefreshCw className={`w-4 h-4 mr-1.5 ${isRetryingSession ? 'animate-spin' : ''}`} />
              {isRetryingSession ? 'Đang kết nối lại...' : 'Thử kết nối lại'}
            </Button>
          </div>
        </main>
      </div>
    );
  }

  // Case 2: Là instructor hoặc admin → cho phép truy cập
  if (isInstructorOrAdmin) {
    return <Outlet />;
  }

  // Case 3: Đang chờ duyệt → Hiển thị màn hình chờ xét duyệt
  if (isPending) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
        <Header />
        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-8 sm:p-10 max-w-md w-full text-center shadow-xs space-y-6">
            <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200/60 text-amber-600 flex items-center justify-center mx-auto shadow-2xs">
              <Clock className="w-8 h-8 animate-pulse" />
            </div>

            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200/80">
                <GraduationCap className="w-3.5 h-3.5" />
                Hồ sơ Giảng viên đang chờ duyệt
              </span>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                Yêu cầu đang được xem xét
              </h1>
              <p className="text-xs text-slate-600 leading-relaxed">
                Yêu cầu Giảng viên của bạn đang chờ Ban Quản trị xét duyệt (1-3 ngày làm việc). Chúng tôi sẽ gửi email thông báo ngay khi hoàn tất.
              </p>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-col gap-2.5">
              <Button
                asChild
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-10 text-xs shadow-xs"
              >
                <Link to="/">
                  <ArrowLeft className="w-4 h-4 mr-1.5" />
                  Quay lại trang chủ
                </Link>
              </Button>
              <Link
                to="/explore"
                className="text-xs text-slate-500 hover:text-slate-800 font-medium py-1"
              >
                Khám phá các khóa học khác
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Case 5: Bị từ chối
  if (isRejected) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
        <Header />
        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-8 sm:p-10 max-w-lg w-full shadow-xs space-y-6">
            <div className="text-center space-y-3">
              <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200/60 text-rose-600 flex items-center justify-center mx-auto shadow-2xs">
                <XCircle className="w-8 h-8" />
              </div>

              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80">
                Chưa được phê duyệt
              </span>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                Yêu cầu Giảng viên chưa được chấp thuận
              </h1>
            </div>

            {user.instructorRejectionReason ? (
              <div className="bg-rose-50/80 border border-rose-200 rounded-xl p-4 text-left space-y-1">
                <p className="text-xs font-bold text-rose-800">Lý do từ Ban Quản trị:</p>
                <p className="text-xs sm:text-sm text-rose-900 leading-relaxed whitespace-pre-wrap">
                  {user.instructorRejectionReason}
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-600 text-center leading-relaxed">
                Rất tiếc, yêu cầu đăng ký Giảng viên của bạn chưa được phê duyệt. Bạn có thể bổ sung thông tin chuyên môn bên dưới và gửi duyệt lại.
              </p>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                reapplyMutation.mutate();
              }}
              className="space-y-3 pt-2 border-t border-slate-100 text-left"
            >
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Giới thiệu chuyên môn &amp; kinh nghiệm giảng dạy
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  placeholder="Mô tả kinh nghiệm thực tế, lĩnh vực giảng dạy hoặc đường dẫn portfolio..."
                  value={reapplyBio}
                  onChange={(e) => setReapplyBio(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm focus:ring-1 focus:ring-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Số điện thoại liên hệ (tùy chọn)
                </label>
                <Input
                  type="tel"
                  placeholder="09xx xxx xxx"
                  value={reapplyPhone}
                  onChange={(e) => setReapplyPhone(e.target.value)}
                  className="rounded-xl h-9 text-xs sm:text-sm"
                />
              </div>
              <Button
                type="submit"
                disabled={reapplyMutation.isPending}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-10 text-xs shadow-xs"
              >
                <Send className="w-3.5 h-3.5 mr-1.5" />
                {reapplyMutation.isPending ? 'Đang gửi...' : 'Cập nhật hồ sơ & Gửi duyệt lại'}
              </Button>
            </form>

            <div className="pt-2 border-t border-slate-100">
              <Button
                asChild
                variant="outline"
                className="w-full font-semibold rounded-xl h-10 text-xs"
              >
                <Link to="/">
                  <ArrowLeft className="w-4 h-4 mr-1.5" />
                  Quay lại trang chủ
                </Link>
              </Button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return null;
}
