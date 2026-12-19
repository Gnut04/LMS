/**
 * frontend/src/pages/admin/AdminLayout.tsx
 *
 * Layout trang Quản trị Admin tích hợp Header toàn hệ thống và Sidebar điều hướng.
 */

import { useEffect } from 'react';
import { Outlet, NavLink, useNavigate, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { adminService } from '@/services/admin.service';
import { useAuthStore } from '@/store/auth.store';
import { Header } from '@/components/Header';
import { 
  LayoutDashboard, 
  Users, 
  Layers, 
  ShieldCheck,
  GraduationCap,
  BookOpen,
  Wallet,
  UserCheck
} from 'lucide-react';

export function AdminLayout() {
  const navigate = useNavigate();
  const { isAuthenticated, accessToken, isAuthInitializing, user } = useAuthStore();

  const isAdmin = user?.role === 'admin' || (user?.role as string) === 'super_admin';

  // Lấy số lượng khóa học chờ duyệt và yêu cầu giảng viên chờ duyệt
  const { data: statsData } = useQuery({
    queryKey: ['admin-stats'],
    queryFn: () => adminService.getStats(),
    enabled: !!isAuthenticated && !!accessToken && isAdmin,
    refetchInterval: 12000,
  });

  // Badge: số giảng viên đang chờ duyệt
  const { data: instructorReqData } = useQuery({
    queryKey: ['admin-instructor-requests', 'pending', 1],
    queryFn: () => adminService.getInstructorRequests({ status: 'pending', limit: 1 }),
    enabled: !!isAuthenticated && !!accessToken && isAdmin,
    refetchInterval: 30000,
  });

  const pendingCount = (statsData as any)?.data?.stats?.pendingCoursesCount || 0;
  const pendingInstructorCount = (instructorReqData as any)?.data?.pagination?.total || 0;

  useEffect(() => {
    if (isAuthInitializing) return;
    if (!isAuthenticated) {
      navigate('/login');
    } else if (!isAdmin) {
      navigate('/');
    }
  }, [isAuthInitializing, isAuthenticated, isAdmin, navigate]);

  if (isAuthInitializing || !isAuthenticated || !accessToken || !isAdmin) {
    return null;
  }

  const navItems = [
    { to: '/admin', label: 'Tổng quan', icon: LayoutDashboard, end: true },
    { to: '/admin/courses', label: 'Khóa học & Kiểm duyệt', icon: BookOpen, end: false, badge: pendingCount },
    { to: '/admin/instructor-requests', label: 'Yêu cầu Giảng viên', icon: UserCheck, end: false, badge: pendingInstructorCount },
    { to: '/admin/payouts', label: 'Quản lý Rút tiền', icon: Wallet, end: false },
    { to: '/admin/users', label: 'Người dùng', icon: Users, end: false },
    { to: '/admin/categories', label: 'Danh mục khóa học', icon: Layers, end: false },
  ];

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-800">
      {/* ── Top Global Header (Thanh điều hướng chung & Chuông thông báo) ── */}
      <Header />

      {/* ── Admin Body (Sidebar + Content Outlet) ───────────────────────── */}
      <div className="flex-1 flex min-h-[calc(100vh-64px)]">
        {/* ── Sidebar (Tone Đen/Xanh/Trắng Chuyên nghiệp) ───────────────── */}
        <aside className="w-64 bg-slate-900 text-slate-300 flex flex-col shrink-0 border-r border-slate-800">
          {/* Admin Tag */}
          <div className="p-4 border-b border-slate-800 flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-sm">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-bold text-white tracking-wide">Cổng Quản Trị</h2>
              <span className="text-[10px] text-blue-400 font-medium uppercase tracking-wider">
                {(user?.role as string) === 'super_admin' ? 'Super Admin' : 'Admin Portal'}
              </span>
            </div>
          </div>

          {/* Navigation Menu */}
          <nav className="p-3.5 space-y-1.5 flex-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                      isActive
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
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
            >
              <GraduationCap className="w-4 h-4 text-blue-400" />
              <span>Studio Giảng viên</span>
            </Link>
          </div>
        </aside>

        {/* ── Main Content Area ────────────────────────────────────────── */}
        <main className="flex-1 min-w-0 bg-slate-50 p-6 md:p-8 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
