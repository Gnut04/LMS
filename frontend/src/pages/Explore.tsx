import { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { CourseCard } from '@/components/CourseCard';
import { courseService, type Category, type Course } from '@/services/course.service';
import { userService, type InstructorSearchItem } from '@/services/user.service';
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
  Check,
  GraduationCap,
  Users,
  Star,
  ArrowRight,
  X,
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

const COURSE_SORT_OPTIONS = [
  { value: 'newest', label: 'Mới nhất' },
  { value: 'highest_rated', label: 'Đánh giá cao nhất' },
  { value: 'popular', label: 'Học viên đông nhất' },
  { value: 'price_asc', label: 'Giá: Thấp đến cao' },
  { value: 'price_desc', label: 'Giá: Cao đến thấp' },
];

const INSTRUCTOR_SORT_OPTIONS = [
  { value: 'popular', label: 'Phổ biến nhất' },
  { value: 'rating', label: 'Đánh giá cao nhất' },
  { value: 'courses', label: 'Nhiều khóa học nhất' },
];

type SearchScope = 'all' | 'courses' | 'instructors';

function parseSafePage(raw: string | null): number {
  const n = parseInt(raw || '1', 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function parseSafeScope(raw: string | null): SearchScope {
  if (raw === 'courses' || raw === 'instructors') return raw;
  return 'all';
}

function InstructorResultCard({ inst }: { inst: InstructorSearchItem }) {
  return (
    <Link
      to={`/instructors/${inst.id}`}
      className="bg-white border border-slate-200 hover:border-blue-300 rounded-2xl p-5 shadow-2xs hover:shadow-md transition-all flex flex-col justify-between gap-4 group"
    >
      <div className="flex items-start gap-3.5">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white font-bold text-lg flex items-center justify-center overflow-hidden shrink-0 border border-slate-200">
          {inst.profile?.avatar ? (
            <img
              src={inst.profile.avatar}
              alt={inst.fullName}
              className="w-full h-full object-cover"
            />
          ) : (
            (inst.fullName || 'G').charAt(0).toUpperCase()
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-bold text-sm sm:text-base text-slate-900 group-hover:text-blue-600 transition-colors truncate">
            {inst.fullName || 'Giảng viên LMS'}
          </h3>
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/70 mt-1">
            <GraduationCap className="w-3 h-3" /> Giảng viên
          </span>
          <p className="text-xs text-slate-500 mt-2 line-clamp-2 leading-relaxed">
            {inst.profile?.bio?.trim() || 'Giảng viên chia sẻ kiến thức thực chiến trên nền tảng LMS.'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-center text-[11px]">
        <div>
          <span className="font-bold text-slate-900 block">{inst.publishedCoursesCount}</span>
          <span className="text-slate-400">Khóa học</span>
        </div>
        <div className="border-x border-slate-100">
          <span className="font-bold text-slate-900 block flex items-center justify-center gap-1">
            <Users className="w-3 h-3 text-blue-500" />
            {inst.totalStudents}
          </span>
          <span className="text-slate-400">Học viên</span>
        </div>
        <div>
          {inst.averageRating > 0 ? (
            <>
              <span className="font-bold text-amber-600 flex items-center justify-center gap-0.5">
                {inst.averageRating}
                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              </span>
              <span className="text-slate-400">Đánh giá</span>
            </>
          ) : (
            <>
              <span className="font-medium text-slate-400 block">—</span>
              <span className="text-slate-400">Chưa đánh giá</span>
            </>
          )}
        </div>
      </div>
    </Link>
  );
}

export function Explore() {
  const [searchParams, setSearchParams] = useSearchParams();

  // Đọc state từ URL query params (kèm guard chống NaN / số âm)
  const urlQ = searchParams.get('q') || '';
  const urlType = parseSafeScope(searchParams.get('type'));
  const urlCategory = searchParams.get('category') || 'all';
  const urlLevel = searchParams.get('level') || 'all';
  const urlPrice = searchParams.get('priceType') || 'all';
  const urlSort = searchParams.get('sort') || (urlType === 'instructors' ? 'popular' : 'newest');
  const urlPage = parseSafePage(searchParams.get('page'));

  const [inputValue, setInputValue] = useState(urlQ);
  const [debouncedQuery, setDebouncedQuery] = useState(urlQ);
  const [searchType, setSearchType] = useState<SearchScope>(urlType);
  const [selectedCategory, setSelectedCategory] = useState(urlCategory);
  const [selectedLevel, setSelectedLevel] = useState(urlLevel);
  const [selectedPrice, setSelectedPrice] = useState(urlPrice);
  const [selectedSort, setSelectedSort] = useState(urlSort);
  const [page, setPage] = useState(urlPage);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);

  // Đồng bộ state khi URL thay đổi (Back/Forward hoặc từ Header)
  useEffect(() => {
    const nextQ = searchParams.get('q') || '';
    const nextType = parseSafeScope(searchParams.get('type'));
    setInputValue(nextQ);
    setDebouncedQuery(nextQ);
    setSearchType(nextType);
    setSelectedCategory(searchParams.get('category') || 'all');
    setSelectedLevel(searchParams.get('level') || 'all');
    setSelectedPrice(searchParams.get('priceType') || 'all');
    setSelectedSort(searchParams.get('sort') || (nextType === 'instructors' ? 'popular' : 'newest'));
    setPage(parseSafePage(searchParams.get('page')));
  }, [searchParams]);

  // Cập nhật URL khi người dùng thay đổi bộ lọc
  const updateFilters = (
    updates: Partial<{
      q: string;
      type: SearchScope;
      category: string;
      level: string;
      priceType: string;
      sort: string;
      page: number;
    }>
  ) => {
    const params: Record<string, string> = {};
    const newQ = updates.q !== undefined ? updates.q : debouncedQuery;
    const newType = updates.type !== undefined ? updates.type : searchType;
    const newCat = updates.category !== undefined ? updates.category : selectedCategory;
    const newLev = updates.level !== undefined ? updates.level : selectedLevel;
    const newPrice = updates.priceType !== undefined ? updates.priceType : selectedPrice;
    const defaultSort = newType === 'instructors' ? 'popular' : 'newest';
    const newSort = updates.sort !== undefined ? updates.sort : selectedSort;
    const newPage = updates.page !== undefined ? updates.page : 1;

    if (newQ.trim()) params.q = newQ.trim();
    if (newType !== 'all') params.type = newType;
    if (newType !== 'instructors') {
      if (newCat && newCat !== 'all') params.category = newCat;
      if (newLev && newLev !== 'all') params.level = newLev;
      if (newPrice && newPrice !== 'all') params.priceType = newPrice;
    }
    if (newSort && newSort !== defaultSort) params.sort = newSort;
    if (newPage > 1) params.page = String(newPage);

    setSearchParams(params);
  };

  // Debounce 300ms cho ô tìm kiếm trong Banner (chống bắn API theo từng phím gõ)
  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmedInput = inputValue.trim();
      const trimmedCurrent = debouncedQuery.trim();
      if (trimmedInput !== trimmedCurrent) {
        setDebouncedQuery(inputValue);
        updateFilters({ q: inputValue, page: 1 });
      }
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputValue]);

  const handleScopeChange = (nextScope: SearchScope) => {
    const nextSort = nextScope === 'instructors' ? 'popular' : 'newest';
    setSearchType(nextScope);
    setSelectedSort(nextSort);
    setPage(1);
    updateFilters({ type: nextScope, sort: nextSort, page: 1 });
  };

  const handleResetFilters = () => {
    setInputValue('');
    setDebouncedQuery('');
    setSearchType('all');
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

  // 2. Lấy danh sách khóa học theo bộ lọc (khi tab là all hoặc courses)
  const {
    data: coursesData,
    isLoading: isLoadingCourses,
    isFetching: isFetchingCourses,
  } = useQuery({
    queryKey: [
      'explore-courses',
      selectedCategory,
      selectedLevel,
      selectedPrice,
      selectedSort,
      debouncedQuery,
      page,
      searchType,
    ],
    queryFn: () =>
      courseService.getPublishedCourses({
        category: selectedCategory !== 'all' ? selectedCategory : undefined,
        level: selectedLevel !== 'all' ? selectedLevel : undefined,
        priceType: selectedPrice !== 'all' ? (selectedPrice as any) : undefined,
        sort: COURSE_SORT_OPTIONS.some((o) => o.value === selectedSort) ? selectedSort : 'newest',
        q: debouncedQuery.trim() || undefined,
        page,
        limit: 12,
      }),
    enabled: searchType !== 'instructors',
  });

  // 3. Lấy danh sách giảng viên (khi tab là instructors HOẶC tab all có từ khóa q)
  const shouldFetchInstructors =
    searchType === 'instructors' || (searchType === 'all' && debouncedQuery.trim().length > 0);

  const instructorSortParam: 'popular' | 'rating' | 'courses' =
    selectedSort === 'rating' || selectedSort === 'courses' ? selectedSort : 'popular';

  const {
    data: instructorsData,
    isLoading: isLoadingInstructors,
    isFetching: isFetchingInstructors,
  } = useQuery({
    queryKey: [
      'explore-instructors',
      debouncedQuery,
      searchType === 'instructors' ? instructorSortParam : 'popular',
      searchType === 'instructors' ? page : 1,
      searchType,
    ],
    queryFn: () =>
      userService.searchInstructors({
        q: debouncedQuery.trim() || undefined,
        sort: searchType === 'instructors' ? instructorSortParam : 'popular',
        page: searchType === 'instructors' ? page : 1,
        limit: searchType === 'instructors' ? 12 : 6,
      }),
    enabled: shouldFetchInstructors,
  });

  const courses: Course[] = (coursesData as any)?.courses || [];
  const coursePagination = (coursesData as any)?.pagination || {
    total: 0,
    totalPages: 1,
    page: 1,
    limit: 12,
  };

  const instructors: InstructorSearchItem[] = instructorsData?.instructors || [];
  const instructorPagination = instructorsData?.pagination || {
    total: 0,
    totalPages: 1,
    page: 1,
    limit: 12,
  };

  // Tự động kéo về trang hợp lệ nếu URL ?page= vượt quá totalPages
  const activeTotalPages =
    searchType === 'instructors'
      ? instructorPagination.totalPages
      : coursePagination.totalPages;
  const isActiveTabFetching =
    searchType === 'instructors' ? isFetchingInstructors : isFetchingCourses;

  useEffect(() => {
    if (!isActiveTabFetching && activeTotalPages > 0 && page > activeTotalPages) {
      const nextParams = new URLSearchParams(searchParams);
      if (activeTotalPages <= 1) {
        nextParams.delete('page');
      } else {
        nextParams.set('page', String(activeTotalPages));
      }
      setSearchParams(nextParams, { replace: true });
    }
  }, [activeTotalPages, isActiveTabFetching, page, searchParams, setSearchParams]);

  const hasActiveFilters =
    Boolean(inputValue.trim()) ||
    selectedCategory !== 'all' ||
    selectedLevel !== 'all' ||
    selectedPrice !== 'all' ||
    (searchType === 'instructors' ? selectedSort !== 'popular' : selectedSort !== 'newest');

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <Header />

      {/* ── Top Header Banner ────────────────────────────────────────── */}
      <section className="bg-slate-900 text-white py-8 px-4 border-b border-slate-800">
        <div className="container mx-auto max-w-7xl space-y-6">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 text-blue-400 text-xs font-semibold uppercase tracking-wider mb-2">
                <BookOpen className="w-4 h-4" />
                <span>Thư viện khóa học &amp; đội ngũ giảng viên</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Khám phá &amp; Nâng cao kỹ năng
              </h1>
              <p className="text-slate-400 text-sm mt-1 max-w-xl">
                Tìm kiếm khóa học chất lượng cao hoặc tìm trực tiếp giảng viên bạn yêu thích.
              </p>
            </div>

            {/* Quick Search Bar in Banner (Debounced 300ms) */}
            <div className="relative w-full md:w-96">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                type="text"
                placeholder="Tìm khóa học hoặc giảng viên..."
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                className="pl-10 pr-9 bg-slate-800/90 border-slate-700 text-white placeholder:text-slate-400 rounded-xl h-11 text-sm focus-visible:ring-blue-500"
              />
              {inputValue && (
                <button
                  type="button"
                  onClick={() => {
                    setInputValue('');
                    setDebouncedQuery('');
                    updateFilters({ q: '', page: 1 });
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  title="Xóa từ khóa"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Scope Tabs: Tất cả | Khóa học | Giảng viên */}
          <div className="flex items-center gap-2 border-t border-slate-800 pt-4 overflow-x-auto no-scrollbar">
            {[
              { id: 'all' as SearchScope, label: 'Tất cả', icon: Layers },
              { id: 'courses' as SearchScope, label: 'Khóa học', icon: BookOpen },
              { id: 'instructors' as SearchScope, label: 'Giảng viên', icon: GraduationCap },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = searchType === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleScopeChange(tab.id)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${isActive
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── Main Catalog Content ────────────────────────────────────────── */}
      <main className="container mx-auto max-w-7xl px-4 py-8 flex-1">
        <div className="flex flex-col lg:flex-row gap-8 items-start">
          {/* ── Left Sidebar Filters (Desktop — ẩn khi ở tab Giảng viên) ── */}
          {searchType !== 'instructors' && (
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
                    className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between transition-colors ${selectedCategory === 'all'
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
                        className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between transition-colors ${isSelected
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
                        className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between transition-colors ${isSelected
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
                        className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between transition-colors ${isSelected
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
          )}

          {/* ── Right Content: Results & Grid ───────────────────────── */}
          <div className="flex-1 w-full space-y-6">
            {/* ── TAB: GIẢNG VIÊN ──────────────────────────────────── */}
            {searchType === 'instructors' ? (
              <>
                <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
                  <div className="flex items-center gap-2 text-sm text-slate-600 font-medium">
                    <span>
                      Tìm thấy <strong className="text-slate-900">{instructorPagination.total}</strong> giảng viên
                    </span>
                    {isFetchingInstructors && (
                      <span className="text-xs text-blue-600 animate-pulse">(Đang làm mới...)</span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-500 hidden sm:inline">Sắp xếp:</span>
                    <select
                      value={instructorSortParam}
                      onChange={(e) => {
                        setSelectedSort(e.target.value);
                        updateFilters({ sort: e.target.value, page: 1 });
                      }}
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    >
                      {INSTRUCTOR_SORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {isLoadingInstructors ? (
                  <div className="py-20 text-center space-y-3">
                    <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
                    <p className="text-slate-500 text-sm">Đang tìm kiếm giảng viên...</p>
                  </div>
                ) : instructors.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center shadow-sm space-y-4 my-6">
                    <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto">
                      <GraduationCap className="w-8 h-8" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">Không tìm thấy giảng viên phù hợp</h3>
                      <p className="text-slate-500 text-xs sm:text-sm mt-1 max-w-sm mx-auto">
                        Hãy thử tìm với tên giảng viên hoặc lĩnh vực chuyên môn khác.
                      </p>
                    </div>
                    {hasActiveFilters && (
                      <Button onClick={handleResetFilters} className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl">
                        <RotateCcw className="w-4 h-4 mr-1.5" /> Xóa bộ lọc
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {instructors.map((inst) => (
                      <InstructorResultCard key={inst.id} inst={inst} />
                    ))}
                  </div>
                )}

                {instructorPagination.totalPages > 1 && (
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
                    <span className="text-xs font-semibold px-2">
                      Trang {page} / {instructorPagination.totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const newP = Math.min(instructorPagination.totalPages, page + 1);
                        setPage(newP);
                        updateFilters({ page: newP });
                      }}
                      disabled={page >= instructorPagination.totalPages}
                      className="rounded-xl border-slate-200 text-xs"
                    >
                      Sau <ChevronRight className="w-4 h-4 ml-1" />
                    </Button>
                  </div>
                )}
              </>
            ) : (
              /* ── TAB: TẤT CẢ hoặc KHÓA HỌC ──────────────────────── */
              <>
                {/* Khu vực Giảng viên phù hợp (chỉ hiển thị ở tab Tất cả khi có từ khóa q) */}
                {searchType === 'all' && debouncedQuery.trim().length > 0 && instructors.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <GraduationCap className="w-5 h-5 text-blue-600" />
                        Giảng viên phù hợp ({instructorPagination.total})
                      </h2>
                      {instructorPagination.total > instructors.length || instructorPagination.total > 0 ? (
                        <button
                          type="button"
                          onClick={() => handleScopeChange('instructors')}
                          className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1"
                        >
                          Xem tất cả {instructorPagination.total} giảng viên
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      ) : null}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                      {instructors.slice(0, 6).map((inst) => (
                        <InstructorResultCard key={inst.id} inst={inst} />
                      ))}
                    </div>
                  </div>
                )}

                {/* Action Bar (Total count & Sort Dropdown) */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
                  <div className="flex items-center gap-2 text-sm text-slate-600 font-medium">
                    <span>
                      Tìm thấy <strong className="text-slate-900">{coursePagination.total}</strong> khóa học
                    </span>
                    {isFetchingCourses && (
                      <span className="text-xs text-blue-600 animate-pulse">(Đang làm mới...)</span>
                    )}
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
                        value={COURSE_SORT_OPTIONS.some((o) => o.value === selectedSort) ? selectedSort : 'newest'}
                        onChange={(e) => {
                          setSelectedSort(e.target.value);
                          updateFilters({ sort: e.target.value, page: 1 });
                        }}
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      >
                        {COURSE_SORT_OPTIONS.map((opt) => (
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

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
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

                      <div>
                        <label className="font-semibold text-slate-700 block mb-1">Mức giá</label>
                        <select
                          value={selectedPrice}
                          onChange={(e) => {
                            setSelectedPrice(e.target.value);
                            updateFilters({ priceType: e.target.value, page: 1 });
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs"
                        >
                          {PRICE_TYPES.map((pt) => (
                            <option key={pt.value} value={pt.value}>
                              {pt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {/* Course Grid */}
                {isLoadingCourses ? (
                  <div className="py-20 text-center space-y-3">
                    <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
                    <p className="text-slate-500 text-sm">Đang tải danh mục khóa học...</p>
                  </div>
                ) : courses.length === 0 ? (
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
                            ? `${course.instructorId.profile?.firstName || ''} ${course.instructorId.profile?.lastName || ''}`.trim() ||
                            course.instructorId.email?.split('@')[0] ||
                            'Giảng viên LMS'
                            : 'Giảng viên LMS'
                        }
                        thumbnail={
                          course.thumbnail ||
                          'https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=800&q=80'
                        }
                        price={course.price || 0}
                        rating={course.rating ?? 0}
                        reviewsCount={course.ratingCount ?? 0}
                      />
                    ))}
                  </div>
                )}

                {/* Pagination Controls */}
                {coursePagination.totalPages > 1 && (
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
                      <span>
                        Trang {page} / {coursePagination.totalPages}
                      </span>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const newP = Math.min(coursePagination.totalPages, page + 1);
                        setPage(newP);
                        updateFilters({ page: newP });
                      }}
                      disabled={page >= coursePagination.totalPages}
                      className="rounded-xl border-slate-200 text-xs"
                    >
                      Sau <ChevronRight className="w-4 h-4 ml-1" />
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
