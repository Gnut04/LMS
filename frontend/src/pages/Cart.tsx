/**
 * frontend/src/pages/Cart.tsx
 *
 * Trang Giỏ hàng đa khóa học & Thanh toán gộp (hỗ trợ áp nhiều mã giảm giá Giảng viên).
 */

import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { cartService } from '@/services/cart.service';
import { couponService, type ValidateCouponResponse } from '@/services/coupon.service';
import { orderService } from '@/services/order.service';
import { parseErrorMessage } from '@/services/api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  ArrowRight,
  CreditCard,
  ShoppingCart,
  Tag,
  Trash2,
  X,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';

interface AppliedCouponEntry {
  code: string;
  items: Record<string, { originalPrice: number; discountAmount: number; finalAmount: number }>;
  totalDiscount: number;
}

export function Cart() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { isAuthenticated, accessToken, isAuthInitializing } = useAuthStore();

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupons, setAppliedCoupons] = useState<AppliedCouponEntry[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<'vietqr' | 'vnpay' | 'momo'>('vietqr');

  useEffect(() => {
    if (!isAuthInitializing && !isAuthenticated) {
      navigate(`/login?redirect=${encodeURIComponent(location.pathname)}`);
    }
  }, [isAuthInitializing, isAuthenticated, location.pathname, navigate]);

  const { data: cartData, isLoading } = useQuery({
    queryKey: ['cart'],
    queryFn: () => cartService.getCart(),
    enabled: isAuthenticated && !!accessToken,
  });

  const cartItems = useMemo(() => cartData?.items || [], [cartData?.items]);
  const cartCourseIds = useMemo(() => cartItems.map((i) => i.courseId), [cartItems]);

  // Map mỗi courseId -> thông tin coupon đang áp dụng (chỉ giữ lại các khóa còn trong giỏ)
  const courseDiscountMap = useMemo(() => {
    const map: Record<string, { code: string; discountAmount: number; finalAmount: number }> = {};
    const validIds = new Set(cartCourseIds);
    for (const entry of appliedCoupons) {
      for (const [cid, alloc] of Object.entries(entry.items)) {
        if (validIds.has(cid)) {
          map[cid] = {
            code: entry.code,
            discountAmount: alloc.discountAmount,
            finalAmount: alloc.finalAmount,
          };
        }
      }
    }
    return map;
  }, [appliedCoupons, cartCourseIds]);

  const subtotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + Math.round(Number(item.course.price || 0)), 0),
    [cartItems]
  );

  const totalDiscount = useMemo(
    () =>
      cartItems.reduce(
        (sum, item) => sum + (courseDiscountMap[item.courseId]?.discountAmount || 0),
        0
      ),
    [cartItems, courseDiscountMap]
  );

  const finalAmount = Math.max(0, subtotal - totalDiscount);

  const removeMutation = useMutation({
    mutationFn: (courseId: string) => cartService.removeItem(courseId),
    onSuccess: (_res, removedCourseId) => {
      // Gỡ coupon nếu không còn khóa học nào khớp trong giỏ
      setAppliedCoupons((prev) =>
        prev
          .map((entry) => {
            const nextItems = { ...entry.items };
            delete nextItems[removedCourseId];
            return { ...entry, items: nextItems };
          })
          .filter((entry) => Object.keys(entry.items).length > 0)
      );
      queryClient.invalidateQueries({ queryKey: ['cart'] });
      toast.success('Đã xóa khóa học khỏi giỏ hàng.');
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Không thể xóa khóa học.');
    },
  });

  const clearMutation = useMutation({
    mutationFn: () => cartService.clearCart(),
    onSuccess: () => {
      setAppliedCoupons([]);
      queryClient.invalidateQueries({ queryKey: ['cart'] });
      toast.success('Đã làm trống giỏ hàng.');
    },
  });

  const validateCouponMutation = useMutation({
    mutationFn: (rawCode: string) => {
      const normalized = rawCode.trim().toUpperCase();
      // Chỉ gửi những khóa chưa có mã giảm giá nào gắn vào
      const unassignedIds = cartCourseIds.filter((cid) => !courseDiscountMap[cid]);
      if (unassignedIds.length === 0) {
        return Promise.reject(new Error('Tất cả khóa học trong giỏ đã được áp mã giảm giá.'));
      }
      return couponService.validateCoupon(normalized, unassignedIds);
    },
    onSuccess: (res: ValidateCouponResponse) => {
      const itemsRecord: AppliedCouponEntry['items'] = {};
      for (const it of res.items) {
        itemsRecord[it.courseId] = {
          originalPrice: it.originalPrice,
          discountAmount: it.discountAmount,
          finalAmount: it.finalAmount,
        };
      }
      setAppliedCoupons((prev) => [
        ...prev.filter((c) => c.code !== res.code),
        {
          code: res.code,
          items: itemsRecord,
          totalDiscount: res.totalDiscount,
        },
      ]);
      setCouponInput('');
      toast.success(
        `Đã áp dụng mã ${res.code} (giảm ${res.totalDiscount.toLocaleString('vi-VN')} đ)`
      );
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Mã giảm giá không hợp lệ.');
    },
  });

  const checkoutMutation = useMutation({
    mutationFn: () => {
      const payloadItems = cartItems.map((item) => ({
        courseId: item.courseId,
        couponCode: courseDiscountMap[item.courseId]?.code,
      }));
      const effectiveMethod = finalAmount === 0 ? 'free' : paymentMethod;
      return orderService.createCartPayment(payloadItems, effectiveMethod);
    },
    onSuccess: (res) => {
      const data = res.data;
      if (data?.isEnrolled) {
        toast.success('Đăng ký khóa học thành công!');
        queryClient.invalidateQueries({ queryKey: ['cart'] });
        queryClient.invalidateQueries({ queryKey: ['my-courses'] });
        queryClient.invalidateQueries({ queryKey: ['my-orders'] });
        navigate('/my-courses');
        return;
      }

      if (data?.payUrl) {
        if (data.payUrl.startsWith('http://') || data.payUrl.startsWith('https://')) {
          window.location.href = data.payUrl;
        } else {
          navigate(data.payUrl);
        }
      } else {
        toast.error(data?.message || 'Không thể khởi tạo giao dịch thanh toán.');
      }
    },
    onError: (err) => {
      toast.error(parseErrorMessage(err) || 'Lỗi khởi tạo thanh toán giỏ hàng.');
    },
  });

  if (isAuthInitializing || !isAuthenticated) {
    return null;
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
      <Header />

      <main className="container mx-auto max-w-6xl px-4 py-8 flex-1 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <ShoppingCart className="w-6 h-6 text-blue-600" />
              Giỏ hàng của tôi ({cartItems.length} khóa học)
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Thanh toán gộp nhiều khóa học trong 1 giao dịch duy nhất và áp mã giảm giá từ giảng
              viên.
            </p>
          </div>

          {cartItems.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              disabled={clearMutation.isPending}
              onClick={() => clearMutation.mutate()}
              className="text-xs text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-xl"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1.5" /> Xóa tất cả
            </Button>
          )}
        </div>

        {isLoading ? (
          <div className="py-20 text-center text-xs text-slate-400">Đang tải giỏ hàng...</div>
        ) : cartItems.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center shadow-xs space-y-4">
            <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-3xl flex items-center justify-center mx-auto">
              <ShoppingCart className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Giỏ hàng của bạn đang trống</h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                Khám phá hàng loạt khóa học chất lượng và thêm vào giỏ để thanh toán thuận tiện.
              </p>
            </div>
            <Link to="/explore">
              <Button className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold px-6">
                <BookOpen className="w-4 h-4 mr-1.5" /> Khám phá khóa học
              </Button>
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
            {/* Left: Danh sách khóa học trong giỏ */}
            <div className="lg:col-span-2 space-y-4">
              {cartItems.map((item) => {
                const c = item.course;
                const instName = c.instructorId?.profile
                  ? `${c.instructorId.profile.firstName || ''} ${c.instructorId.profile.lastName || ''}`.trim()
                  : 'Giảng viên LMS';
                const discountInfo = courseDiscountMap[item.courseId];

                return (
                  <div
                    key={item.courseId}
                    className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4 shadow-2xs"
                  >
                    <Link
                      to={`/courses/${c.slug}`}
                      className="w-full sm:w-36 aspect-video rounded-xl overflow-hidden bg-slate-100 shrink-0 border border-slate-200"
                    >
                      <img
                        src={
                          c.thumbnail ||
                          'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=400&q=70'
                        }
                        alt={c.title}
                        className="w-full h-full object-cover"
                      />
                    </Link>

                    <div className="flex-1 min-w-0 space-y-1">
                      <Link
                        to={`/courses/${c.slug}`}
                        className="font-bold text-sm sm:text-base text-slate-900 hover:text-blue-600 transition-colors line-clamp-2"
                      >
                        {c.title}
                      </Link>
                      <p className="text-xs text-slate-500">Giảng viên: {instName}</p>
                      {discountInfo && (
                        <div className="inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold px-2.5 py-0.5 rounded-full mt-1">
                          <Tag className="w-3 h-3" />
                          <span>
                            Mã {discountInfo.code} (-
                            {discountInfo.discountAmount.toLocaleString('vi-VN')} đ)
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                      <div className="text-left sm:text-right">
                        {discountInfo ? (
                          <>
                            <span className="text-xs text-slate-400 line-through block">
                              {Number(c.price).toLocaleString('vi-VN')} đ
                            </span>
                            <span className="text-base font-extrabold text-blue-700">
                              {discountInfo.finalAmount === 0
                                ? 'Miễn phí (0đ)'
                                : `${discountInfo.finalAmount.toLocaleString('vi-VN')} đ`}
                            </span>
                          </>
                        ) : (
                          <span className="text-base font-extrabold text-slate-900">
                            {Number(c.price).toLocaleString('vi-VN')} đ
                          </span>
                        )}
                      </div>

                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={removeMutation.isPending}
                        onClick={() => removeMutation.mutate(item.courseId)}
                        className="text-xs text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg h-7 px-2"
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1" /> Xóa
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right: Tổng kết thanh toán & Mã giảm giá */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5 sticky top-24">
              <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-3">
                Tóm tắt đơn hàng
              </h2>

              {/* Áp mã giảm giá */}
              <div className="space-y-2.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  Mã giảm giá từ Giảng viên
                </label>
                <div className="flex gap-2">
                  <Input
                    type="text"
                    placeholder="Nhập mã (VD: GIAM20)"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    className="font-mono uppercase rounded-xl h-9 text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={!couponInput.trim() || validateCouponMutation.isPending}
                    onClick={() => validateCouponMutation.mutate(couponInput)}
                    className="bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold px-3.5 shrink-0"
                  >
                    {validateCouponMutation.isPending ? '...' : 'Áp dụng'}
                  </Button>
                </div>

                {appliedCoupons.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {appliedCoupons.map((entry) => (
                      <span
                        key={entry.code}
                        className="inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold px-2.5 py-1 rounded-lg"
                      >
                        <Tag className="w-3 h-3" />
                        {entry.code}
                        <button
                          type="button"
                          onClick={() =>
                            setAppliedCoupons((prev) => prev.filter((c) => c.code !== entry.code))
                          }
                          className="text-emerald-600 hover:text-red-600"
                          title="Gỡ mã"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Giá tiền */}
              <div className="space-y-2 text-xs sm:text-sm pt-2 border-t border-slate-100">
                <div className="flex justify-between text-slate-600">
                  <span>Tạm tính ({cartItems.length} khóa học)</span>
                  <span className="font-semibold">{subtotal.toLocaleString('vi-VN')} đ</span>
                </div>
                {totalDiscount > 0 && (
                  <div className="flex justify-between text-emerald-600 font-semibold">
                    <span>Giảm giá</span>
                    <span>-{totalDiscount.toLocaleString('vi-VN')} đ</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-extrabold text-slate-900 pt-2 border-t border-slate-100">
                  <span>Thành tiền</span>
                  <span className="text-blue-700">
                    {finalAmount === 0 ? '0 đ (Miễn phí)' : `${finalAmount.toLocaleString('vi-VN')} đ`}
                  </span>
                </div>
              </div>

              {/* Phương thức thanh toán (ẩn khi thành tiền = 0đ) */}
              {finalAmount > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-blue-600" />
                    Phương thức thanh toán
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'vietqr', label: 'VietQR' },
                      { id: 'vnpay', label: 'VNPay' },
                      { id: 'momo', label: 'MoMo' },
                    ].map((pm) => (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => setPaymentMethod(pm.id as any)}
                        className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all ${
                          paymentMethod === pm.id
                            ? 'bg-blue-50 border-blue-500 text-blue-700 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {pm.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <Button
                onClick={() => checkoutMutation.mutate()}
                disabled={checkoutMutation.isPending}
                className="w-full h-11 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-sm shadow-md"
              >
                {checkoutMutation.isPending ? (
                  'Đang xử lý...'
                ) : finalAmount === 0 ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 mr-1.5" /> Đăng ký miễn phí ({cartItems.length}{' '}
                    khóa học)
                  </>
                ) : (
                  <>
                    Thanh toán tất cả ({cartItems.length} khóa học)
                    <ArrowRight className="w-4 h-4 ml-1.5" />
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
