/**
 * frontend/src/pages/admin/AdminLayout.tsx
 *
 * Layout trang Quản trị Admin tích hợp Header toàn hệ thống và Sidebar điều hướng.
 */

import { useEffect, useState } from 'react';
import { Outlet, NavLink, useNavigate, useLocation, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { adminService } from '@/services/admin.service';
import { authService } from '@/services/auth.service';
import { parseErrorMessage, refreshAccessToken } from '@/services/api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import { Header } from '@/components/Header';
import { Button } from '@/components/ui/button';
import {
  LayoutDashboard,
  Users,
  Layers,
  ShieldCheck,
  GraduationCap,
  BookOpen,
  Wallet,
  UserCheck,
  Receipt,
  FileText,
  Menu,
  X,
  RefreshCw,
} from 'lucide-react';

export function AdminLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, accessToken, isAuthInitializing, user, setAuth } = useAuthStore();
  const [openedSidebarPathname, setOpenedSidebarPathname] = useState<string | null>(null);
  const isMobileSidebarOpen = openedSidebarPathname === location.pathname;
  const setIsMobileSidebarOpen = (next: boolean) =>
    setOpenedSidebarPathname(next ? location.pathname : null);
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
      toast.error(parseErrorMessage(err) || 'Không thể kết nối lại phiên Quản trị. Vui lòng thử lại.');
    } finally {
      setIsRetryingSession(false);
    }
  };

  const isAdmin = user?.role === 'admin' || (user?.role as string) === 'super_admin';
  const isSuperAdmin = (user?.role as string) === 'super_admin';

  // Lấy số lượng khóa học chờ duyệt, rút tiền chờ duyệt và yêu cầu giảng viên chờ duyệt
  const { data: statsData } = useQuery({
    queryKey: ['admin-stats'],
    queryFn: () => adminService.getStats(),
    enabled: !!isAuthenticated && !!accessToken && isAdmin,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });

  // Badge: số giảng viên đang chờ duyệt
  const { data: instructorReqData } = useQuery({
    queryKey: ['admin-instructor-requests', 'pending', 1],
    queryFn: () => adminService.getInstructorRequests({ status: 'pending', limit: 1 }),
    enabled: !!isAuthenticated && !!accessToken && isAdmin,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });

  const pendingCount = (statsData as any)?.data?.stats?.pendingCoursesCount || 0;
  const pendingPayoutsCount = (statsData as any)?.data?.stats?.pendingPayoutsCount || 0;
  const pendingInstructorCount = (instructorReqData as any)?.data?.pagination?.total || 0;

  useEffect(() => {
    if (isAuthInitializing) return;
    if (!isAuthenticated) {
      navigate('/login');
    } else if (!isAdmin) {
      navigate('/');
    }
  }, [isAuthInitializing, isAuthenticated, isAdmin, navigate]);

  if (isAuthInitializing || !isAuthenticated || !isAdmin) {
    return null;
  }

  if (!accessToken) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
        <Header />
        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-8 max-w-md w-full text-center shadow-xs space-y-4">
            <h2 className="text-base font-bold text-slate-900">Tạm thời chưa khôi phục được phiên Quản trị</h2>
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

  const navItems: Array<{
    to: string;
    label: string;
    icon: any;
    end: boolean;
    badge?: number;
  }> = [
      { to: '/admin', label: 'Tổng quan', icon: LayoutDashboard, end: true },
      { to: '/admin/courses', label: 'Khóa học & Kiểm duyệt', icon: BookOpen, end: false, badge: pendingCount },
      { to: '/admin/orders', label: 'Đơn hàng & Hoàn tiền', icon: Receipt, end: false },
      { to: '/admin/instructor-requests', label: 'Yêu cầu Giảng viên', icon: UserCheck, end: false, badge: pendingInstructorCount },
      { to: '/admin/payouts', label: 'Quản lý Rút tiền', icon: Wallet, end: false, badge: pendingPayoutsCount },
      { to: '/admin/users', label: 'Người dùng', icon: Users, end: false },
      { to: '/admin/categories', label: 'Danh mục khóa học', icon: Layers, end: false },
    ];

  if (isSuperAdmin) {
    navItems.push({
      to: '/admin/audit-logs',
      label: 'Nhật ký Kiểm toán',
      icon: FileText,
      end: false,
    });
  }

  const renderSidebarContent = (onNavigate?: () => void) => (
    <>
      {/* Admin Tag */}
      <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-sm">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-xs font-bold text-white tracking-wide">Cổng Quản Trị</h2>
            <span className="text-[10px] text-blue-400 font-medium uppercase tracking-wider">
              {isSuperAdmin ? 'Super Admin' : 'Admin Portal'}
            </span>
          </div>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={onNavigate}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="Đóng menu quản trị"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Navigation Menu */}
      <nav className="p-3.5 space-y-1.5 flex-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${isActive
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/80'
                }`
              }
            >
              <div className="flex items-center gap-3">
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </div>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="bg-amber-500 text-slate-950 font-extrabold text-[10px] px-1.5 py-0.2 rounded-full shadow-2xs">
                  {item.badge}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Bottom Link to Instructor Studio */}
      <div className="p-4 border-t border-slate-800">
        <Link
          to="/instructor/courses"
          onClick={onNavigate}
          className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
        >
          <GraduationCap className="w-4 h-4 text-blue-400" />
          <span>Studio Giảng viên</span>
        </Link>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-800">
      {/* ── Top Global Header ── */}
      <Header />

      {/* ── Mobile Admin Sub-header (< lg) ── */}
      <div className="lg:hidden bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between border-b border-slate-800">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-blue-400" />
          <span className="text-xs font-bold tracking-wide">
            {isSuperAdmin ? 'Cổng Quản Trị (Super Admin)' : 'Cổng Quản Trị'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setIsMobileSidebarOpen(true)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100"
          aria-label="Mở menu quản trị"
        >
          <Menu className="w-4 h-4" />
          <span>Menu</span>
        </button>
      </div>

      {/* ── Mobile Sidebar Drawer (< lg) ── */}
      {isMobileSidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setIsMobileSidebarOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-slate-900 text-slate-300 flex flex-col h-full shadow-2xl border-r border-slate-800">
            {renderSidebarContent(() => setIsMobileSidebarOpen(false))}
          </aside>
        </div>
      )}

      {/* ── Admin Body (Desktop Sidebar + Content Outlet) ── */}
      <div className="flex-1 flex min-h-[calc(100vh-64px)]">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex w-64 bg-slate-900 text-slate-300 flex-col shrink-0 border-r border-slate-800">
          {renderSidebarContent()}
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 bg-slate-50 p-4 sm:p-6 md:p-8 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
