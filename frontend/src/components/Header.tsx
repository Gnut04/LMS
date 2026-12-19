import { useState } from "react";
import { Search, BookOpen } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import { useAuthStore } from "@/store/auth.store";
import { authService } from "@/services/auth.service";
import { parseErrorMessage } from "@/services/api";
import { toast } from "@/store/toast.store";
import { NotificationBell } from "./NotificationBell";

export function Header() {
  const { isAuthenticated, user, logout } = useAuthStore();
  const navigate = useNavigate();
  const [headerSearch, setHeaderSearch] = useState("");

  const handleLogout = async () => {
    try {
      const res = await authService.logout();
      if (res?.success) {
        logout();
        toast.success("Đã đăng xuất thành công.");
        navigate("/");
      } else {
        toast.error("Không thể đăng xuất phiên hiện tại. Vui lòng thử lại.");
      }
    } catch (err: any) {
      toast.error(
        parseErrorMessage(err) || "Không thể kết nối máy chủ để đăng xuất. Vui lòng thử lại."
      );
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (headerSearch.trim()) {
      navigate(`/explore?q=${encodeURIComponent(headerSearch.trim())}`);
    } else {
      navigate("/explore");
    }
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b bg-white">
      <div className="container mx-auto px-4 h-16 flex items-center justify-between gap-4">
        
        {/* Logo & Brand */}
        <div className="flex items-center gap-6">
          <Link to="/" className="flex items-center gap-2 text-primary font-bold text-2xl">
            <BookOpen className="w-8 h-8 text-blue-600" />
            <span className="text-slate-900">LMS<span className="text-blue-600">.</span></span>
          </Link>
          <nav className="hidden md:flex gap-6 text-sm font-medium text-muted-foreground items-center">
            <Link to="/explore" className="hover:text-blue-600 transition-colors">Khám phá</Link>
            <Link to="/my-courses" className="hover:text-blue-600 transition-colors">Khóa học của tôi</Link>
            {(user?.role === 'instructor' || user?.role === 'admin' || (user?.role as string) === 'super_admin') && (
              <Link to="/instructor/courses" className="text-blue-600 font-semibold hover:text-blue-700 bg-blue-50 px-3 py-1.5 rounded-lg transition-colors">
                Studio Giảng viên
              </Link>
            )}
            {(user?.role === 'admin' || (user?.role as string) === 'super_admin') && (
              <Link to="/admin" className="text-slate-900 font-semibold hover:text-blue-600 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg transition-colors">
                Trang Quản trị
              </Link>
            )}
          </nav>
        </div>

        {/* Search Bar (Coursera Style) */}
        <form onSubmit={handleSearchSubmit} className="hidden md:flex flex-1 max-w-md relative">
          <Input 
            type="text" 
            placeholder="Bạn muốn học gì hôm nay? (gõ không dấu)..." 
            value={headerSearch}
            onChange={(e) => setHeaderSearch(e.target.value)}
            className="pl-4 pr-10 rounded-full bg-gray-50 focus-visible:ring-1 focus-visible:ring-primary h-10 text-sm"
          />
          <Button type="submit" size="icon" variant="ghost" className="absolute right-0 top-0 h-10 w-10 rounded-full hover:bg-transparent">
            <Search className="w-4 h-4 text-gray-500" />
          </Button>
        </form>

        {isAuthenticated ? (
          <div className="flex items-center gap-3">
            <NotificationBell />
            
            <div className="flex items-center gap-3 border-l pl-3">
              <Link to="/profile" className="flex items-center gap-2.5 hover:opacity-85 transition-opacity" title="Quản lý hồ sơ cá nhân">
                <Avatar className="w-8 h-8 cursor-pointer border border-slate-200 shadow-2xs">
                  {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt={user?.name || 'Avatar'} />}
                  <AvatarFallback className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white font-bold text-xs">
                    {user?.name ? user.name.trim().charAt(0).toUpperCase() : 'U'}
                  </AvatarFallback>
                </Avatar>
                <div className="hidden md:block text-sm text-left">
                  <p className="font-semibold leading-none text-slate-900 text-xs hover:text-blue-600 transition-colors">{user?.name}</p>
                  <span className="text-[10px] text-slate-400 mt-0.5 block">Hồ sơ cá nhân</span>
                </div>
              </Link>
              <button 
                type="button"
                className="text-xs text-slate-400 hover:text-red-600 transition-colors ml-1 cursor-pointer" 
                onClick={handleLogout}
                title="Đăng xuất khỏi hệ thống"
              >
                Đăng xuất
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Link to="/login">
              <Button variant="ghost">Đăng nhập</Button>
            </Link>
            <Link to="/register">
              <Button className="bg-blue-600 hover:bg-blue-700 text-white">Đăng ký</Button>
            </Link>
          </div>
        )}
        
      </div>
    </header>
  );
}
