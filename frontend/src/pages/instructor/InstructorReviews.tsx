/**
 * frontend/src/pages/instructor/InstructorReviews.tsx
 *
 * Trung tâm Quản lý Đánh giá (Reviews Center) cho Giảng viên:
 * - Lọc theo khóa học, số sao (1-5★), trạng thái phản hồi
 * - Gửi hoặc cập nhật phản hồi chính thức của Giảng viên
 */

import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { InstructorSubNav } from '@/components/InstructorSubNav';
import { reviewService, type ReviewItem } from '@/services/review.service';
import { parseErrorMessage } from '@/services/api';
import { useHighlightTarget } from '@/hooks/useHighlightTarget';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Star, MessageSquareReply, CheckCircle2, Clock, Send } from 'lucide-react';

export function InstructorReviews() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const targetReviewId = searchParams.get('reviewId');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [selectedRating, setSelectedRating] = useState<string>('all');
  const [repliedFilter, setRepliedFilter] = useState<'all' | 'false' | 'true'>('all');
  const [page, setPage] = useState(1);
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState<string>('');

  const { data: resData, isLoading } = useQuery({
    queryKey: ['instructor-reviews-center', selectedCourseId, selectedRating, repliedFilter, page, targetReviewId],
    queryFn: () =>
      reviewService.getInstructorReviews({
        courseId: selectedCourseId,
        rating: selectedRating !== 'all' ? Number(selectedRating) : undefined,
        replied: repliedFilter,
        page,
        limit: 15,
        focusId: page === 1 && targetReviewId ? targetReviewId : undefined,
      }),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });

  const { highlightedId } = useHighlightTarget(
    targetReviewId,
    !isLoading && Boolean(resData),
    { notFoundMessage: 'Đánh giá này có thể đã bị xóa hoặc không còn tồn tại.' }
  );

  const payload = resData?.data;
  const reviews: ReviewItem[] = payload?.reviews || [];
  const courses = payload?.courses || [];
  const summary = payload?.summary || { totalAll: 0, repliedCount: 0, unrepliedCount: 0, averageRating: 0 };
  const pagination = payload?.pagination || { total: 0, page: 1, limit: 15, totalPages: 0 };

  const replyMutation = useMutation({
    mutationFn: ({ courseId, reviewId, content }: { courseId: string; reviewId: string; content: string }) =>
      reviewService.replyToReview(courseId, reviewId, content),
    onSuccess: (res) => {
      toast.success(res.message || 'Đã gửi phản hồi đánh giá thành công');
      setEditingReplyId(null);
      setReplyContent('');
      if (repliedFilter === 'false' && reviews.length <= 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      }
      queryClient.invalidateQueries({ queryKey: ['instructor-reviews-center'] });
      queryClient.invalidateQueries({ queryKey: ['course-reviews'] });
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Không thể gửi phản hồi đánh giá');
    },
  });

  const getDisplayName = (u: any) => {
    const full = `${u?.profile?.firstName || ''} ${u?.profile?.lastName || ''}`.trim();
    return full || u?.email || 'Học viên';
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
      <Header />
      <InstructorSubNav />

      <main className="container mx-auto max-w-6xl px-4 py-8 flex-1 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <Star className="w-6 h-6 text-amber-500 fill-amber-500" />
              Trung tâm Quản lý Đánh giá (Reviews Center)
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Điểm trung bình: <strong className="text-slate-900">{summary.averageRating > 0 ? `${summary.averageRating}/5 ★` : 'Chưa có đánh giá'}</strong> • {summary.totalAll} đánh giá ({summary.unrepliedCount} chưa phản hồi)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedCourseId}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                setPage(1);
              }}
              className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="all">Tất cả khóa học</option>
              {courses.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.title}
                </option>
              ))}
            </select>

            <select
              value={selectedRating}
              onChange={(e) => {
                setSelectedRating(e.target.value);
                setPage(1);
              }}
              className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="all">Tất cả số sao</option>
              {[5, 4, 3, 2, 1].map((r) => (
                <option key={r} value={String(r)}>
                  {r} sao ★
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all', label: `Tất cả (${summary.totalAll})` },
            { id: 'false', label: `Chưa phản hồi (${summary.unrepliedCount})` },
            { id: 'true', label: `Đã phản hồi (${summary.repliedCount})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setRepliedFilter(tab.id as any);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${repliedFilter === tab.id
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500 mt-3">Đang tải danh sách đánh giá...</p>
          </div>
        ) : reviews.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-2">
            <Star className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="font-bold text-slate-800 text-sm">Chưa có đánh giá nào phù hợp</h3>
            <p className="text-xs text-slate-500">Hãy thử thay đổi bộ lọc khóa học hoặc số sao.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {reviews.map((rev) => {
              const courseObj = typeof rev.courseId === 'object' ? rev.courseId : null;
              const courseIdStr = courseObj?._id || String(rev.courseId);
              const isEditing = editingReplyId === rev._id;
              const hasReply = Boolean(rev.instructorReply?.content?.trim());

              return (
                <div
                  key={rev._id}
                  data-highlight-id={rev._id}
                  className={`bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-3.5 transition-all ${
                    highlightedId === rev._id ? 'notification-highlight-target' : ''
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-slate-900">
                          {getDisplayName(rev.userId)}
                        </span>
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`w-3.5 h-3.5 ${s <= rev.rating
                                ? 'text-amber-400 fill-amber-400'
                                : 'text-slate-200'
                                }`}
                            />
                          ))}
                        </div>
                        <span className="text-xs text-slate-400">
                          {new Date(rev.createdAt).toLocaleDateString('vi-VN')}
                        </span>
                        {hasReply ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" /> Đã phản hồi
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            <Clock className="w-3 h-3" /> Chưa phản hồi
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-blue-700 font-semibold">
                        Khóa học: {courseObj?.title || 'Khóa học'}
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingReplyId(isEditing ? null : rev._id);
                        setReplyContent(rev.instructorReply?.content || '');
                      }}
                      className="rounded-xl text-xs h-8 shrink-0"
                    >
                      <MessageSquareReply className="w-3.5 h-3.5 mr-1" />
                      {hasReply ? 'Sửa phản hồi' : 'Phản hồi'}
                    </Button>
                  </div>

                  <p className="text-sm text-slate-700 bg-slate-50 border border-slate-100 rounded-xl p-3.5 whitespace-pre-wrap">
                    {rev.comment || <span className="italic text-slate-400">Học viên không để lại nhận xét bằng chữ.</span>}
                  </p>

                  {hasReply && !isEditing && (
                    <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl p-3.5 space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-blue-900">Phản hồi từ Giảng viên</span>
                        {rev.instructorReply?.repliedAt && (
                          <span className="text-blue-600/80 text-[11px]">
                            • {new Date(rev.instructorReply.repliedAt).toLocaleString('vi-VN')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-slate-700 whitespace-pre-wrap">
                        {rev.instructorReply?.content}
                      </p>
                    </div>
                  )}

                  {isEditing && (
                    <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                      <textarea
                        rows={3}
                        placeholder="Viết phản hồi chính thức gửi tới học viên (tối đa 1000 ký tự)..."
                        value={replyContent}
                        onChange={(e) => setReplyContent(e.target.value)}
                        maxLength={1000}
                        className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm focus:ring-1 focus:ring-blue-500 focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEditingReplyId(null);
                            setReplyContent('');
                          }}
                          className="rounded-xl text-xs"
                        >
                          Hủy
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={!replyContent.trim() || replyMutation.isPending}
                          onClick={() =>
                            replyMutation.mutate({
                              courseId: courseIdStr,
                              reviewId: rev._id,
                              content: replyContent.trim(),
                            })
                          }
                          className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs"
                        >
                          <Send className="w-3.5 h-3.5 mr-1" />
                          {replyMutation.isPending ? 'Đang gửi...' : 'Gửi phản hồi'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 pt-4">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-xl text-xs"
            >
              Trang trước
            </Button>
            <span className="text-xs text-slate-600 font-medium px-2">
              Trang {pagination.page} / {pagination.totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="rounded-xl text-xs"
            >
              Trang sau
            </Button>
          </div>
        )}
      </main>
    </div>
  );
}
