import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminService, type AdminCourseItem } from '@/services/admin.service';
import { courseService, type Category } from '@/services/course.service';
import { sectionService } from '@/services/section.service';
import { parseErrorMessage } from '@/services/api';
import { useHighlightTarget } from '@/hooks/useHighlightTarget';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  Search, 
  CheckCircle2, 
  XCircle, 
  Eye, 
  Clock, 
  BookOpen, 
  AlertTriangle,
  GraduationCap,
  Layers,
  X,
  ExternalLink,
  Ban,
  Archive
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';

export function AdminCourses() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const targetCourseId = searchParams.get('courseId');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [page, setPage] = useState(1);

  // State cho Modal duyệt, từ chối và gỡ xuất bản
  const [approvingCourse, setApprovingCourse] = useState<AdminCourseItem | null>(null);
  const [rejectingCourse, setRejectingCourse] = useState<AdminCourseItem | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [unpublishingCourse, setUnpublishingCourse] = useState<AdminCourseItem | null>(null);
  const [unpublishReason, setUnpublishReason] = useState('');

  // State cho Modal xem trước
  const [previewingCourse, setPreviewingCourse] = useState<AdminCourseItem | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Fetch danh mục
  const { data: categoriesData } = useQuery({
    queryKey: ['categories'],
    queryFn: () => courseService.getCategories(),
  });
  const categories: Category[] = (categoriesData as any)?.data || [];

  // Fetch danh sách khóa học (chu kỳ 30s tránh chạm ngưỡng Rate Limit 429)
  const { data, isLoading, isFetching, refetch: refetchAdminCourses } = useQuery({
    queryKey: ['admin-courses', debouncedSearch, selectedStatus, selectedCategory, page, targetCourseId],
    queryFn: () =>
      adminService.getCourses({
        q: debouncedSearch || undefined,
        status: selectedStatus,
        categoryId: selectedCategory,
        page,
        limit: 15,
        focusId: page === 1 && targetCourseId ? targetCourseId : undefined,
      }),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });

  const { highlightedId } = useHighlightTarget(targetCourseId, !isLoading && Boolean(data));

  const responseData = (data as any)?.data;
  const courses: AdminCourseItem[] = responseData?.courses || [];
  const pendingCount = responseData?.pendingCount || 0;
  const pagination = responseData?.pagination || { total: 0, totalPages: 1 };
  const serverTotalPages = responseData?.pagination?.totalPages;

  useEffect(() => {
    if (!isLoading && !isFetching && typeof serverTotalPages === 'number' && serverTotalPages >= 1 && page > serverTotalPages) {
      setPage(serverTotalPages);
    }
  }, [isLoading, isFetching, serverTotalPages, page]);

  // Fetch syllabus cho preview modal
  const { data: syllabusData, isLoading: isLoadingSyllabus } = useQuery({
    queryKey: ['admin-preview-syllabus', previewingCourse?._id],
    queryFn: () => sectionService.getSectionsByCourse(previewingCourse!._id),
    enabled: !!previewingCourse?._id,
  });
  const rawSyllabus = (syllabusData as any)?.data;
  const previewSections: any[] = Array.isArray(rawSyllabus) ? rawSyllabus : (rawSyllabus?.sections || []);

  // Mutation Duyệt khóa học
  const approveMutation = useMutation({
    mutationFn: (courseId: string) => adminService.approveCourse(courseId),
    onSuccess: async (res) => {
      setApprovingCourse(null);
      toast.success(res.message || 'Phê duyệt khóa học thành công!');
      await refetchAdminCourses();
      queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
      queryClient.invalidateQueries({ queryKey: ['instructor-courses'] });
      queryClient.invalidateQueries({ queryKey: ['explore-courses'] });
      queryClient.invalidateQueries({ queryKey: ['course-edit'] });
      queryClient.invalidateQueries({ queryKey: ['course'] });
    },
    onError: (err: any) => {
      setApprovingCourse(null);
      toast.error(parseErrorMessage(err) || 'Không thể phê duyệt khóa học');
    },
  });

  // Mutation Từ chối khóa học
  const rejectMutation = useMutation({
    mutationFn: ({ courseId, reason }: { courseId: string; reason: string }) =>
      adminService.rejectCourse(courseId, reason),
    onSuccess: async (res) => {
      toast.success(res.message || 'Đã gửi phản hồi từ chối khóa học');
      await refetchAdminCourses();
      queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
      queryClient.invalidateQueries({ queryKey: ['instructor-courses'] });
      queryClient.invalidateQueries({ queryKey: ['course-edit'] });
      setRejectingCourse(null);
      setRejectionReason('');
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể từ chối khóa học');
    },
  });

  // Mutation Gỡ xuất bản
  const unpublishMutation = useMutation({
    mutationFn: ({ courseId, reason }: { courseId: string; reason?: string }) =>
      adminService.unpublishCourse(courseId, reason),
    onSuccess: async (res) => {
      setUnpublishingCourse(null);
      setUnpublishReason('');
      toast.success(res.message || 'Đã gỡ khóa học về bản nháp');
      await refetchAdminCourses();
      queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
      queryClient.invalidateQueries({ queryKey: ['instructor-courses'] });
      queryClient.invalidateQueries({ queryKey: ['explore-courses'] });
      queryClient.invalidateQueries({ queryKey: ['course-edit'] });
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể gỡ khóa học');
    },
  });

  const handleApprove = (course: AdminCourseItem) => {
    setApprovingCourse(course);
  };

  const handleOpenReject = (course: AdminCourseItem) => {
    setRejectingCourse(course);
    setRejectionReason('');
  };

  const handleConfirmReject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectionReason.trim() || !rejectingCourse) return;
    rejectMutation.mutate({ courseId: rejectingCourse._id, reason: rejectionReason.trim() });
  };

  const handleUnpublish = (course: AdminCourseItem) => {
    setUnpublishingCourse(course);
    setUnpublishReason('');
  };

  const statusTabs = [
    { id: 'all', label: 'Tất cả' },
    { id: 'pending_review', label: 'Chờ duyệt', badge: pendingCount },
    { id: 'published', label: 'Đã xuất bản' },
    { id: 'draft', label: 'Bản nháp' },
    { id: 'rejected', label: 'Bị từ chối' },
    { id: 'archived', label: 'Đã lưu trữ' },
  ];

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Quản lý & Kiểm duyệt Khóa học</h2>
          <p className="text-xs text-slate-500">Xem xét nội dung bài giảng, phê duyệt hoặc từ chối yêu cầu xuất bản từ giảng viên.</p>
        </div>

        {pendingCount > 0 && (
          <div className="inline-flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold px-3 py-1.5 rounded-xl shadow-2xs">
            <Clock className="w-4 h-4 text-amber-600 animate-pulse" />
            <span>Có <strong>{pendingCount}</strong> khóa học đang chờ phê duyệt</span>
          </div>
        )}
      </div>

      {/* Status Filter Tabs */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 pb-2 overflow-x-auto">
        {statusTabs.map((tab) => {
          const isActive = selectedStatus === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => {
                setSelectedStatus(tab.id);
                setPage(1);
              }}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge > 0 && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                    isActive ? 'bg-white text-blue-700' : 'bg-amber-100 text-amber-800 border border-amber-300'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Search & Category Filter */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            type="text"
            placeholder="Tìm theo tên khóa học..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            className="pl-9 h-9 text-xs bg-slate-50 border-slate-200 rounded-xl"
          />
        </div>

        {/* Category Filter */}
        <select
          value={selectedCategory}
          onChange={(e) => {
            setSelectedCategory(e.target.value);
            setPage(1);
          }}
          className="h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700 focus:outline-none"
        >
          <option value="all">Tất cả danh mục</option>
          {categories.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Courses Table */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
        {isLoading ? (
          <div className="text-center py-16">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            <p className="text-xs text-slate-400">Đang tải danh sách khóa học...</p>
          </div>
        ) : courses.length === 0 ? (
          <div className="text-center py-16 text-slate-400 text-xs">
            Không tìm thấy khóa học nào phù hợp với bộ lọc hiện tại.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold sticky top-0 z-10 shadow-2xs">
                <tr>
                  <th className="py-3 px-4 bg-slate-50">Khóa học</th>
                  <th className="py-3 px-4 bg-slate-50">Giảng viên</th>
                  <th className="py-3 px-4 bg-slate-50">Danh mục</th>
                  <th className="py-3 px-4 bg-slate-50">Giá</th>
                  <th className="py-3 px-4 bg-slate-50">Bài học</th>
                  <th className="py-3 px-4 bg-slate-50">Trạng thái</th>
                  <th className="py-3 px-4 text-right bg-slate-50">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {courses.map((course) => {
                  const instructorName = course.instructorId?.profile?.firstName
                    ? `${course.instructorId.profile.firstName} ${course.instructorId.profile.lastName || ''}`.trim()
                    : course.instructorId?.email?.split('@')[0] || 'Giảng viên';

                  const isPending = course.status === 'pending_review';
                  const isPublished = course.status === 'published';
                  const isRejected = course.status === 'rejected';
                  const isArchived = course.status === 'archived';

                  return (
                    <tr
                      key={course._id}
                      data-highlight-id={course._id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        highlightedId === course._id ? 'notification-highlight-target' : ''
                      }`}
                    >
                      {/* Course info */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-9 rounded-lg bg-slate-100 border border-slate-200 shrink-0 overflow-hidden">
                            {course.thumbnail ? (
                              <img src={course.thumbnail} alt={course.title} className="w-full h-full object-cover" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-slate-300">
                                <BookOpen className="w-4 h-4" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 max-w-[220px]">
                            <span className="font-bold text-slate-900 block truncate" title={course.title}>
                              {course.title}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono block truncate">/{course.slug}</span>
                          </div>
                        </div>
                      </td>

                      {/* Instructor */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 font-medium text-slate-800">
                          <GraduationCap className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                          <span className="truncate max-w-[120px]">{instructorName}</span>
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-3 px-4">
                        <span className="inline-block font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md text-[11px]">
                          {course.categoryId?.name || 'Khác'}
                        </span>
                      </td>

                      {/* Price */}
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {course.price === 0
                          ? 'Miễn phí'
                          : new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(course.price)}
                      </td>

                      {/* Lessons Count */}
                      <td className="py-3 px-4 text-slate-500 font-medium">
                        {course.totalLessons || 0} bài
                      </td>

                      {/* Status */}
                      <td className="py-3 px-4">
                        {isPending ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-300">
                            <Clock className="w-3 h-3 animate-spin" /> Chờ duyệt
                          </span>
                        ) : isPublished ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" /> Đã xuất bản
                          </span>
                        ) : isRejected ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
                              <XCircle className="w-3 h-3" /> Bị từ chối
                            </span>
                            {course.rejectionReason && (
                              <p className="text-[10px] text-red-500 truncate max-w-[140px]" title={course.rejectionReason}>
                                {course.rejectionReason}
                              </p>
                            )}
                          </div>
                        ) : isArchived ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                            <Archive className="w-3 h-3" /> Đã lưu trữ
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                            Bản nháp
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {/* Xem trước */}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setPreviewingCourse(course)}
                            className="h-7 px-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg text-xs"
                            title="Xem trước nội dung khóa học"
                          >
                            <Eye className="w-3.5 h-3.5 mr-1" />
                            <span>Xem trước</span>
                          </Button>

                          {/* Duyệt & Từ chối cho pending */}
                          {isPending && (
                            <>
                              <Button
                                size="sm"
                                onClick={() => handleApprove(course)}
                                disabled={approveMutation.isPending}
                                className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-2xs"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Duyệt
                              </Button>

                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleOpenReject(course)}
                                disabled={rejectMutation.isPending}
                                className="h-7 px-2.5 border-red-200 text-red-600 hover:bg-red-50 rounded-lg text-xs font-medium"
                              >
                                <XCircle className="w-3.5 h-3.5 mr-1" /> Từ chối
                              </Button>
                            </>
                          )}

                          {/* Gỡ xuất bản nếu đang published */}
                          {isPublished && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleUnpublish(course)}
                              disabled={unpublishMutation.isPending}
                              className="h-7 px-2 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg text-xs"
                              title="Gỡ khóa học về bản nháp"
                            >
                              <Ban className="w-3.5 h-3.5 mr-1" /> Gỡ khóa học
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Trang {page} / {pagination.totalPages}</span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="h-7 text-xs rounded-lg"
              >
                Trước
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                disabled={page >= pagination.totalPages}
                className="h-7 text-xs rounded-lg"
              >
                Sau
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* ── Modal Nhập lý do từ chối ──────────────────────────────────── */}
      {rejectingCourse && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 text-red-600">
                <AlertTriangle className="w-4 h-4" />
                Từ chối phê duyệt khóa học
              </h3>
              <button
                onClick={() => setRejectingCourse(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Bạn đang từ chối khóa học <strong>"{rejectingCourse.title}"</strong>. Vui lòng nhập lý do cụ thể để giảng viên biết cần chỉnh sửa điểm nào.
            </p>

            <form onSubmit={handleConfirmReject} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Lý do từ chối *</label>
                <textarea
                  rows={4}
                  required
                  placeholder="Ví dụ: Nội dung video chưa rõ nét, cần bổ sung bài đọc lý thuyết và tài liệu thực hành..."
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 focus:ring-1 focus:ring-red-500 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setRejectingCourse(null)}
                  className="text-xs text-slate-500 rounded-xl"
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={rejectMutation.isPending}
                  className="bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-xl px-4"
                >
                  Xác nhận từ chối
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Modal Xem trước nội dung khóa học (Preview) ────────────────── */}
      {previewingCourse && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Header Modal */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0 bg-slate-50/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center font-bold shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">{previewingCourse.title}</h3>
                  <span className="text-[11px] text-slate-400">
                    Giảng viên: {previewingCourse.instructorId?.email} • Danh mục: {previewingCourse.categoryId?.name}
                  </span>
                </div>
              </div>

              <button
                onClick={() => setPreviewingCourse(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto flex-1 space-y-5 text-xs text-slate-700">
              {/* Basic Details */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <span className="text-[11px] text-slate-400 block">Giá bán</span>
                  <span className="font-bold text-slate-900">
                    {previewingCourse.price === 0
                      ? 'Miễn phí'
                      : new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(previewingCourse.price)}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <span className="text-[11px] text-slate-400 block">Cấp độ</span>
                  <span className="font-bold text-slate-900 uppercase">{previewingCourse.level}</span>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <span className="text-[11px] text-slate-400 block">Tổng bài học</span>
                  <span className="font-bold text-slate-900">{previewingCourse.totalLessons || 0} bài</span>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <span className="text-[11px] text-slate-400 block">Trạng thái</span>
                  <span className="font-bold text-blue-700 capitalize">{previewingCourse.status}</span>
                </div>
              </div>

              {/* Syllabus Structure */}
              <div>
                <h4 className="font-bold text-sm text-slate-900 mb-3 flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-blue-600" /> Cấu trúc giáo trình (Syllabus)
                </h4>

                {isLoadingSyllabus ? (
                  <div className="text-center py-8">
                    <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-1" />
                    <p className="text-slate-400 text-[11px]">Đang tải cấu trúc chương trình học...</p>
                  </div>
                ) : previewSections.length === 0 ? (
                  <div className="text-center py-6 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    Khóa học này chưa có chương mục nào.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {previewSections.map((sec, secIdx) => (
                      <div key={sec._id || secIdx} className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                        <div className="flex items-center justify-between font-bold text-slate-800">
                          <span>Chương {secIdx + 1}: {sec.title}</span>
                          <span className="text-[11px] text-slate-400 font-normal">{(sec.lessons || []).length} bài học</span>
                        </div>

                        {sec.lessons && sec.lessons.length > 0 && (
                          <div className="space-y-1.5 pl-3 border-l-2 border-blue-200 mt-2">
                            {sec.lessons.map((les: any, lesIdx: number) => (
                              <div key={les._id || lesIdx} className="flex items-center justify-between py-1 text-[11px]">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-slate-400">{lesIdx + 1}.</span>
                                  <span className="font-medium text-slate-700 truncate">{les.title}</span>
                                  {les.isPreview && (
                                    <span className="text-[9px] bg-blue-50 text-blue-600 border border-blue-200 px-1.5 rounded">
                                      Xem trước
                                    </span>
                                  )}
                                </div>
                                <span className="text-slate-400 text-[10px] capitalize">{les.type}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Footer Modal with Action buttons */}
            <div className="p-4 border-t border-slate-100 flex items-center justify-between bg-slate-50/50">
              <Link
                to={`/courses/${previewingCourse.slug}`}
                target="_blank"
                className="text-xs text-blue-600 hover:underline flex items-center gap-1 font-semibold"
              >
                Mở trang khóa học <ExternalLink className="w-3.5 h-3.5" />
              </Link>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPreviewingCourse(null)}
                  className="text-xs rounded-xl h-8 px-4"
                >
                  Đóng
                </Button>

                {previewingCourse.status === 'pending_review' && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        handleOpenReject(previewingCourse);
                        setPreviewingCourse(null);
                      }}
                      className="text-xs border-red-200 text-red-600 hover:bg-red-50 rounded-xl h-8 px-3"
                    >
                      Từ chối
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        handleApprove(previewingCourse);
                        setPreviewingCourse(null);
                      }}
                      className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl h-8 px-4 font-semibold"
                    >
                      Phê duyệt ngay
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal Xác nhận Phê duyệt Khóa học ───────────────────────── */}
      {approvingCourse && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Xác nhận phê duyệt khóa học</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Bạn có chắc chắn muốn phê duyệt và xuất bản công khai khóa học{' '}
              <strong>&ldquo;{approvingCourse.title}&rdquo;</strong>?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setApprovingCourse(null)}
                className="text-xs rounded-xl"
              >
                Hủy
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={approveMutation.isPending}
                onClick={() => approveMutation.mutate(approvingCourse._id)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl px-4"
              >
                {approveMutation.isPending ? 'Đang duyệt...' : 'Xác nhận xuất bản'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal Gỡ Xuất Bản Khóa học (kèm lý do tùy chọn) ─────────── */}
      {unpublishingCourse && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              unpublishMutation.mutate({
                courseId: unpublishingCourse._id,
                reason: unpublishReason.trim() || undefined,
              });
            }}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900">Gỡ khóa học về trạng thái Bản nháp</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Khóa học <strong>&ldquo;{unpublishingCourse.title}&rdquo;</strong> sẽ bị ẩn khỏi trang Khám phá (học viên đã mua vẫn tiếp tục học bình thường).
            </p>
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Lý do gỡ xuất bản (gửi thông báo tới Giảng viên - tùy chọn)
              </label>
              <textarea
                rows={3}
                placeholder="Ví dụ: Cần cập nhật lại nội dung hoặc vi phạm bản quyền video..."
                value={unpublishReason}
                onChange={(e) => setUnpublishReason(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 focus:ring-1 focus:ring-amber-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setUnpublishingCourse(null);
                  setUnpublishReason('');
                }}
                className="text-xs rounded-xl"
              >
                Hủy
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={unpublishMutation.isPending}
                className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-xl px-4"
              >
                {unpublishMutation.isPending ? 'Đang xử lý...' : 'Xác nhận gỡ nháp'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
