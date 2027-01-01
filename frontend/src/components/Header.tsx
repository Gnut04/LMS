import { useState, useEffect, useRef } from "react";
import { Search, BookOpen, GraduationCap, ArrowRight, X, Receipt, Menu, ShoppingCart } from "lucide-react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import { useAuthStore } from "@/store/auth.store";
import { queryClient } from "@/lib/queryClient";
import { authService } from "@/services/auth.service";
import { courseService } from "@/services/course.service";
import { userService } from "@/services/user.service";
import { cartService } from "@/services/cart.service";
import { toast } from "@/store/toast.store";
import { NotificationBell } from "./NotificationBell";

export function Header() {
  const { isAuthenticated, accessToken, user, logout } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [headerSearch, setHeaderSearch] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [dropdownPathname, setDropdownPathname] = useState<string | null>(null);
  const [mobileMenuPathname, setMobileMenuPathname] = useState<string | null>(null);
  const isDropdownOpen = dropdownPathname === location.pathname;
  const isMobileMenuOpen = mobileMenuPathname === location.pathname;
  const setIsDropdownOpen = (next: boolean) => setDropdownPathname(next ? location.pathname : null);
  const setIsMobileMenuOpen = (next: boolean) => setMobileMenuPathname(next ? location.pathname : null);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Đồng bộ ô tìm kiếm trên Header với URL ?q= khi ở trang /explore
  useEffect(() => {
    if (location.pathname === "/explore") {
      const params = new URLSearchParams(location.search);
      setHeaderSearch(params.get("q") || "");
    }
  }, [location.pathname, location.search]);

  // Debounce 300ms cho Live Search Suggestions
  useEffect(() => {
    const trimmed = headerSearch.trim();
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 300);
    return () => clearTimeout(timer);
  }, [headerSearch]);

  // Đóng dropdown khi click ra ngoài hoặc nhấn Esc
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setDropdownPathname(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDropdownPathname(null);
        setMobileMenuPathname(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const shouldFetchSuggestions = isDropdownOpen && debouncedQuery.length >= 2;

  const { data: suggestedCoursesRes, isFetching: isFetchingCourses } = useQuery({
    queryKey: ["header-live-courses", debouncedQuery],
    queryFn: () => courseService.getPublishedCourses({ q: debouncedQuery, limit: 4, page: 1 }),
    enabled: shouldFetchSuggestions,
    staleTime: 30000,
  });

  const { data: suggestedInstructorsRes, isFetching: isFetchingInstructors } = useQuery({
    queryKey: ["header-live-instructors", debouncedQuery],
    queryFn: () => userService.searchInstructors({ q: debouncedQuery, limit: 3, page: 1 }),
    enabled: shouldFetchSuggestions,
    staleTime: 30000,
  });

  const { data: cartData } = useQuery({
    queryKey: ["cart"],
    queryFn: () => cartService.getCart(),
    enabled: isAuthenticated && !!accessToken,
    staleTime: 30000,
  });
  const cartCount = cartData?.itemCount || 0;

  const suggestedCourses: any[] = (suggestedCoursesRes as any)?.courses || [];
  const suggestedInstructors = suggestedInstructorsRes?.instructors || [];
  const isFetchingSuggestions = isFetchingCourses || isFetchingInstructors;

  const handleLogout = async () => {
    try {
      await authService.logout();
      toast.success("Đã đăng xuất thành công.");
    } catch {
      toast.info("Đã đăng xuất khỏi thiết bị hiện tại.");
    } finally {
      logout();
      queryClient.clear();
      navigate("/");
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsDropdownOpen(false);
    setIsMobileMenuOpen(false);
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
        <div className="flex items-center gap-3 md:gap-6">
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="md:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            aria-label={isMobileMenuOpen ? "Đóng menu" : "Mở menu"}
          >
            {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <Link to="/" className="flex items-center gap-2 text-primary font-bold text-2xl">
            <BookOpen className="w-8 h-8 text-blue-600" />
            <span className="text-slate-900">LMS<span className="text-blue-600">.</span></span>
          </Link>
          <nav className="hidden md:flex gap-6 text-sm font-medium text-muted-foreground items-center">
            <Link to="/explore" className="hover:text-blue-600 transition-colors">Khám phá</Link>
            <Link to="/my-courses" className="hover:text-blue-600 transition-colors">Khóa học của tôi</Link>
            {(user?.role === 'instructor' || user?.role === 'admin' || (user?.role as string) === 'super_admin') ? (
              <Link to="/instructor/courses" className="text-blue-600 font-semibold hover:text-blue-700 bg-blue-50 px-3 py-1.5 rounded-lg transition-colors">
                Studio Giảng viên
              </Link>
            ) : user?.instructorStatus === 'pending' ? (
              <Link to="/instructor/courses" className="text-amber-700 font-semibold hover:text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg transition-colors text-xs">
                Hồ sơ Giảng viên: Chờ duyệt
              </Link>
            ) : user?.instructorStatus === 'rejected' ? (
              <Link to="/instructor/courses" className="text-rose-700 font-semibold hover:text-rose-800 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg transition-colors text-xs">
                Hồ sơ Giảng viên: Bị từ chối
              </Link>
            ) : null}
            {(user?.role === 'admin' || (user?.role as string) === 'super_admin') && (
              <Link to="/admin" className="text-slate-900 font-semibold hover:text-blue-600 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg transition-colors">
                Trang Quản trị
              </Link>
            )}
          </nav>
        </div>

        {/* Search Bar + Live Search Suggestions Dropdown */}
        <div ref={searchContainerRef} className="hidden md:block flex-1 max-w-md relative">
          <form onSubmit={handleSearchSubmit} className="relative">
            <Input
              type="text"
              placeholder="Tìm kiếm khóa học hoặc giảng viên..."
              value={headerSearch}
              onFocus={() => setIsDropdownOpen(true)}
              onChange={(e) => {
                setHeaderSearch(e.target.value);
                setIsDropdownOpen(true);
              }}
              className="pl-4 pr-16 rounded-full bg-gray-50 focus-visible:ring-1 focus-visible:ring-primary h-10 text-sm"
            />
            {headerSearch && (
              <button
                type="button"
                onClick={() => {
                  setHeaderSearch("");
                  setDebouncedQuery("");
                }}
                className="absolute right-9 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                title="Xóa từ khóa"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <Button type="submit" size="icon" variant="ghost" className="absolute right-0 top-0 h-10 w-10 rounded-full hover:bg-transparent">
              <Search className="w-4 h-4 text-gray-500" />
            </Button>
          </form>

          {/* Live Search Suggestions Dropdown */}
          {shouldFetchSuggestions && (
            <div className="absolute left-0 right-0 top-12 bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden z-50">
              {isFetchingSuggestions && suggestedCourses.length === 0 && suggestedInstructors.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  Đang tìm kiếm...
                </div>
              ) : suggestedCourses.length === 0 && suggestedInstructors.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  Không tìm thấy khóa học hoặc giảng viên phù hợp với &ldquo;{debouncedQuery}&rdquo;.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                  {/* Nhóm Giảng viên */}
                  {suggestedInstructors.length > 0 && (
                    <div className="p-2">
                      <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <GraduationCap className="w-3.5 h-3.5 text-blue-600" />
                        Giảng viên
                      </div>
                      <div className="space-y-0.5">
                        {suggestedInstructors.map((inst) => (
                          <Link
                            key={inst.id}
                            to={`/instructors/${inst.id}`}
                            onClick={() => setIsDropdownOpen(false)}
                            className="flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-slate-50 transition-colors"
                          >
                            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white font-bold text-xs flex items-center justify-center overflow-hidden shrink-0">
                              {inst.profile?.avatar ? (
                                <img src={inst.profile.avatar} alt={inst.fullName} className="w-full h-full object-cover" />
                              ) : (
                                (inst.fullName || "G").charAt(0).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-900 truncate">{inst.fullName}</p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {inst.publishedCoursesCount} khóa học • {inst.totalStudents} học viên
                              </p>
                            </div>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Nhóm Khóa học */}
                  {suggestedCourses.length > 0 && (
                    <div className="p-2">
                      <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                        Khóa học
                      </div>
                      <div className="space-y-0.5">
                        {suggestedCourses.map((course) => {
                          const instName = course.instructorId
                            ? `${course.instructorId.profile?.firstName || ""} ${course.instructorId.profile?.lastName || ""}`.trim() || "Giảng viên LMS"
                            : "Giảng viên LMS";
                          return (
                            <Link
                              key={course._id}
                              to={`/courses/${course.slug}`}
                              onClick={() => setIsDropdownOpen(false)}
                              className="flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-slate-50 transition-colors"
                            >
                              <img
                                src={course.thumbnail || "https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=200&q=60"}
                                alt={course.title}
                                className="w-12 h-8 rounded-lg object-cover bg-slate-100 shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold text-slate-900 truncate">{course.title}</p>
                                <p className="text-[11px] text-slate-500 truncate">{instName}</p>
                              </div>
                              <span className="text-[11px] font-bold text-blue-600 shrink-0">
                                {course.isFree || Number(course.price || 0) === 0
                                  ? "Miễn phí"
                                  : `${Number(course.price).toLocaleString("vi-VN")} đ`}
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Footer: Xem tất cả kết quả */}
              <button
                type="button"
                onClick={() => {
                  setIsDropdownOpen(false);
                  navigate(`/explore?q=${encodeURIComponent(debouncedQuery)}`);
                }}
                className="w-full px-4 py-2.5 bg-slate-50 hover:bg-blue-50 text-blue-600 text-xs font-semibold flex items-center justify-center gap-1.5 border-t border-slate-100 transition-colors"
              >
                <span>Xem tất cả kết quả cho &ldquo;{debouncedQuery}&rdquo;</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {isAuthenticated ? (
          <div className="flex items-center gap-3">
            <Link
              to="/cart"
              className="relative p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 transition-colors"
              title="Giỏ hàng"
              aria-label="Giỏ hàng"
            >
              <ShoppingCart className="w-4 h-4" />
              {cartCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] bg-blue-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center px-1">
                  {cartCount > 9 ? "9+" : cartCount}
                </span>
              )}
            </Link>
            <Link
              to="/my-orders"
              className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 transition-colors"
              title="Đơn hàng của tôi"
              aria-label="Đơn hàng của tôi"
            >
              <Receipt className="w-4 h-4" />
            </Link>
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

      {/* Mobile Menu Drawer (< md) */}
      {isMobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-3 shadow-lg">
          <form onSubmit={handleSearchSubmit} className="relative">
            <Input
              type="text"
              placeholder="Tìm kiếm khóa học hoặc giảng viên..."
              value={headerSearch}
              onChange={(e) => setHeaderSearch(e.target.value)}
              className="pl-4 pr-10 rounded-xl bg-slate-50 h-10 text-sm"
            />
            <Button
              type="submit"
              size="icon"
              variant="ghost"
              className="absolute right-0 top-0 h-10 w-10 hover:bg-transparent"
              aria-label="Tìm kiếm"
            >
              <Search className="w-4 h-4 text-slate-500" />
            </Button>
          </form>

          <nav className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            <Link
              to="/explore"
              onClick={() => setIsMobileMenuOpen(false)}
              className="px-3 py-2 rounded-xl hover:bg-slate-50 hover:text-blue-600 transition-colors"
            >
              Khám phá
            </Link>
            <Link
              to="/my-courses"
              onClick={() => setIsMobileMenuOpen(false)}
              className="px-3 py-2 rounded-xl hover:bg-slate-50 hover:text-blue-600 transition-colors"
            >
              Khóa học của tôi
            </Link>
            {isAuthenticated && (
              <>
                <Link
                  to="/cart"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="px-3 py-2 rounded-xl hover:bg-slate-50 hover:text-blue-600 transition-colors flex items-center justify-between"
                >
                  <span>Giỏ hàng</span>
                  {cartCount > 0 && (
                    <span className="bg-blue-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                      {cartCount}
                    </span>
                  )}
                </Link>
                <Link
                  to="/my-orders"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="px-3 py-2 rounded-xl hover:bg-slate-50 hover:text-blue-600 transition-colors"
                >
                  Đơn hàng của tôi
                </Link>
              </>
            )}
            {(user?.role === 'instructor' || user?.role === 'admin' || (user?.role as string) === 'super_admin') ? (
              <Link
                to="/instructor/courses"
                onClick={() => setIsMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl text-blue-600 font-semibold bg-blue-50 hover:bg-blue-100/70 transition-colors"
              >
                Studio Giảng viên
              </Link>
            ) : user?.instructorStatus === 'pending' ? (
              <Link
                to="/instructor/courses"
                onClick={() => setIsMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl text-amber-700 font-semibold bg-amber-50 border border-amber-200 text-xs"
              >
                Hồ sơ Giảng viên: Chờ duyệt
              </Link>
            ) : user?.instructorStatus === 'rejected' ? (
              <Link
                to="/instructor/courses"
                onClick={() => setIsMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl text-rose-700 font-semibold bg-rose-50 border border-rose-200 text-xs"
              >
                Hồ sơ Giảng viên: Bị từ chối
              </Link>
            ) : null}
            {(user?.role === 'admin' || (user?.role as string) === 'super_admin') && (
              <Link
                to="/admin"
                onClick={() => setIsMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl text-slate-900 font-semibold bg-slate-100 border border-slate-200"
              >
                Trang Quản trị
              </Link>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}
