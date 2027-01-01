/**
 * frontend/src/components/InstructorSubNav.tsx
 *
 * Thanh điều hướng con thống nhất cho toàn bộ Studio Giảng viên (/instructor/*)
 */

import { Link, useLocation } from 'react-router-dom';
import { BookOpen, MessageSquare, Star, Tag, Wallet } from 'lucide-react';

const STUDIO_NAV_ITEMS = [
  { to: '/instructor/courses', label: 'Khóa học', icon: BookOpen },
  { to: '/instructor/coupons', label: 'Mã giảm giá', icon: Tag },
  { to: '/instructor/qa', label: 'Hỏi đáp (Q&A)', icon: MessageSquare },
  { to: '/instructor/reviews', label: 'Đánh giá (Reviews)', icon: Star },
  { to: '/instructor/revenue', label: 'Doanh thu & Phân tích', icon: Wallet },
];

export function InstructorSubNav() {
  const { pathname } = useLocation();

  return (
    <nav className="bg-white border-b border-slate-200/90 sticky top-16 z-20">
      <div className="container mx-auto max-w-6xl px-4">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-2">
          {STUDIO_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.to || (item.to === '/instructor/courses' && pathname.startsWith('/instructor/courses'));
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-blue-50 text-blue-700 border border-blue-200/80'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
