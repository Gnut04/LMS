import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { CourseCard } from '@/components/CourseCard';
import { courseService, type Category, type Course } from '@/services/course.service';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  Search, 
  Filter, 
  RotateCcw, 
  ChevronLeft, 
  ChevronRight, 
  BookOpen, 
  Layers, 
  SlidersHorizontal,
  Tag,
  Check
} from 'lucide-react';

const LEVELS = [
  { value: 'all', label: 'Tất cả cấp độ' },
  { value: 'beginner', label: 'Cơ bản (Beginner)' },
  { value: 'intermediate', label: 'Trung cấp (Intermediate)' },
  { value: 'advanced', label: 'Nâng cao (Advanced)' },
];

const PRICE_TYPES = [
  { value: 'all', label: 'Tất cả mức giá' },
  { value: 'free', label: 'Miễn phí' },
  { value: 'paid', label: 'Có phí' },
];

const SORT_OPTIONS = [
  { value: 'newest', label: 'Mới nhất' },
  { value: 'highest_rated', label: 'Đánh giá cao nhất' },
  { value: 'popular', label: 'Học viên đông nhất' },
  { value: 'price_asc', label: 'Giá: Thấp đến cao' },
  { value: 'price_desc', label: 'Giá: Cao đến thấp' },
];

