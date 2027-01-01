import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cartService } from '@/services/cart.service';
import { couponService, type ValidateCouponResponse } from '@/services/coupon.service';
import { parseErrorMessage } from '@/services/api';
import { useAuthStore } from '@/store/auth.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/store/toast.store';
import {
  CheckCircle2,
  Edit,
  FileText,
  HelpCircle,
  Lock,
  PlayCircle,
  ShieldCheck,
  ShoppingCart,
  Tag,
  Trophy,
  X,
} from 'lucide-react';

interface CoursePurchaseCardProps {
  course: any;
  syllabus: any[];
  isLoadingEnrollment: boolean;
  isCourseOwner: boolean;
  isEnrolled: boolean;
  isAdminUser: boolean;
  isFreeCourse: boolean;
  isCompleted100: boolean;
  progress: any;
  videoLessonsCount: number;
  articleLessonsCount: number;
  quizLessonsCount: number;
  checkoutError: string;
  isFreeCheckoutPending: boolean;
  isVietqrPending: boolean;
  onEnroll: (couponCode?: string) => void;
}

export function CoursePurchaseCard({
  course,
  syllabus,
  isLoadingEnrollment,
  isCourseOwner,
  isEnrolled,
  isAdminUser,
  isFreeCourse,
  isCompleted100,
  progress,
  videoLessonsCount,
  articleLessonsCount,
  quizLessonsCount,
  checkoutError,
  isFreeCheckoutPending,
  isVietqrPending,
  onEnroll,
}: CoursePurchaseCardProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { isAuthenticated, accessToken } = useAuthStore();

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<ValidateCouponResponse | null>(null);

  const canBuyPaidCourse =
    !isLoadingEnrollment &&
    !isCourseOwner &&
    !isEnrolled &&
    !isAdminUser &&
    course?.status === 'published' &&
    !isFreeCourse;

  const { data: cartData } = useQuery({
    queryKey: ['cart'],
    queryFn: () => cartService.getCart(),
    enabled: isAuthenticated && !!accessToken && canBuyPaidCourse,
    staleTime: 30000,
  });

  const isInCart = Boolean(
    cartData?.items?.some((item) => item.courseId === course._id)
  );

  const addToCartMutation = useMutation({
    mutationFn: () => cartService.addItem(course._id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cart'] });
      toast.success('Đã thêm khóa học vào giỏ hàng!');
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Không thể thêm vào giỏ hàng.');
    },
  });

  const validateCouponMutation = useMutation({
    mutationFn: () => couponService.validateCoupon(couponInput.trim().toUpperCase(), [course._id]),
    onSuccess: (res) => {
      setAppliedCoupon(res);
      setCouponInput('');
      toast.success(`Đã áp dụng mã ${res.code} (-${res.totalDiscount.toLocaleString('vi-VN')} đ)`);
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Mã giảm giá không hợp lệ.');
    },
  });

  const effectiveFinalPrice = appliedCoupon ? appliedCoupon.totalFinal : Number(course.price || 0);

  return (
    <div className="lg:col-span-1">
      <div className="bg-white border rounded-2xl shadow-xl p-6 sticky top-6 z-10 lg:-mt-32">
        <div className="aspect-video bg-gray-200 rounded-lg mb-6 overflow-hidden relative group">
          <img
            src={
              course.thumbnail ||
              course.thumbnailUrl ||
              'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=800&q=80'
            }
            alt={course.title}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer">
            <PlayCircle className="w-16 h-16 text-white opacity-80" />
          </div>
        </div>

        <div className="mb-6">
          {course.isFree ? (
            <div className="text-3xl font-bold text-green-600">Miễn phí</div>
          ) : appliedCoupon ? (
            <div className="space-y-1">
              <div className="flex items-baseline gap-2.5">
                <span className="text-3xl font-bold text-blue-700">
                  {effectiveFinalPrice === 0
                    ? '0 ₫'
                    : new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
                        effectiveFinalPrice
                      )}
                </span>
                <span className="text-sm text-slate-400 line-through">
                  {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
                    course.price
                  )}
                </span>
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                <Tag className="w-3 h-3" />
                <span>
                  Mã {appliedCoupon.code}: tiết kiệm{' '}
                  {appliedCoupon.totalDiscount.toLocaleString('vi-VN')} đ
                </span>
                <button
                  type="button"
                  onClick={() => setAppliedCoupon(null)}
                  className="ml-1 text-emerald-700 hover:text-red-600"
                  title="Gỡ mã giảm giá"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          ) : (
            <div className="text-3xl font-bold text-gray-900">
              {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
                course.price
              )}
            </div>
          )}
        </div>

        <div className="space-y-4">
          {/* Banner quyền Quản trị viên */}
          {isAdminUser && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-800 flex items-center gap-2 font-semibold shadow-2xs">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
              <span>Quyền Quản trị viên: Toàn quyền truy cập mọi bài học</span>
            </div>
          )}

          {/* Banner chúc mừng hoàn thành 100% */}
          {isCompleted100 && (
            <div className="bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-300 rounded-xl p-4 flex items-center gap-3 text-emerald-900 shadow-sm">
              <div className="w-10 h-10 rounded-full bg-emerald-100 border border-emerald-300 flex items-center justify-center shrink-0 text-emerald-600">
                <Trophy className="w-5 h-5 text-amber-500" />
              </div>
              <div>
                <h5 className="font-bold text-sm text-emerald-900 flex items-center gap-1.5">
                  Bạn đã hoàn thành khóa học này!
                </h5>
                <p className="text-xs text-emerald-700 mt-0.5">
                  Tiến độ 100% ({progress.completedCount}/{progress.totalLessons} bài học)
                </p>
              </div>
            </div>
          )}

          {isLoadingEnrollment ? (
            <Button
              className="w-full text-lg py-6 shadow-md bg-slate-100 text-slate-400"
              size="lg"
              disabled
            >
              Đang kiểm tra...
            </Button>
          ) : isCourseOwner ? (
            <div className="space-y-2.5">
              <Button
                className="w-full text-base py-6 shadow-md bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl"
                size="lg"
                onClick={() => {
                  const hasLessons =
                    syllabus && syllabus.some((s: any) => s.lessons && s.lessons.length > 0);
                  if (!hasLessons) {
                    toast.warning(
                      'Khóa học chưa có bài giảng nào. Vui lòng thêm chương trình học trong Studio!'
                    );
                    return;
                  }
                  navigate(`/courses/${course.slug}/learn`);
                }}
              >
                Xem phòng học (Giảng viên)
              </Button>
              {course.status !== 'archived' && (
                <Button
                  variant="outline"
                  className="w-full text-xs py-4 border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold rounded-xl"
                  onClick={() => navigate(`/instructor/courses/${course._id}/edit`)}
                >
                  <Edit className="w-4 h-4 mr-1.5" />
                  Chỉnh sửa trong Studio
                </Button>
              )}
            </div>
          ) : isEnrolled || isAdminUser ? (
            <Button
              className={`w-full text-lg py-6 shadow-md text-white ${
                isCompleted100
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
              size="lg"
              onClick={() => {
                const hasLessons =
                  syllabus && syllabus.some((s: any) => s.lessons && s.lessons.length > 0);
                if (!hasLessons) {
                  toast.warning(
                    'Khóa học này hiện đang trong quá trình cập nhật bài giảng. Giảng viên chưa phát hành bài học nào!'
                  );
                  return;
                }
                navigate(`/courses/${course.slug}/learn`);
              }}
            >
              {isCompleted100
                ? 'Ôn tập lại khóa học'
                : isAdminUser && !isEnrolled
                ? 'Vào học ngay (Quyền Admin)'
                : 'Tiếp tục học'}
            </Button>
          ) : course.status !== 'published' ? (
            <div className="space-y-2">
              <Button
                disabled
                className="w-full text-sm py-6 bg-slate-200 text-slate-500 font-semibold rounded-xl cursor-not-allowed"
                size="lg"
              >
                Khóa học hiện ngừng nhận đăng ký mới
              </Button>
              <p className="text-[11px] text-slate-500 text-center">
                Khóa học chưa xuất bản công khai hoặc đã chuyển sang trạng thái lưu trữ.
              </p>
            </div>
          ) : isFreeCourse ? (
            <Button
              className="w-full text-lg py-6 shadow-md bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl"
              size="lg"
              onClick={() => onEnroll()}
              disabled={isFreeCheckoutPending}
            >
              {isFreeCheckoutPending ? 'Đang ghi danh...' : 'Bắt đầu học miễn phí'}
            </Button>
          ) : (
            <div className="space-y-3">
              {/* Ô nhập mã giảm giá */}
              {!appliedCoupon && (
                <div className="flex gap-2">
                  <Input
                    type="text"
                    placeholder="Nhập mã giảm giá..."
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    className="font-mono uppercase rounded-xl h-9 text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!couponInput.trim() || validateCouponMutation.isPending}
                    onClick={() => {
                      if (!isAuthenticated) {
                        navigate(
                          `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`
                        );
                        return;
                      }
                      validateCouponMutation.mutate();
                    }}
                    className="rounded-xl text-xs font-semibold px-3 shrink-0"
                  >
                    {validateCouponMutation.isPending ? '...' : 'Áp dụng'}
                  </Button>
                </div>
              )}

              <Button
                className="w-full text-base py-6 shadow-md bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center justify-center gap-2 transition-all"
                size="lg"
                onClick={() => onEnroll(appliedCoupon?.code)}
                disabled={isVietqrPending}
              >
                {isVietqrPending
                  ? 'Đang xử lý...'
                  : effectiveFinalPrice === 0
                  ? 'Đăng ký miễn phí (0đ)'
                  : 'Thanh toán Chuyển khoản VietQR'}
              </Button>

              {isInCart ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate('/cart')}
                  className="w-full py-5 border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100 font-semibold rounded-xl text-sm"
                >
                  <ShoppingCart className="w-4 h-4 mr-1.5" /> Xem giỏ hàng
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={addToCartMutation.isPending}
                  onClick={() => {
                    if (!isAuthenticated) {
                      navigate(
                        `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`
                      );
                      return;
                    }
                    addToCartMutation.mutate();
                  }}
                  className="w-full py-5 border-slate-200 text-slate-800 hover:bg-slate-50 font-semibold rounded-xl text-sm"
                >
                  <ShoppingCart className="w-4 h-4 mr-1.5" />
                  {addToCartMutation.isPending ? 'Đang thêm...' : 'Thêm vào giỏ hàng'}
                </Button>
              )}
            </div>
          )}
          {checkoutError && <p className="text-sm text-red-500 text-center">{checkoutError}</p>}
        </div>

        <div className="mt-8 space-y-4">
          <h4 className="font-semibold text-gray-900">Khóa học này bao gồm:</h4>
          <ul className="space-y-3 text-sm text-gray-600">
            {videoLessonsCount > 0 && (
              <li className="flex items-center gap-3">
                <PlayCircle className="w-4 h-4 text-blue-600 shrink-0" /> {videoLessonsCount} video
                bài giảng
              </li>
            )}
            {articleLessonsCount > 0 && (
              <li className="flex items-center gap-3">
                <FileText className="w-4 h-4 text-emerald-600 shrink-0" /> {articleLessonsCount} bài
                đọc / tài liệu
              </li>
            )}
            {quizLessonsCount > 0 && (
              <li className="flex items-center gap-3">
                <HelpCircle className="w-4 h-4 text-amber-500 shrink-0" /> {quizLessonsCount} bài
                kiểm tra trắc nghiệm
              </li>
            )}
            <li className="flex items-center gap-3">
              <Lock className="w-4 h-4 text-slate-500 shrink-0" /> Truy cập trọn đời
            </li>
            {quizLessonsCount > 0 ? (
              <li className="flex items-center gap-3 font-medium text-emerald-700">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />{' '}
                {quizLessonsCount > 1
                  ? `Hệ thống ${quizLessonsCount} bài kiểm tra trắc nghiệm theo từng chương`
                  : 'Bài kiểm tra trắc nghiệm đánh giá năng lực'}
              </li>
            ) : (
              <li className="flex items-center gap-3 text-slate-400">
                <CheckCircle2 className="w-4 h-4 text-slate-300 shrink-0" /> Không có bài kiểm tra
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
