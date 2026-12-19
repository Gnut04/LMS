/**
 * frontend/src/components/InstructorGuard.tsx
 *
 * Route Guard dùng chung cho toàn bộ các trang /instructor/*
 * Kiểm soát quyền truy cập và hiển thị màn hình chờ duyệt (Pending Approval)
 */

import { useEffect } from 'react';
import { Outlet, useNavigate, Link } from 'react-router-dom';
import { useAuthStore } from '@/store/auth.store';
import { Header } from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Clock, GraduationCap, ArrowLeft, XCircle } from 'lucide-react';

export function InstructorGuard() {
  const navigate = useNavigate();
  const { isAuthenticated, accessToken, isAuthInitializing, user } = useAuthStore();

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
  if (isAuthInitializing || !isAuthenticated || !user || !accessToken) {
    return null;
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
          <div className="bg-white border border-slate-200/90 rounded-2xl p-8 sm:p-10 max-w-md w-full text-center shadow-xs space-y-6">
            <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200/60 text-rose-600 flex items-center justify-center mx-auto shadow-2xs">
              <XCircle className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80">
                Chưa được phê duyệt
              </span>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                Yêu cầu Giảng viên chưa được chấp thuận
              </h1>
              <p className="text-xs text-slate-600 leading-relaxed">
                Rất tiếc, yêu cầu đăng ký Giảng viên của bạn chưa được Ban Quản trị phê duyệt. Vui lòng kiểm tra email của bạn để biết thêm chi tiết hoặc liên hệ hỗ trợ.
              </p>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <Button
                asChild
                className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl h-10 text-xs shadow-xs"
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
