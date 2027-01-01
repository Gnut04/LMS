import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { reviewService } from '@/services/review.service';
import { adminService } from '@/services/admin.service';
import { parseErrorMessage } from '@/services/api';
import { useHighlightTarget } from '@/hooks/useHighlightTarget';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { MessageSquare, Send, Star, Trash2 } from 'lucide-react';

interface CourseReviewsSectionProps {
  courseId: string;
  slug?: string;
  fallbackRating?: number;
  fallbackRatingCount?: number;
  isAuthenticated: boolean;
  accessToken: string | null;
  isEnrolled: boolean;
  isCourseOwner: boolean;
  isAdminUser: boolean;
}

export function CourseReviewsSection({
  courseId,
  slug,
  fallbackRating,
  fallbackRatingCount,
  isAuthenticated,
  accessToken,
  isEnrolled,
  isCourseOwner,
  isAdminUser,
}: CourseReviewsSectionProps) {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const targetReviewId = searchParams.get('reviewId');

  const { data: reviewsData, isLoading: isLoadingReviews } = useQuery({
    queryKey: ['course-reviews', courseId, targetReviewId],
    queryFn: () => reviewService.getCourseReviews(courseId, 1, targetReviewId || undefined),
    enabled: !!courseId,
  });

  const { highlightedId } = useHighlightTarget(
    targetReviewId,
    !isLoadingReviews && Boolean(reviewsData),
    { notFoundMessage: 'Đánh giá này có thể đã bị xóa hoặc không còn tồn tại.' }
  );

  const reviewsResponse = (reviewsData as any)?.data;
  const reviewsList: any[] = reviewsResponse?.reviews || [];
  const fallbackTotalReviews = Number(fallbackRatingCount || 0);
  const reviewsStats = reviewsResponse?.stats || {
    totalReviews: fallbackTotalReviews,
    averageRating: fallbackTotalReviews > 0 ? Number(fallbackRating || 0) : 0,
    breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
  };

  const { data: myReviewData } = useQuery({
    queryKey: ['my-review', courseId],
    queryFn: () => reviewService.getMyReview(courseId),
    enabled: !!courseId && isAuthenticated && !!accessToken && isEnrolled,
  });

  const myReview = (myReviewData as any)?.data;

  // Dẫn xuất giá trị mặc định từ myReview mà không cần setState đồng bộ trong useEffect
  const [draftRating, setDraftRating] = useState<number | null>(null);
  const [draftComment, setDraftComment] = useState<string | null>(null);
  const [hoverRating, setHoverRating] = useState(0);
  const [deletingReview, setDeletingReview] = useState<any | null>(null);

  const ratingInput = draftRating ?? myReview?.rating ?? 5;
  const commentInput = draftComment ?? myReview?.comment ?? '';

  const adminDeleteReviewMutation = useMutation({
    mutationFn: (reviewId: string) => adminService.deleteReview(reviewId),
    onSuccess: () => {
      setDeletingReview(null);
      toast.success('Đã xóa đánh giá vi phạm thành công');
      queryClient.invalidateQueries({ queryKey: ['course-reviews', courseId] });
      queryClient.invalidateQueries({ queryKey: ['course', slug] });
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể xóa đánh giá');
    },
  });

  const submitReviewMutation = useMutation({
    mutationFn: () =>
      reviewService.submitReview(courseId, {
        rating: ratingInput,
        comment: commentInput,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['course-reviews', courseId] });
      queryClient.invalidateQueries({ queryKey: ['my-review', courseId] });
      queryClient.invalidateQueries({ queryKey: ['course', slug] });
      toast.success('Đã lưu đánh giá khóa học thành công!');
    },
    onError: (err: any) => {
      toast.error(`Lỗi: ${parseErrorMessage(err) || 'Không thể gửi đánh giá'}`);
    },
  });

  return (
    <>
      <div className="pt-8 border-t border-slate-200">
        <h3 className="text-xl font-bold text-slate-900 mb-6 flex items-center gap-2">
          <Star className="w-5 h-5 text-amber-500 fill-amber-500" />
          Đánh giá từ học viên
        </h3>

        {/* Rating Summary Card & Breakdown */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 mb-8 grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
          {/* Left: Big Rating Number */}
          <div className="text-center md:border-r border-slate-200 md:pr-6">
            {reviewsStats.totalReviews > 0 ? (
              <>
                <span className="text-5xl font-black text-slate-900 block tracking-tight">
                  {Number(reviewsStats.averageRating || 0).toFixed(1)}
                </span>
                <div className="flex items-center justify-center gap-1 my-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={`w-5 h-5 ${
                        star <= Math.round(reviewsStats.averageRating)
                          ? 'text-amber-400 fill-amber-400'
                          : 'text-slate-300'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-xs text-slate-500 block">
                  {reviewsStats.totalReviews} lượt đánh giá khóa học
                </span>
              </>
            ) : (
              <div className="py-3 space-y-1.5">
                <span className="text-lg font-bold text-slate-500 block">Chưa có đánh giá</span>
                <div className="flex items-center justify-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star key={star} className="w-4 h-4 text-slate-300" />
                  ))}
                </div>
                <span className="text-xs text-slate-400 block">0 lượt đánh giá khóa học</span>
              </div>
            )}
          </div>

          {/* Right: Star Breakdown Bars */}
          <div className="md:col-span-2 space-y-2">
            {[5, 4, 3, 2, 1].map((stars) => {
              const count = reviewsStats.breakdown?.[stars] || 0;
              const percent =
                reviewsStats.totalReviews > 0
                  ? Math.round((count / reviewsStats.totalReviews) * 100)
                  : 0;

              return (
                <div key={stars} className="flex items-center gap-3 text-xs">
                  <span className="w-12 font-semibold text-slate-700 flex items-center gap-1">
                    {stars} <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                  </span>
                  <div className="flex-1 h-2.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-400 rounded-full transition-all duration-500"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                  <span className="w-12 text-right text-slate-500">{percent}%</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Form Đánh giá (chỉ hiện cho học viên đã ghi danh, ẩn với chính Giảng viên chủ khóa) */}
        {isEnrolled && !isCourseOwner && (
          <div className="bg-white border border-blue-100 rounded-2xl p-6 mb-8 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-blue-600" />
                {myReview ? 'Cập nhật đánh giá của bạn' : 'Viết đánh giá của bạn về khóa học'}
              </h4>
              {myReview && (
                <span className="text-[11px] bg-emerald-50 text-emerald-700 font-semibold px-2.5 py-0.5 rounded-full border border-emerald-200">
                  Đã đánh giá
                </span>
              )}
            </div>

            {/* Interactive Star Picker */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-600 font-semibold mr-1">Chất lượng:</span>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((star) => {
                  const isFilled = (hoverRating || ratingInput) >= star;
                  return (
                    <button
                      key={star}
                      type="button"
                      onMouseEnter={() => setHoverRating(star)}
                      onMouseLeave={() => setHoverRating(0)}
                      onClick={() => setDraftRating(star)}
                      className="p-1 hover:scale-110 transition-transform focus:outline-none"
                    >
                      <Star
                        className={`w-6 h-6 transition-colors ${
                          isFilled
                            ? 'text-amber-400 fill-amber-400'
                            : 'text-slate-200 hover:text-amber-200'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
              <span className="text-xs font-bold text-amber-600 ml-2">
                {hoverRating || ratingInput} sao
              </span>
            </div>

            {/* Comment Textarea */}
            <div>
              <textarea
                rows={3}
                placeholder="Chia sẻ trải nghiệm học tập của bạn, nội dung bài giảng, chất lượng hỗ trợ..."
                value={commentInput}
                onChange={(e) => setDraftComment(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end">
              <Button
                onClick={() => submitReviewMutation.mutate()}
                disabled={submitReviewMutation.isPending}
                className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-5"
              >
                <Send className="w-3.5 h-3.5 mr-1.5" />
                {submitReviewMutation.isPending
                  ? 'Đang gửi...'
                  : myReview
                  ? 'Cập nhật nhận xét'
                  : 'Gửi đánh giá'}
              </Button>
            </div>
          </div>
        )}

        {/* Danh sách các nhận xét */}
        {reviewsList.length === 0 ? (
          <div className="text-center py-8 text-slate-400 space-y-2">
            <MessageSquare className="w-8 h-8 mx-auto text-slate-300" />
            <p className="text-xs sm:text-sm">
              Chưa có nhận xét nào. Hãy là người đầu tiên đánh giá khóa học này!
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {reviewsList.map((review) => {
              const studentName = review.userId?.profile?.firstName
                ? `${review.userId.profile.firstName} ${review.userId.profile.lastName || ''}`.trim()
                : review.userId?.email?.split('@')[0] || 'Học viên ẩn danh';
              const reviewerAvatar = review.userId?.profile?.avatar || review.userId?.avatar;

              const dateFormatted = new Date(review.createdAt).toLocaleDateString('vi-VN', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              });

              return (
                <div
                  key={review._id}
                  data-highlight-id={review._id}
                  className={`bg-white border border-slate-100 rounded-2xl p-5 shadow-sm hover:border-slate-200 transition-all ${
                    highlightedId === review._id ? 'notification-highlight-target' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <Link
                        to={review.userId?._id ? `/user/${review.userId._id}` : '#'}
                        className="w-10 h-10 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-sm shrink-0 overflow-hidden border border-blue-200 hover:opacity-85 transition-opacity"
                        title="Xem hồ sơ học viên"
                      >
                        {reviewerAvatar ? (
                          <img
                            src={reviewerAvatar}
                            alt={studentName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          studentName.charAt(0).toUpperCase()
                        )}
                      </Link>
                      <div>
                        <div className="flex items-center gap-2">
                          <Link
                            to={review.userId?._id ? `/user/${review.userId._id}` : '#'}
                            className="font-bold text-sm text-slate-900 hover:text-blue-600 transition-colors"
                            title="Xem hồ sơ người dùng"
                          >
                            {studentName}
                          </Link>
                          {review.userId?.role === 'admin' ||
                          (review.userId?.role as string) === 'super_admin' ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900 text-white">
                              Quản trị viên
                            </span>
                          ) : review.userId?.role === 'instructor' ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
                              Giảng viên
                            </span>
                          ) : (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                              Học viên
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <Star
                                key={star}
                                className={`w-3.5 h-3.5 ${
                                  star <= review.rating
                                    ? 'text-amber-400 fill-amber-400'
                                    : 'text-slate-200'
                                }`}
                              />
                            ))}
                          </div>
                          <span className="text-[11px] text-slate-400">• {dateFormatted}</span>
                        </div>
                      </div>
                    </div>

                    {isAdminUser && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeletingReview(review)}
                        className="h-7 px-2 text-xs text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0"
                        title="Xóa đánh giá vi phạm"
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1" /> Xóa đánh giá
                      </Button>
                    )}
                  </div>

                  {review.comment && (
                    <p className="text-xs sm:text-sm text-slate-600 mt-3 leading-relaxed pl-13">
                      {review.comment}
                    </p>
                  )}

                  {review.instructorReply?.content && (
                    <div className="mt-3 ml-0 sm:ml-13 bg-blue-50/70 border border-blue-200/80 rounded-xl p-3.5 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-blue-900">Phản hồi từ Giảng viên</span>
                        {review.instructorReply.repliedAt && (
                          <span className="text-[11px] text-blue-600/80">
                            • {new Date(review.instructorReply.repliedAt).toLocaleDateString('vi-VN')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                        {review.instructorReply.content}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Admin xác nhận xóa đánh giá */}
      {deletingReview && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Xác nhận xóa đánh giá</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Bạn có chắc chắn muốn xóa đánh giá ({deletingReview.rating} sao) này? Điểm trung bình
              và tổng số đánh giá của khóa học sẽ được cập nhật lại ngay lập tức.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDeletingReview(null)}
                className="text-xs rounded-xl"
              >
                Hủy
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={adminDeleteReviewMutation.isPending}
                onClick={() => adminDeleteReviewMutation.mutate(deletingReview._id)}
                className="bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-xl px-4"
              >
                {adminDeleteReviewMutation.isPending ? 'Đang xóa...' : 'Xác nhận xóa'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
