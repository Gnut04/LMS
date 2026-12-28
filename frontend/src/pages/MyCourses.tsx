import { useState, useMemo, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { enrollmentService, type MyCourseItem } from '@/services/enrollment.service';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { 
  BookOpen, 
  PlayCircle, 
  CheckCircle2, 
  Clock, 
  Award, 
  GraduationCap,
  ArrowRight,
  Search,
  Receipt
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { removeVietnameseTones } from '@/lib/utils';

export function MyCourses() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, accessToken, isAuthInitializing } = useAuthStore();
  const [activeTab, setActiveTab] = useState<'all' | 'in_progress' | 'completed'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Chuyển hướng nếu chưa đăng nhập (chờ khôi phục phiên xong khi F5)
  useEffect(() => {
    if (!isAuthInitializing && !isAuthenticated) {
      navigate(`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
    }
  }, [isAuthInitializing, isAuthenticated, location.pathname, location.search, navigate]);

  // Lấy danh sách khóa học của tôi
  const { data: myCoursesData, isLoading } = useQuery({
    queryKey: ['my-courses'],
    queryFn: () => enrollmentService.getMyCourses(),
    enabled: isAuthenticated && !!accessToken,
  });

  const enrollments: MyCourseItem[] = useMemo(() => {
    return (myCoursesData as any)?.data || [];
  }, [myCoursesData]);

  // Thống kê số lượng
  const stats = useMemo(() => {
    const total = enrollments.length;
    const completed = enrollments.filter((item) => item.progress?.isCompleted || item.status === 'completed').length;
    const inProgress = total - completed;
    return { total, inProgress, completed };
  }, [enrollments]);

  // Lọc theo Tab và Search
  const filteredEnrollments = useMemo(() => {
    return enrollments.filter((item) => {
      const course = item.courseId;
      if (!course) return false;

      // Lọc theo search (hỗ trợ cả có dấu và không dấu)
      if (searchQuery.trim()) {
        const queryNorm = removeVietnameseTones(searchQuery);
        const titleNorm = removeVietnameseTones(course.title);
        const instructorNorm = course.instructorId
          ? removeVietnameseTones(`${course.instructorId.profile?.firstName || ''} ${course.instructorId.profile?.lastName || ''}`)
          : '';
        const titleMatch = titleNorm.includes(queryNorm);
        const instructorMatch = instructorNorm.includes(queryNorm);
        if (!titleMatch && !instructorMatch) return false;
      }

      // Lọc theo Tab
      const isCompleted = item.progress?.isCompleted || item.status === 'completed';
      if (activeTab === 'in_progress') return !isCompleted;
      if (activeTab === 'completed') return isCompleted;
      return true;
    });
  }, [enrollments, activeTab, searchQuery]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <Header />

      {/* ── Hero Banner & Stats ────────────────────────────────────────── */}
      <section className="bg-slate-900 text-white py-10 px-4 border-b border-slate-800">
        <div className="container mx-auto max-w-6xl">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 text-blue-400 text-xs font-semibold uppercase tracking-wider mb-2">
                <GraduationCap className="w-4 h-4" />
                <span>Không gian học tập cá nhân</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Khóa học của tôi
              </h1>
              <p className="text-slate-400 text-sm mt-1 max-w-xl">
                Tiếp tục hoàn thiện các bài giảng đang học và theo dõi lộ trình phát triển kỹ năng của bạn.
              </p>
              <div className="mt-4">
                <Link to="/my-orders">
                  <Button
                    variant="outline"
                    size="sm"
                    className="bg-slate-800/80 border-slate-700 text-slate-200 hover:bg-slate-700 hover:text-white rounded-xl text-xs font-semibold h-8"
                  >
                    <Receipt className="w-3.5 h-3.5 mr-1.5 text-blue-400" />
                    Lịch sử đơn hàng
                  </Button>
                </Link>
              </div>
            </div>

            {/* Quick Metrics */}
            <div className="grid grid-cols-3 gap-3 sm:gap-4 shrink-0">
              <div className="bg-slate-800/80 border border-slate-700/80 p-3 sm:p-4 rounded-xl text-center">
                <span className="text-xl sm:text-2xl font-bold text-white block">{stats.total}</span>
                <span className="text-[11px] sm:text-xs text-slate-400">Đã đăng ký</span>
              </div>
              <div className="bg-slate-800/80 border border-slate-700/80 p-3 sm:p-4 rounded-xl text-center">
                <span className="text-xl sm:text-2xl font-bold text-blue-400 block">{stats.inProgress}</span>
                <span className="text-[11px] sm:text-xs text-slate-400">Đang học</span>
              </div>
              <div className="bg-slate-800/80 border border-slate-700/80 p-3 sm:p-4 rounded-xl text-center">
                <span className="text-xl sm:text-2xl font-bold text-emerald-400 block">{stats.completed}</span>
                <span className="text-[11px] sm:text-xs text-slate-400">Đã xong</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Main Content Area ────────────────────────────────────────── */}
      <main className="container mx-auto max-w-6xl px-4 py-8 flex-1">
        {/* Filter Tabs & Search Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          {/* Tabs */}
          <div className="flex bg-slate-200/80 p-1 rounded-xl w-fit text-xs sm:text-sm font-medium">
            <button
              onClick={() => setActiveTab('all')}
              className={`px-4 py-2 rounded-lg transition-all ${
                activeTab === 'all'
                  ? 'bg-white text-slate-900 shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tất cả ({stats.total})
            </button>
            <button
              onClick={() => setActiveTab('in_progress')}
              className={`px-4 py-2 rounded-lg transition-all ${
                activeTab === 'in_progress'
                  ? 'bg-white text-slate-900 shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đang học ({stats.inProgress})
            </button>
            <button
              onClick={() => setActiveTab('completed')}
              className={`px-4 py-2 rounded-lg transition-all ${
                activeTab === 'completed'
                  ? 'bg-white text-slate-900 shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đã hoàn thành ({stats.completed})
            </button>
          </div>

          {/* Search Input */}
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              type="text"
              placeholder="Tìm kiếm khóa học..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 bg-white border-slate-200 text-sm h-10 rounded-xl"
            />
          </div>
        </div>

        {/* ── Courses Grid ────────────────────────────────────────────── */}
        {isLoading ? (
          <div className="py-16 text-center space-y-3">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-slate-500 text-sm">Đang tải danh sách khóa học của bạn...</p>
          </div>
        ) : filteredEnrollments.length === 0 ? (
          /* Empty State */
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center max-w-lg mx-auto shadow-sm space-y-4 my-8">
            <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto">
              <BookOpen className="w-8 h-8" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                {searchQuery
                  ? 'Không tìm thấy khóa học phù hợp'
                  : activeTab === 'in_progress'
                  ? 'Chưa có khóa học nào đang học'
                  : activeTab === 'completed'
                  ? 'Chưa có khóa học nào hoàn thành'
                  : 'Bạn chưa đăng ký khóa học nào'}
              </h3>
              <p className="text-slate-500 text-xs sm:text-sm mt-1 max-w-sm mx-auto">
                {searchQuery
                  ? 'Thử tìm kiếm với từ khóa khác hoặc xóa bộ lọc.'
                  : activeTab === 'in_progress'
                  ? 'Hiện tại bạn không có khóa học nào đang dở dang.'
                  : activeTab === 'completed'
                  ? 'Hãy tiếp tục học tập và hoàn thành các bài học để đạt 100% tiến độ nhé!'
                  : 'Khám phá ngay hàng trăm khóa học hấp dẫn để bắt đầu nâng cao kiến thức.'}
              </p>
            </div>
            {!searchQuery && (
              <Button onClick={() => navigate('/')} className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl">
                Khám phá khóa học ngay <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredEnrollments.map((item) => {
              const course = item.courseId;
              const percentage = item.progress?.percentage || 0;
              const isCompleted = item.progress?.isCompleted || item.status === 'completed';
              const instructorName = course.instructorId?.profile
                ? `${course.instructorId.profile.firstName || ''} ${course.instructorId.profile.lastName || ''}`.trim() || 'Giảng viên LMS'
                : 'Giảng viên LMS';

              return (
                <Card 
                  key={item._id} 
                  className="overflow-hidden flex flex-col bg-white border-slate-200 hover:shadow-lg transition-all duration-300 group rounded-2xl"
                >
                  {/* Thumbnail & Badges */}
                  <div className="aspect-video w-full overflow-hidden relative bg-slate-950">
                    <img 
                      src={course.thumbnail || 'https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=800&q=80'} 
                      alt={course.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute top-3 right-3">
                      {isCompleted ? (
                        <span className="inline-flex items-center gap-1 bg-emerald-500 text-white text-[11px] font-semibold px-2.5 py-1 rounded-full shadow-md">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Hoàn thành 100%
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 bg-blue-600/90 backdrop-blur-sm text-white text-[11px] font-semibold px-2.5 py-1 rounded-full shadow-md">
                          <PlayCircle className="w-3.5 h-3.5" /> Đang học {percentage}%
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Card Content */}
                  <CardHeader className="p-5 pb-2">
                    <h3 className="font-bold text-base line-clamp-2 leading-tight text-slate-900 group-hover:text-blue-600 transition-colors">
                      {course.title}
                    </h3>
                    <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                      <span>{instructorName}</span>
                    </p>
                  </CardHeader>

                  <CardContent className="p-5 pt-2 flex-1 flex flex-col justify-end space-y-3">
                    {/* Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs font-medium">
                        <span className="text-slate-600">Tiến độ học</span>
                        <span className={isCompleted ? 'text-emerald-600 font-semibold' : 'text-blue-600 font-semibold'}>
                          {percentage}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                        <div 
                          className={`h-full rounded-full transition-all duration-500 ease-out ${
                            isCompleted ? 'bg-emerald-500' : 'bg-blue-600'
                          }`}
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[11px] text-slate-400 pt-0.5">
                        <span>{item.progress?.completedCount || 0}/{course.totalLessons || 0} bài học</span>
                        {item.lastAccessedAt && (
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" /> Gần đây
                          </span>
                        )}
                      </div>
                    </div>
                  </CardContent>

                  {/* Card Footer Actions */}
                  <CardFooter className="p-5 pt-0 border-t border-slate-100 mt-auto bg-slate-50/50 flex gap-2">
                    <Link 
                      to={`/courses/${course.slug}/learn`} 
                      className="flex-1"
                      onClick={(e) => {
                        if ((course.totalLessons || 0) === 0) {
                          e.preventDefault();
                          toast.warning('Khóa học này hiện đang trong quá trình cập nhật bài giảng. Giảng viên chưa phát hành bài học nào!');
                        }
                      }}
                    >
                      <Button 
                        className={`w-full text-xs sm:text-sm font-semibold rounded-xl ${
                          isCompleted
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : (course.totalLessons || 0) === 0
                            ? 'bg-slate-200 text-slate-500 hover:bg-slate-300'
                            : 'bg-blue-600 hover:bg-blue-700 text-white'
                        }`}
                      >
                        {isCompleted ? (
                          <>
                            <Award className="w-4 h-4 mr-1.5" /> Ôn tập lại
                          </>
                        ) : (course.totalLessons || 0) === 0 ? (
                          <>
                            <Clock className="w-4 h-4 mr-1.5" /> Đang cập nhật bài học
                          </>
                        ) : (
                          <>
                            <PlayCircle className="w-4 h-4 mr-1.5" /> Tiếp tục học
                          </>
                        )}
                      </Button>
                    </Link>
                    <Link to={`/courses/${course.slug}`}>
                      <Button variant="outline" size="icon" className="rounded-xl border-slate-200 text-slate-600 hover:text-slate-900" title="Xem chi tiết khóa học">
                        <BookOpen className="w-4 h-4" />
                      </Button>
                    </Link>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
