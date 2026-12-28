import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminService, type CategoryCourseItem } from '@/services/admin.service';
import { type Category } from '@/services/course.service';
import { parseErrorMessage } from '@/services/api';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  Plus, 
  Layers, 
  Edit, 
  Trash2, 
  X, 
  FolderPlus,
  BookOpen,
  Users,
  Star,
  ExternalLink,
  GraduationCap
} from 'lucide-react';
import { Link } from 'react-router-dom';

export function AdminCategories() {
  const queryClient = useQueryClient();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<any | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState<string>('');

  // Xem khóa học trong danh mục
  const [viewingCategory, setViewingCategory] = useState<any | null>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');

  // Fetch categories stats
  const { data: statsData, isLoading } = useQuery({
    queryKey: ['admin-stats'],
    queryFn: () => adminService.getStats(),
  });

  const categories = (statsData as any)?.data?.categoriesStats || [];

  // Query danh sách khóa học thuộc danh mục đang chọn
  const { data: categoryCoursesData, isLoading: isLoadingCourses } = useQuery({
    queryKey: ['category-courses', viewingCategory?._id],
    queryFn: () => adminService.getCategoryCourses(viewingCategory._id),
    enabled: !!viewingCategory?._id,
  });

  const categoryCourses: CategoryCourseItem[] = (categoryCoursesData as any)?.data?.courses || [];

  // Mutation Tạo danh mục
  const createCategoryMutation = useMutation({
    mutationFn: (payload: any) => adminService.createCategory(payload),
    onSuccess: () => {
      toast.success('Tạo danh mục thành công');
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      handleCloseModal();
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể tạo danh mục');
    },
  });

  // Mutation Cập nhật danh mục
  const updateCategoryMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: any }) =>
      adminService.updateCategory(id, payload),
    onSuccess: () => {
      toast.success('Cập nhật danh mục thành công');
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      handleCloseModal();
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể cập nhật danh mục');
    },
  });

  // Mutation Xóa danh mục
  const deleteCategoryMutation = useMutation({
    mutationFn: (id: string) => adminService.deleteCategory(id),
    onSuccess: () => {
      setDeletingCategory(null);
      toast.success('Đã xóa danh mục thành công');
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      if (viewingCategory?._id) setViewingCategory(null);
    },
    onError: (err: any) => {
      setDeletingCategory(null);
      toast.error(parseErrorMessage(err) || 'Không thể xóa danh mục');
    },
  });

  // Mutation Chuyển khóa học & Xóa danh mục
  const reassignDeleteMutation = useMutation({
    mutationFn: ({ id, targetCategoryId }: { id: string; targetCategoryId: string }) =>
      adminService.reassignAndDeleteCategory(id, targetCategoryId),
    onSuccess: (res) => {
      setDeletingCategory(null);
      setReassignTargetId('');
      toast.success(res.message || 'Đã chuyển khóa học và xóa danh mục thành công');
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      if (viewingCategory?._id) setViewingCategory(null);
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể chuyển khóa học và xóa danh mục');
    },
  });

  const handleOpenCreate = () => {
    setEditingCategory(null);
    setName('');
    setSlug('');
    setDescription('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (cat: Category, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingCategory(cat);
    setName(cat.name);
    setSlug(cat.slug);
    setDescription(cat.description || '');
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingCategory(null);
    setName('');
    setSlug('');
    setDescription('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (editingCategory) {
      updateCategoryMutation.mutate({
        id: editingCategory._id,
        payload: { name, slug, description },
      });
    } else {
      createCategoryMutation.mutate({ name, slug, description });
    }
  };

  const handleDelete = (cat: any, e: React.MouseEvent) => {
    e.stopPropagation();
    const otherCategories = categories.filter((c: any) => c._id !== cat._id);
    if (cat.courseCount > 0 && otherCategories.length === 0) {
      toast.warning(`Không thể xóa danh mục cuối cùng "${cat.name}" vì đang có ${cat.courseCount} khóa học liên quan.`);
      return;
    }
    setReassignTargetId(otherCategories[0]?._id || '');
    setDeletingCategory(cat);
  };

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Danh mục Khóa học</h2>
          <p className="text-xs text-slate-500">
            Quản lý cấu trúc phân loại. <strong>Nhấn vào từng danh mục</strong> để xem danh sách các khóa học bên trong.
          </p>
        </div>

        <Button
          onClick={handleOpenCreate}
          className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-4 h-9 shadow-2xs"
        >
          <Plus className="w-4 h-4 mr-1.5" /> Thêm danh mục mới
        </Button>
      </div>

      {/* Categories Grid / Table */}
      {isLoading ? (
        <div className="text-center py-16">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
          <p className="text-xs text-slate-400">Đang tải danh mục...</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {categories.map((cat: any) => (
            <div
              key={cat._id}
              onClick={() => setViewingCategory(cat)}
              className={`bg-white border rounded-2xl p-5 shadow-2xs flex flex-col justify-between space-y-4 cursor-pointer transition-all hover:shadow-md ${
                viewingCategory?._id === cat._id
                  ? 'border-blue-600 ring-2 ring-blue-100'
                  : 'border-slate-200 hover:border-blue-300'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center font-bold shrink-0">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="font-bold text-sm text-slate-900 leading-tight">{cat.name}</h4>
                      <span className="text-[11px] text-slate-400 font-mono">/{cat.slug}</span>
                    </div>
                  </div>

                  <span className="font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-lg text-xs shrink-0">
                    {cat.courseCount || 0} khóa học
                  </span>
                </div>

                <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                  {cat.description || 'Chưa có mô tả chi tiết cho danh mục này.'}
                </p>
              </div>

              {/* Action Buttons & View Hint */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-blue-600 hover:underline">
                  Nhấn để xem {cat.courseCount || 0} khóa học →
                </span>

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={(e) => handleOpenEdit(cat, e)}
                    className="h-7 px-2.5 rounded-lg text-xs text-slate-600 border-slate-200 hover:bg-slate-50"
                  >
                    <Edit className="w-3.5 h-3.5 mr-1 text-slate-500" /> Sửa
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => handleDelete(cat, e)}
                    className="h-7 px-2.5 rounded-lg text-xs text-slate-400 hover:text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-1" /> Xóa
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Modal Danh sách Khóa học trong Danh mục ───────────────────── */}
      {viewingCategory && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Header Modal */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0 bg-slate-50/50">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Khóa học thuộc danh mục: <span className="text-blue-700 font-extrabold">{viewingCategory.name}</span>
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Tổng cộng: {categoryCourses.length} khóa học
                  </span>
                </div>
              </div>

              <button
                onClick={() => setViewingCategory(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body Course List */}
            <div className="p-5 overflow-y-auto flex-1 space-y-3">
              {isLoadingCourses ? (
                <div className="text-center py-12">
                  <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                  <p className="text-xs text-slate-400">Đang tải danh sách khóa học...</p>
                </div>
              ) : categoryCourses.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  Danh mục này hiện chưa có khóa học nào được tạo.
                </div>
              ) : (
                categoryCourses.map((course) => {
                  const instructorName = course.instructorId?.profile?.firstName
                    ? `${course.instructorId.profile.firstName} ${course.instructorId.profile.lastName || ''}`.trim()
                    : course.instructorId?.email?.split('@')[0] || 'Giảng viên';

                  const statusMeta =
                    course.status === 'published'
                      ? { label: 'Đã xuất bản', cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200' }
                      : course.status === 'pending_review'
                      ? { label: 'Chờ duyệt', cls: 'bg-amber-50 text-amber-700 border border-amber-300' }
                      : course.status === 'rejected'
                      ? { label: 'Bị từ chối', cls: 'bg-red-50 text-red-700 border border-red-200' }
                      : course.status === 'archived'
                      ? { label: 'Đã lưu trữ', cls: 'bg-purple-50 text-purple-700 border border-purple-200' }
                      : { label: 'Bản nháp', cls: 'bg-slate-100 text-slate-500 border border-slate-200' };

                  return (
                    <div
                      key={course._id}
                      className="p-3.5 rounded-2xl bg-white border border-slate-200 hover:border-blue-200 shadow-2xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 transition-colors"
                    >
                      {/* Left: Thumbnail & Info */}
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-16 h-11 rounded-xl bg-slate-100 border border-slate-200 shrink-0 overflow-hidden">
                          {course.thumbnail || course.thumbnailUrl ? (
                            <img
                              src={course.thumbnail || course.thumbnailUrl}
                              alt={course.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-300">
                              <BookOpen className="w-5 h-5" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0">
                          <h4 className="font-bold text-xs text-slate-900 truncate" title={course.title}>
                            {course.title}
                          </h4>

                          <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-1 flex-wrap">
                            <span className="flex items-center gap-1 font-medium text-slate-700">
                              <GraduationCap className="w-3.5 h-3.5 text-blue-500" />
                              {instructorName}
                            </span>

                            <span className="flex items-center gap-1 text-slate-400">
                              <Users className="w-3 h-3" />
                              {course.enrollmentCount || 0} học viên
                            </span>

                            {course.ratingAverage !== undefined && course.ratingAverage > 0 && (
                              <span className="flex items-center gap-1 text-amber-500 font-semibold">
                                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                                {course.ratingAverage.toFixed(1)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Price, Status & Link */}
                      <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                        <div className="text-left sm:text-right">
                          <span className="text-xs font-bold text-slate-900 block">
                            {course.price === 0
                              ? 'Miễn phí'
                              : new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(course.price)}
                          </span>
                          <span
                            className={`inline-block text-[9px] font-bold px-1.5 py-0.2 rounded-md ${statusMeta.cls}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>

                        <Link
                          to={`/courses/${course.slug}`}
                          target="_blank"
                          className="p-1.5 text-blue-600 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                          title="Xem trang khóa học"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </Link>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer Modal */}
            <div className="p-4 border-t border-slate-100 flex justify-end bg-slate-50/50">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewingCategory(null)}
                className="text-xs rounded-xl h-8 px-4"
              >
                Đóng
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Thêm / Sửa Danh mục */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FolderPlus className="w-4 h-4 text-blue-600" />
                {editingCategory ? 'Chỉnh sửa danh mục' : 'Thêm danh mục mới'}
              </h3>
              <button onClick={handleCloseModal} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Tên danh mục *</label>
                <Input
                  type="text"
                  placeholder="Ví dụ: Lập trình Mobile Flutter"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!editingCategory) {
                      setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-'));
                    }
                  }}
                  className="bg-slate-50 text-xs rounded-xl h-9"
                  required
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Đường dẫn (Slug)</label>
                <Input
                  type="text"
                  placeholder="Ví dụ: lap-trinh-mobile-flutter"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  className="bg-slate-50 text-xs rounded-xl h-9 font-mono"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Mô tả danh mục</label>
                <textarea
                  rows={3}
                  placeholder="Nhập mô tả ngắn gọn về danh mục..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleCloseModal}
                  className="text-xs text-slate-500 rounded-xl"
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={createCategoryMutation.isPending || updateCategoryMutation.isPending}
                  className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl px-4"
                >
                  {editingCategory ? 'Lưu thay đổi' : 'Tạo danh mục'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal xác nhận xóa hoặc chuyển khóa học & xóa danh mục */}
      {deletingCategory && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              {deletingCategory.courseCount > 0
                ? 'Chuyển khóa học & Xóa danh mục'
                : 'Xác nhận xóa danh mục'}
            </h3>
            {deletingCategory.courseCount > 0 ? (
              <div className="space-y-3 text-xs text-slate-600">
                <p className="leading-relaxed">
                  Danh mục <strong>&ldquo;{deletingCategory.name}&rdquo;</strong> đang chứa{' '}
                  <strong>{deletingCategory.courseCount} khóa học</strong>. Chọn danh mục đích để chuyển toàn bộ khóa học sang trước khi xóa:
                </p>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Danh mục đích *</label>
                  <select
                    value={reassignTargetId}
                    onChange={(e) => setReassignTargetId(e.target.value)}
                    className="w-full h-9 text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  >
                    {categories
                      .filter((c: any) => c._id !== deletingCategory._id)
                      .map((c: any) => (
                        <option key={c._id} value={c._id}>
                          {c.name} ({c.courseCount || 0} khóa học)
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-600 leading-relaxed">
                Bạn có chắc chắn muốn xóa danh mục <strong>&ldquo;{deletingCategory.name}&rdquo;</strong>? Hành động này không thể hoàn tác.
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDeletingCategory(null);
                  setReassignTargetId('');
                }}
                className="text-xs rounded-xl"
              >
                Hủy
              </Button>
              {deletingCategory.courseCount > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={!reassignTargetId || reassignDeleteMutation.isPending}
                  onClick={() =>
                    reassignDeleteMutation.mutate({
                      id: deletingCategory._id,
                      targetCategoryId: reassignTargetId,
                    })
                  }
                  className="bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-xl px-4"
                >
                  {reassignDeleteMutation.isPending ? 'Đang chuyển & xóa...' : 'Chuyển & Xóa danh mục'}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  disabled={deleteCategoryMutation.isPending}
                  onClick={() => deleteCategoryMutation.mutate(deletingCategory._id)}
                  className="bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-xl px-4"
                >
                  {deleteCategoryMutation.isPending ? 'Đang xóa...' : 'Xác nhận xóa'}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