export function Explore() {
  const [searchParams, setSearchParams] = useSearchParams();

  // Đọc state từ URL query params
  const initialQ = searchParams.get('q') || '';
  const initialCategory = searchParams.get('category') || 'all';
  const initialLevel = searchParams.get('level') || 'all';
  const initialPrice = searchParams.get('priceType') || 'all';
  const initialSort = searchParams.get('sort') || 'newest';
  const initialPage = parseInt(searchParams.get('page') || '1', 10);

  const [searchKeyword, setSearchKeyword] = useState(initialQ);
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [selectedLevel, setSelectedLevel] = useState(initialLevel);
  const [selectedPrice, setSelectedPrice] = useState(initialPrice);
  const [selectedSort, setSelectedSort] = useState(initialSort);
  const [page, setPage] = useState(initialPage);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);

  // Đồng bộ state khi URL thay đổi
  useEffect(() => {
    setSearchKeyword(searchParams.get('q') || '');
    setSelectedCategory(searchParams.get('category') || 'all');
    setSelectedLevel(searchParams.get('level') || 'all');
    setSelectedPrice(searchParams.get('priceType') || 'all');
    setSelectedSort(searchParams.get('sort') || 'newest');
    setPage(parseInt(searchParams.get('page') || '1', 10));
  }, [searchParams]);

  // Cập nhật URL khi người dùng thay đổi bộ lọc
  const updateFilters = (updates: Partial<{
    q: string;
    category: string;
    level: string;
    priceType: string;
    sort: string;
    page: number;
  }>) => {
    const params: Record<string, string> = {};
    const newQ = updates.q !== undefined ? updates.q : searchKeyword;
    const newCat = updates.category !== undefined ? updates.category : selectedCategory;
    const newLev = updates.level !== undefined ? updates.level : selectedLevel;
    const newPrice = updates.priceType !== undefined ? updates.priceType : selectedPrice;
    const newSort = updates.sort !== undefined ? updates.sort : selectedSort;
    const newPage = updates.page !== undefined ? updates.page : 1;

    if (newQ.trim()) params.q = newQ.trim();
    if (newCat && newCat !== 'all') params.category = newCat;
    if (newLev && newLev !== 'all') params.level = newLev;
    if (newPrice && newPrice !== 'all') params.priceType = newPrice;
    if (newSort && newSort !== 'newest') params.sort = newSort;
    if (newPage > 1) params.page = newPage.toString();

    setSearchParams(params);
  };

  const handleResetFilters = () => {
    setSearchKeyword('');
    setSelectedCategory('all');
    setSelectedLevel('all');
    setSelectedPrice('all');
    setSelectedSort('newest');
    setPage(1);
    setSearchParams({});
  };

  // 1. Lấy danh sách danh mục
  const { data: categoriesData } = useQuery({
    queryKey: ['categories'],
    queryFn: () => courseService.getCategories(),
  });
  const categories: Category[] = (categoriesData as any)?.data || [];

  // 2. Lấy danh sách khóa học theo bộ lọc
  const { data: coursesData, isLoading, isFetching } = useQuery({
    queryKey: ['explore-courses', selectedCategory, selectedLevel, selectedPrice, selectedSort, searchKeyword, page],
    queryFn: () =>
      courseService.getPublishedCourses({
        category: selectedCategory !== 'all' ? selectedCategory : undefined,
        level: selectedLevel !== 'all' ? selectedLevel : undefined,
        priceType: selectedPrice !== 'all' ? (selectedPrice as any) : undefined,
        sort: selectedSort,
        q: searchKeyword.trim() || undefined,
        page,
        limit: 12,
      }),
  });

  const courses: Course[] = (coursesData as any)?.courses || [];
  const pagination = (coursesData as any)?.pagination || { total: 0, totalPages: 1, page: 1, limit: 12 };

  const hasActiveFilters = searchKeyword || selectedCategory !== 'all' || selectedLevel !== 'all' || selectedPrice !== 'all' || selectedSort !== 'newest';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <Header />

      {/* ── Top Header Banner ────────────────────────────────────────── */}
      <section className="bg-slate-900 text-white py-8 px-4 border-b border-slate-800">
        <div className="container mx-auto max-w-7xl">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 text-blue-400 text-xs font-semibold uppercase tracking-wider mb-2">
                <BookOpen className="w-4 h-4" />
                <span>Thư viện khóa học trực tuyến</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Khám phá & Nâng cao kỹ năng
              </h1>
              <p className="text-slate-400 text-sm mt-1 max-w-xl">
                Tìm kiếm các khóa học chất lượng cao từ các chuyên gia hàng đầu và bắt đầu hành trình của bạn.
              </p>
            </div>

            {/* Quick Search Bar in Banner */}
            <div className="relative w-full md:w-96">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                type="text"
                placeholder="Tìm khóa học, công nghệ (gõ không dấu)..."
                value={searchKeyword}
                onChange={(e) => {
                  setSearchKeyword(e.target.value);
                  updateFilters({ q: e.target.value, page: 1 });
                }}
                className="pl-10 bg-slate-800/90 border-slate-700 text-white placeholder:text-slate-400 rounded-xl h-11 text-sm focus-visible:ring-blue-500"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ── Main Catalog Content ────────────────────────────────────────── */}
      <main className="container mx-auto max-w-7xl px-4 py-8 flex-1">
        <div className="flex flex-col lg:flex-row gap-8 items-start">
          
          {/* ── Left Sidebar Filters (Desktop) ───────────────────────── */}
          <aside className="w-full lg:w-64 shrink-0 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-6 hidden lg:block sticky top-20">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <SlidersHorizontal className="w-4 h-4 text-blue-600" />
                <span>Bộ lọc tìm kiếm</span>
              </div>
              {hasActiveFilters && (
                <button
                  onClick={handleResetFilters}
                  className="text-xs text-blue-600 hover:text-blue-700 font-medium flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Đặt lại
                </button>
              )}
            </div>

            {/* Filter Group: Danh mục */}
            <div className="space-y-3">
              <h4 className="font-semibold text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-slate-500" /> Danh mục
              </h4>
              <div className="space-y-1 text-xs">
                <button
                  onClick={() => {
                    setSelectedCategory('all');
                    updateFilters({ category: 'all', page: 1 });
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between transition-colors ${
                    selectedCategory === 'all'
                      ? 'bg-blue-50 text-blue-600 font-semibold'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span>Tất cả danh mục</span>
                  {selectedCategory === 'all' && <Check className="w-3.5 h-3.5 text-blue-600" />}
                </button>

                {categories.map((cat) => {
                  const isSelected = selectedCategory === cat._id;
                  return (
                    <button
                      key={cat._id}
                      onClick={() => {
                        setSelectedCategory(cat._id);
                        updateFilters({ category: cat._id, page: 1 });
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between transition-colors ${
                        isSelected
                          ? 'bg-blue-50 text-blue-600 font-semibold'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate pr-2">{cat.name}</span>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {cat.courseCount ?? 0}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Filter Group: Cấp độ */}
            <div className="space-y-3 pt-3 border-t border-slate-100">
              <h4 className="font-semibold text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-slate-500" /> Cấp độ
              </h4>
              <div className="space-y-1 text-xs">
                {LEVELS.map((lev) => {
                  const isSelected = selectedLevel === lev.value;
                  return (
                    <button
                      key={lev.value}
                      onClick={() => {
                        setSelectedLevel(lev.value);
                        updateFilters({ level: lev.value, page: 1 });
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between transition-colors ${
                        isSelected
                          ? 'bg-blue-50 text-blue-600 font-semibold'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span>{lev.label}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-blue-600" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Filter Group: Mức giá */}
            <div className="space-y-3 pt-3 border-t border-slate-100">
              <h4 className="font-semibold text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-slate-500" /> Mức giá
              </h4>
              <div className="space-y-1 text-xs">
                {PRICE_TYPES.map((pt) => {
                  const isSelected = selectedPrice === pt.value;
                  return (
                    <button
                      key={pt.value}
                      onClick={() => {
                        setSelectedPrice(pt.value);
                        updateFilters({ priceType: pt.value, page: 1 });
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between transition-colors ${
                        isSelected
                          ? 'bg-blue-50 text-blue-600 font-semibold'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span>{pt.label}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-blue-600" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          {/* ── Right Content: Results & Grid ───────────────────────── */}
          <div className="flex-1 w-full space-y-6">
            {/* Action Bar (Total count & Sort Dropdown) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
              <div className="flex items-center gap-2 text-sm text-slate-600 font-medium">
                <span>Tìm thấy <strong className="text-slate-900">{pagination.total}</strong> khóa học</span>
                {isFetching && <span className="text-xs text-blue-600 animate-pulse">(Đang làm mới...)</span>}
              </div>

              <div className="flex items-center gap-3">
                {/* Mobile Filter Trigger Button */}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsMobileFilterOpen(!isMobileFilterOpen)}
                  className="lg:hidden rounded-xl border-slate-200 text-xs font-semibold"
                >
                  <Filter className="w-3.5 h-3.5 mr-1.5" /> Bộ lọc
                </Button>

                {/* Sort Dropdown */}
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500 hidden sm:inline">Sắp xếp:</span>
                  <select
                    value={selectedSort}
                    onChange={(e) => {
                      setSelectedSort(e.target.value);
                      updateFilters({ sort: e.target.value, page: 1 });
                    }}
                    className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Mobile Filter Drawer */}
            {isMobileFilterOpen && (
              <div className="lg:hidden bg-white border border-slate-200 rounded-2xl p-5 shadow-md space-y-4">
                <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                  <h4 className="font-bold text-sm text-slate-900">Bộ lọc tìm kiếm</h4>
                  <button
                    onClick={handleResetFilters}
                    className="text-xs text-blue-600 font-medium"
                  >
                    Đặt lại
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Danh mục</label>
                    <select
                      value={selectedCategory}
                      onChange={(e) => {
                        setSelectedCategory(e.target.value);
                        updateFilters({ category: e.target.value, page: 1 });
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs"
                    >
                      <option value="all">Tất cả danh mục</option>
                      {categories.map((c) => (
                        <option key={c._id} value={c._id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Cấp độ</label>
                    <select
                      value={selectedLevel}
                      onChange={(e) => {
                        setSelectedLevel(e.target.value);
                        updateFilters({ level: e.target.value, page: 1 });
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs"
                    >
                      {LEVELS.map((l) => (
                        <option key={l.value} value={l.value}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* Course Grid */}
            {isLoading ? (
              <div className="py-20 text-center space-y-3">
                <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
                <p className="text-slate-500 text-sm">Đang tải danh mục khóa học...</p>
              </div>
            ) : courses.length === 0 ? (
              /* Empty State */
              <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center shadow-sm space-y-4 my-6">
                <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto">
                  <BookOpen className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Không tìm thấy khóa học phù hợp</h3>
                  <p className="text-slate-500 text-xs sm:text-sm mt-1 max-w-sm mx-auto">
                    Hãy thử đổi từ khóa tìm kiếm hoặc bỏ bớt các bộ lọc để xem nhiều kết quả hơn.
                  </p>
                </div>
                <Button onClick={handleResetFilters} className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl">
                  <RotateCcw className="w-4 h-4 mr-1.5" /> Xóa tất cả bộ lọc
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
                {courses.map((course: any) => (
                  <CourseCard 
                    key={course._id}
                    id={course._id}
                    slug={course.slug}
                    title={course.title}
                    instructor={
                      course.instructorId
                        ? `${course.instructorId.profile?.firstName || ''} ${course.instructorId.profile?.lastName || ''}`.trim() || course.instructorId.email?.split('@')[0] || 'Giảng viên LMS'
                        : 'Giảng viên LMS'
                    }
                    thumbnail={course.thumbnail || 'https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=800&q=80'}
                    price={course.price || 0}
                    rating={course.rating ?? 5.0}
                    reviewsCount={course.ratingCount ?? 0}
                  />
                ))}
              </div>
            )}

            {/* Pagination Controls */}
            {pagination.totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 pt-6">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const newP = Math.max(1, page - 1);
                    setPage(newP);
                    updateFilters({ page: newP });
                  }}
                  disabled={page <= 1}
                  className="rounded-xl border-slate-200 text-xs"
                >
                  <ChevronLeft className="w-4 h-4 mr-1" /> Trước
                </Button>

                <div className="flex items-center gap-1 text-xs font-semibold px-2">
                  <span>Trang {page} / {pagination.totalPages}</span>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const newP = Math.min(pagination.totalPages, page + 1);
                    setPage(newP);
                    updateFilters({ page: newP });
                  }}
                  disabled={page >= pagination.totalPages}
                  className="rounded-xl border-slate-200 text-xs"
                >
                  Sau <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
