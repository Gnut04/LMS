import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, Link } from 'react-router-dom';
import { instructorService } from '@/services/instructor.service';
import { Header } from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  Plus, 
  BookOpen, 
  Users, 
  DollarSign, 
  Star, 
  Search, 
  Edit, 
  Trash2, 
  CheckCircle, 
  Eye,
  Layers,
  Clock,
  XCircle,
  Send,
  AlertCircle,
  Wallet
} from 'lucide-react';
import { removeVietnameseTones } from '@/lib/utils';

export function InstructorDashboard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'pending_review' | 'draft' | 'rejected'>('all');

  // Lấy dữ liệu khóa học và số liệu giảng viên
  const { data, isLoading, refetch: refetchInstructorCourses } = useQuery({
    queryKey: ['instructor-courses'],
    queryFn: () => instructorService.getMyCourses(),
    refetchInterval: 4000,
  });

  const responseData = (data as any)?.data;
  const courses: any[] = responseData?.courses || [];
  const stats = responseData?.stats || {
    totalCourses: 0,
    totalStudents: 0,
    totalRevenue: 0,
    averageRating: 5.0,
  };

  // Mutation gửi yêu cầu phê duyệt
  const submitForReviewMutation = useMutation({
    mutationFn: (courseId: string) => instructorService.submitForReview(courseId),
    onSuccess: async (res) => {
      alert(res.message || 'Đã gửi yêu cầu phê duyệt khóa học tới Ban Quản trị!');
      await refetchInstructorCourses();
      queryClient.invalidateQueries({ queryKey: ['instructor-courses'] });
      queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
    },
    onError: (err: any) => {
      alert(`Lỗi: ${err?.response?.data?.error || err.message || 'Không thể gửi duyệt'}`);
    },
  });

  // Mutation xóa khóa học
  const deleteMutation = useMutation({
    mutationFn: (courseId: string) => instructorService.deleteCourse(courseId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['instructor-courses'] });
      queryClient.invalidateQueries({ queryKey: ['publishedCourses'] });
      queryClient.invalidateQueries({ queryKey: ['explore-courses'] });
    },
  });

  const handleDelete = (courseId: string, title: string) => {
    if (window.confirm(`Bạn có chắc chắn muốn xóa khóa học "${title}"? Thao tác này không thể hoàn tác.`)) {
      deleteMutation.mutate(courseId);
    }
  };

  const handleSubmitForReview = (courseId: string, title: string) => {
    if (window.confirm(`Bạn có chắc chắn muốn gửi khóa học "${title}" để Ban Quản trị phê duyệt xuất bản?`)) {
      submitForReviewMutation.mutate(courseId);
    }
  };

  // Lọc tìm kiếm không dấu và theo trạng thái
  const filteredCourses = useMemo(() => {
    return courses.filter((c) => {
      // Lọc trạng thái
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;

      // Lọc từ khóa
      if (searchQuery.trim()) {
        const qNorm = removeVietnameseTones(searchQuery);
        const titleNorm = removeVietnameseTones(c.title);
        const catNorm = c.categoryId?.name ? removeVietnameseTones(c.categoryId.name) : '';
        if (!titleNorm.includes(qNorm) && !catNorm.includes(qNorm)) return false;
      }

      return true;
    });
  }, [courses, statusFilter, searchQuery]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <Header />

      {/* ── Hero & Studio Banner ────────────────────────────────────────── */}
      <section className="bg-slate-900 text-white py-10 px-4 border-b border-slate-800">
        <div className="container mx-auto max-w-7xl">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 text-blue-400 text-xs font-semibold uppercase tracking-wider mb-2">
                <Layers className="w-4 h-4" />
                <span>Instructor Studio Portal</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Bảng điều khiển Giảng viên
              </h1>
              <p className="text-slate-400 text-sm mt-1 max-w-xl">
                Quản lý và cập nhật nội dung bài giảng, gửi duyệt khóa học và theo dõi doanh thu học viên.
              </p>
            </div>

            <div className="flex items-center gap-3 self-start md:self-auto">
              <Link to="/instructor/revenue">
                <Button
                  variant="outline"
                  className="border-slate-700 bg-slate-800 hover:bg-slate-700 text-emerald-400 hover:text-emerald-300 font-semibold rounded-xl h-11 px-4 shadow-sm"
                >
                  <Wallet className="w-4 h-4 mr-2" /> Doanh thu & Rút tiền
                </Button>
              </Link>

              <Button
                onClick={() => navigate('/instructor/courses/new')}
                className="bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-11 px-5 shadow-lg shadow-blue-600/20"
              >
                <Plus className="w-4 h-4 mr-2" /> Tạo khóa học mới
              </Button>
            </div>
          </div>

          {/* ── 4 Key Metric Cards ─────────────────────────────────────── */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-8">
            <div className="bg-slate-800/90 border border-slate-700/80 p-5 rounded-2xl">
              <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
                <span>Khóa học của tôi</span>
                <Layers className="w-4 h-4 text-blue-400" />
              </div>
              <span className="text-2xl font-bold text-white block">{stats.totalCourses}</span>
              <span className="text-[11px] text-slate-500 mt-1 block">Khóa học đã tạo</span>
            </div>

            <div className="bg-slate-800/90 border border-slate-700/80 p-5 rounded-2xl">
              <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
                <span>Tổng học viên</span>
                <Users className="w-4 h-4 text-emerald-400" />
              </div>
              <span className="text-2xl font-bold text-white block">{stats.totalStudents}</span>
              <span className="text-[11px] text-slate-500 mt-1 block">
                Học viên duy nhất ({stats.totalEnrollments ?? stats.totalStudents} lượt ghi danh)
              </span>
            </div>

            <div className="bg-slate-800/90 border border-slate-700/80 p-5 rounded-2xl">
              <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
                <span>Tổng doanh thu</span>
                <DollarSign className="w-4 h-4 text-amber-400" />
              </div>
              <span className="text-2xl font-bold text-amber-400 block">
                {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(stats.totalRevenue)}
              </span>
              <span className="text-[11px] text-slate-500 mt-1 block">Doanh số tích lũy</span>
            </div>

            <div className="bg-slate-800/90 border border-slate-700/80 p-5 rounded-2xl">
              <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
                <span>Đánh giá trung bình</span>
                <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
              </div>
              <span className="text-2xl font-bold text-white block">{stats.averageRating.toFixed(1)} / 5.0</span>
              <span className="text-[11px] text-slate-500 mt-1 block">Dựa trên đánh giá học viên</span>
            </div>
          </div>
        </div>
      </section>

      {/* ── Main Courses Management Table ───────────────────────────── */}
      <main className="container mx-auto max-w-7xl px-4 py-8 flex-1">
        {/* Action & Filter Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          {/* Status Tabs */}
          <div className="flex bg-slate-200/80 p-1 rounded-xl w-fit text-xs font-medium overflow-x-auto">
            <button
              onClick={() => setStatusFilter('all')}
              className={`px-3.5 py-2 rounded-lg transition-all whitespace-nowrap ${
                statusFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tất cả ({courses.length})
            </button>
            <button
              onClick={() => setStatusFilter('published')}
              className={`px-3.5 py-2 rounded-lg transition-all whitespace-nowrap ${
                statusFilter === 'published'
                  ? 'bg-white text-slate-900 shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đã xuất bản ({courses.filter((c) => c.status === 'published').length})
            </button>
            <button
              onClick={() => setStatusFilter('pending_review')}
              className={`px-3.5 py-2 rounded-lg transition-all whitespace-nowrap ${
                statusFilter === 'pending_review'
                  ? 'bg-white text-amber-800 shadow-sm font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Chờ duyệt ({courses.filter((c) => c.status === 'pending_review').length})
            </button>
            <button
              onClick={() => setStatusFilter('draft')}
              className={`px-3.5 py-2 rounded-lg transition-all whitespace-nowrap ${
                statusFilter === 'draft'
                  ? 'bg-white text-slate-900 shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bản nháp ({courses.filter((c) => c.status === 'draft').length})
            </button>
            <button
              onClick={() => setStatusFilter('rejected')}
              className={`px-3.5 py-2 rounded-lg transition-all whitespace-nowrap ${
                statusFilter === 'rejected'
                  ? 'bg-white text-red-700 shadow-sm font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bị từ chối ({courses.filter((c) => c.status === 'rejected').length})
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

        {/* ── Courses Table ────────────────────────────────────────────── */}
        {isLoading ? (
          <div className="py-20 text-center space-y-3">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-slate-500 text-sm">Đang tải danh sách khóa học của bạn...</p>
          </div>
        ) : filteredCourses.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center max-w-lg mx-auto shadow-sm space-y-4 my-8">
            <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto">
              <BookOpen className="w-8 h-8" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                {searchQuery ? 'Không tìm thấy khóa học phù hợp' : 'Chưa có khóa học nào'}
              </h3>
              <p className="text-slate-500 text-xs sm:text-sm mt-1 max-w-sm mx-auto">
                Bắt đầu chia sẻ kiến thức của bạn bằng cách tạo khóa học đầu tiên ngay hôm nay.
              </p>
            </div>
            <Button
              onClick={() => navigate('/instructor/courses/new')}
              className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl"
            >
              <Plus className="w-4 h-4 mr-1.5" /> Tạo khóa học mới
            </Button>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold uppercase text-[11px] tracking-wider">
                  <tr>
                    <th className="py-4 px-6">Khóa học</th>
                    <th className="py-4 px-4">Danh mục</th>
                    <th className="py-4 px-4">Giá bán</th>
                    <th className="py-4 px-4">Học viên</th>
                    <th className="py-4 px-4">Trạng thái</th>
                    <th className="py-4 px-6 text-right">Hành động</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCourses.map((c) => {
                    const isPublished = c.status === 'published';
                    const isPending = c.status === 'pending_review';
                    const isRejected = c.status === 'rejected';
                    const isDraft = c.status === 'draft' || !c.status;

                    const priceFormatted = c.isFree
                      ? 'Miễn phí'
                      : new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(c.price);

                    return (
                      <tr key={c._id} className="hover:bg-slate-50/80 transition-colors group">
                        {/* Course Info */}
                        <td className="py-4 px-6">
                          <div className="flex items-center gap-3.5">
                            <div className="w-16 h-10 rounded-lg overflow-hidden bg-slate-950 shrink-0 border border-slate-200">
                              <img
                                src={c.thumbnail || 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=800&q=80'}
                                alt={c.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 max-w-xs sm:max-w-md">
                              <p className="font-bold text-slate-900 line-clamp-1 group-hover:text-blue-600 transition-colors">
                                {c.title}
                              </p>
                              <span className="text-[11px] text-slate-400 block mt-0.5">
                                {c.totalLessons || 0} bài giảng • {c.level || 'Cơ bản'}
                              </span>

                              {/* Rejection Reason Notice */}
                              {isRejected && c.rejectionReason && (
                                <div className="mt-1.5 p-2 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-1.5">
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-500" />
                                  <div>
                                    <span className="font-bold">Lý do từ chối:</span> {c.rejectionReason}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Category */}
                        <td className="py-4 px-4 text-slate-600 font-medium">
                          {c.categoryId?.name || 'Chung'}
                        </td>

                        {/* Price */}
                        <td className="py-4 px-4 font-bold text-slate-900">
                          {priceFormatted}
                        </td>

                        {/* Students */}
                        <td className="py-4 px-4 text-slate-600">
                          <span className="font-semibold text-slate-900">{c.enrollmentCount || 0}</span> học viên
                        </td>

                        {/* Status */}
                        <td className="py-4 px-4">
                          {isPublished ? (
                            <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
                              <CheckCircle className="w-3 h-3 text-emerald-600" /> Đã xuất bản
                            </span>
                          ) : isPending ? (
                            <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-300 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                              <Clock className="w-3 h-3 text-amber-600 animate-spin" /> Chờ duyệt
                            </span>
                          ) : isRejected ? (
                            <span className="inline-flex items-center gap-1 bg-red-50 text-red-700 border border-red-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                              <XCircle className="w-3 h-3 text-red-600" /> Bị từ chối
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
                              Bản nháp
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-4 px-6 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Edit Curriculum */}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => navigate(`/instructor/courses/${c._id}/edit`)}
                              className="rounded-lg h-8 px-2.5 text-xs font-semibold border-slate-200 text-slate-700 hover:bg-blue-50 hover:text-blue-600"
                              title="Soạn thảo nội dung bài giảng"
                            >
                              <Edit className="w-3.5 h-3.5 mr-1" /> Soạn bài
                            </Button>

                            {/* Gửi phê duyệt cho Draft hoặc Rejected */}
                            {(isDraft || isRejected) && (
                              <Button
                                size="sm"
                                onClick={() => handleSubmitForReview(c._id, c.title)}
                                disabled={submitForReviewMutation.isPending}
                                className="bg-amber-600 hover:bg-amber-700 text-white rounded-lg h-8 px-2.5 text-xs font-semibold shadow-2xs"
                                title="Gửi Ban Quản trị phê duyệt"
                              >
                                <Send className="w-3.5 h-3.5 mr-1" /> {isRejected ? 'Gửi duyệt lại' : 'Gửi duyệt'}
                              </Button>
                            )}

                            {/* Xem trang khóa học (Eye icon) */}
                            <Link to={`/courses/${c.slug}`} target="_blank">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="rounded-lg h-8 px-2 text-xs font-medium text-slate-500 hover:text-blue-600 hover:bg-blue-50"
                                title="Xem trang khóa học"
                              >
                                <Eye className="w-3.5 h-3.5 mr-1" />
                                <span>Xem</span>
                              </Button>
                            </Link>

                            {/* Xóa khóa học (Trash icon) */}
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDelete(c._id, c.title)}
                              disabled={deleteMutation.isPending}
                              className="rounded-lg h-8 px-2 text-xs text-slate-400 hover:text-red-600 hover:bg-red-50"
                              title="Xóa khóa học"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
