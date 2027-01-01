import { Link } from 'react-router-dom';
import { formatCourseDuration } from '@/utils/duration';
import { Button } from '@/components/ui/button';
import { ChevronLeft, Clock, Eye, Globe, Save, Send } from 'lucide-react';

interface EditorHeaderBarProps {
  isNew: boolean;
  title: string;
  courseData: any;
  isPublished: boolean;
  isSaving: boolean;
  isSubmittingReview: boolean;
  isUnpublishing: boolean;
  isAnyFileUploading: boolean;
  onSubmitForReview: () => void;
  onUnpublish: () => void;
  onCancel: () => void;
  onSaveAll: () => void;
}

export function EditorHeaderBar({
  isNew,
  title,
  courseData,
  isPublished,
  isSaving,
  isSubmittingReview,
  isUnpublishing,
  isAnyFileUploading,
  onSubmitForReview,
  onUnpublish,
  onCancel,
  onSaveAll,
}: EditorHeaderBarProps) {
  return (
    <section className="bg-slate-900 text-white border-b border-slate-800 py-4 px-4 sticky top-16 z-20 shadow-md">
      <div className="container mx-auto max-w-6xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/instructor/courses"
            className="flex items-center gap-1 text-slate-400 hover:text-white text-xs font-semibold py-1.5 px-2.5 rounded-lg hover:bg-slate-800 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Studio</span>
          </Link>
          <span className="text-slate-700">|</span>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold text-white truncate max-w-[240px] sm:max-w-md">
              {title.trim() || (isNew ? 'Tạo khóa học mới' : 'Chỉnh sửa khóa học')}
            </h1>
            {!isNew && (
              <div className="flex items-center gap-2 mt-0.5">
                <span
                  className={`text-[10px] font-bold px-2 py-0.2 rounded-full uppercase tracking-wider ${
                    courseData?.status === 'published'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      : courseData?.status === 'pending_review'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                      : courseData?.status === 'rejected'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                      : courseData?.status === 'archived'
                      ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                      : 'bg-slate-800 text-slate-300 border border-slate-700'
                  }`}
                >
                  {courseData?.status === 'published'
                    ? 'Đã xuất bản'
                    : courseData?.status === 'pending_review'
                    ? 'Chờ phê duyệt'
                    : courseData?.status === 'rejected'
                    ? 'Bị từ chối'
                    : courseData?.status === 'archived'
                    ? 'Đã lưu trữ'
                    : 'Bản nháp'}
                </span>
                {Number(courseData?.totalDuration || 0) > 0 && (
                  <span className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {formatCourseDuration(courseData?.totalDuration)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isNew && courseData?.slug && (
            <Link
              to={isPublished ? `/courses/${courseData.slug}` : `/courses/${courseData.slug}/learn`}
              target="_blank"
            >
              <Button
                variant="outline"
                size="sm"
                className="border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 rounded-xl text-xs h-8"
              >
                <Eye className="w-4 h-4 mr-1" /> {isPublished ? 'Xem' : 'Xem thử'}
              </Button>
            </Link>
          )}

          {!isNew && (courseData?.status === 'draft' || courseData?.status === 'rejected') && (
            <Button
              type="button"
              size="sm"
              onClick={onSubmitForReview}
              disabled={isSubmittingReview}
              className="bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-semibold text-xs h-8 shadow-sm"
            >
              <Send className="w-3.5 h-3.5 mr-1" />
              {courseData?.status === 'rejected' ? 'Gửi duyệt lại' : 'Gửi duyệt'}
            </Button>
          )}

          {!isNew && courseData?.status === 'pending_review' && (
            <div className="bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs px-2.5 py-1 rounded-xl flex items-center gap-1 font-semibold">
              <Clock className="w-3.5 h-3.5" /> Đang chờ duyệt
            </div>
          )}

          {!isNew && isPublished && (
            <Button
              variant="outline"
              size="sm"
              onClick={onUnpublish}
              disabled={isUnpublishing}
              className="rounded-xl font-semibold text-xs border-amber-500/40 text-amber-300 bg-amber-950/40 hover:bg-amber-900/60 h-8"
            >
              <Globe className="w-3.5 h-3.5 mr-1" /> Hạ nháp
            </Button>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onCancel}
            className="text-slate-300 hover:text-white hover:bg-slate-800 rounded-xl font-semibold text-xs h-8"
          >
            Hủy
          </Button>

          <Button
            size="sm"
            onClick={onSaveAll}
            disabled={isSaving || isAnyFileUploading || !title.trim()}
            className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold shadow-md text-xs h-8 px-3.5"
          >
            <Save className="w-3.5 h-3.5 mr-1" />
            {isSaving
              ? 'Đang lưu...'
              : isAnyFileUploading
              ? 'Đang tải tệp...'
              : isNew
              ? 'Tạo khóa học'
              : 'Lưu thay đổi'}
          </Button>
        </div>
      </div>
    </section>
  );
}
