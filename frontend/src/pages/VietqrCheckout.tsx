/**
 * frontend/src/pages/VietqrCheckout.tsx
 *
 * Trang Thanh toán Chuyển khoản VietQR
 * Hỗ trợ Auto-Polling (SePay Webhook), dừng polling ngay khi đơn kết thúc (completed/cancelled/failed/refunded)
 * và dọn dẹp timer an toàn khi rời trang.
 */

import { useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom';
import { useQuery, useMutation } from '@tanstack/react-query';
import {
  Copy,
  Check,
  ShieldCheck,
  QrCode,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Building2,
  Sparkles,
  Loader2,
  ArrowRight,
  XCircle,
} from 'lucide-react';

import { Header } from '@/components/Header';
import { Button } from '@/components/ui/button';
import { orderService } from '@/services/order.service';
import { parseErrorMessage } from '@/services/api';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';

function syncEnrollmentCaches(courseIds: string[]) {
  const uniqueIds = Array.from(new Set(courseIds.filter(Boolean)));
  for (const cid of uniqueIds) {
    queryClient.setQueryData(['course-enrollment', cid], {
      success: true,
      data: { isEnrolled: true },
    });
    queryClient.invalidateQueries({ queryKey: ['course-enrollment', cid] });
  }
  queryClient.invalidateQueries({ queryKey: ['player-enrollment'] });
  queryClient.invalidateQueries({ queryKey: ['player-syllabus'] });
  queryClient.invalidateQueries({ queryKey: ['my-courses'] });
  queryClient.invalidateQueries({ queryKey: ['my-orders'] });
  queryClient.invalidateQueries({ queryKey: ['cart'] });
  queryClient.invalidateQueries({ queryKey: ['user-profile'] });
}

function extractOrderCourseIds(items?: any[], fallbackCourseId?: string): string[] {
  const ids: string[] = [];
  if (Array.isArray(items)) {
    for (const it of items) {
      const cid = typeof it?.courseId === 'object' ? it.courseId?._id : it?.courseId;
      if (cid) ids.push(String(cid));
    }
  }
  if (ids.length === 0 && fallbackCourseId) {
    ids.push(fallbackCourseId);
  }
  return ids;
}

export function VietqrCheckout() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, accessToken, isAuthInitializing } = useAuthStore();
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [isSuccessPaid, setIsSuccessPaid] = useState(false);
  const redirectTimerRef = useRef<number | null>(null);

  // Dọn sạch timer chuyển trang khi component unmount
  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
    };
  }, []);

  // Chuyển hướng sang /login kèm redirect nếu chưa đăng nhập
  useEffect(() => {
    if (!isAuthInitializing && !isAuthenticated) {
      navigate(`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
    }
  }, [isAuthInitializing, isAuthenticated, location.pathname, location.search, navigate]);

  const isAuthReady = !isAuthInitializing && isAuthenticated && Boolean(accessToken);

  // 1. Lấy thông tin tài khoản và mã VietQR
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['vietqr-order-info', orderId],
    queryFn: () => orderService.getVietqrPaymentDetails(orderId!),
    enabled: Boolean(orderId) && isAuthReady,
  });

  const initialOrderStatus = data?.data?.order?.status;
  const isInitialTerminal =
    initialOrderStatus === 'completed' ||
    initialOrderStatus === 'cancelled' ||
    initialOrderStatus === 'failed' ||
    initialOrderStatus === 'refunded';

  // 2. Real-time Auto-Polling: chỉ chạy khi đơn đang pending
  const { data: pollStatusData } = useQuery({
    queryKey: ['order-status-poll', orderId],
    queryFn: async () => {
      const res = await orderService.checkOrderStatus(orderId!);
      const pollInfo = res.data;

      if ((pollInfo?.isEnrolled || pollInfo?.status === 'completed') && !isSuccessPaid) {
        setIsSuccessPaid(true);
        toast.success('Đã nhận được thanh toán! Đang mở khóa học...');
        const resolvedItems = pollInfo?.items || data?.data?.items || data?.data?.order?.items;
        const cids = extractOrderCourseIds(
          resolvedItems,
          pollInfo?.course?._id || data?.data?.course?._id
        );
        syncEnrollmentCaches(cids);

        if (redirectTimerRef.current) {
          window.clearTimeout(redirectTimerRef.current);
        }
        const isMulti = Array.isArray(resolvedItems) && resolvedItems.length > 1;
        const targetSlug = pollInfo?.course?.slug || data?.data?.course?.slug;
        redirectTimerRef.current = window.setTimeout(() => {
          navigate(isMulti ? '/my-courses' : targetSlug ? `/courses/${targetSlug}/learn` : '/my-courses');
        }, 1800);
      }
      return pollInfo;
    },
    enabled: Boolean(orderId) && isAuthReady && !isSuccessPaid && !isInitialTerminal,
    refetchInterval: (query) => {
      const latestStatus = query.state.data?.status;
      if (
        isSuccessPaid ||
        latestStatus === 'completed' ||
        latestStatus === 'cancelled' ||
        latestStatus === 'failed' ||
        latestStatus === 'refunded'
      ) {
        return false;
      }
      return 3000;
    },
    refetchIntervalInBackground: false,
  });

  const effectiveStatus = pollStatusData?.status || initialOrderStatus || 'pending';
  const isOrderCompleted =
    isSuccessPaid || effectiveStatus === 'completed' || Boolean(pollStatusData?.isEnrolled);
  const isOrderTerminated =
    effectiveStatus === 'cancelled' ||
    effectiveStatus === 'failed' ||
    effectiveStatus === 'refunded';

  useEffect(() => {
    if (initialOrderStatus === 'completed' && data?.data) {
      const cids = extractOrderCourseIds(
        data.data.items || data.data.order?.items,
        data.data.course?._id
      );
      syncEnrollmentCaches(cids);
    }
  }, [initialOrderStatus, data]);

  const copyToClipboard = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    toast.success(`Đã sao chép: ${text}`);
    setTimeout(() => setCopiedField(null), 2500);
  };

  // 3. Học viên bấm xác nhận thủ công
  const confirmMutation = useMutation({
    mutationFn: () => orderService.confirmVietqr(orderId!),
    onSuccess: (res) => {
      const responseData = res.data;
      if (responseData.isEnrolled) {
        setIsSuccessPaid(true);
        toast.success(responseData.message || 'Thanh toán thành công! Chúc bạn học tốt!');
        const resolvedItems = responseData.items || data?.data?.items || data?.data?.order?.items;
        const cids = extractOrderCourseIds(resolvedItems, data?.data?.course?._id);
        syncEnrollmentCaches(cids);

        if (redirectTimerRef.current) {
          window.clearTimeout(redirectTimerRef.current);
        }
        const isMulti = Array.isArray(resolvedItems) && resolvedItems.length > 1;
        const targetSlug = data?.data?.course?.slug;
        redirectTimerRef.current = window.setTimeout(() => {
          navigate(isMulti ? '/my-courses' : targetSlug ? `/courses/${targetSlug}/learn` : '/my-courses');
        }, 1200);
      } else {
        toast.warning(
          responseData.message ||
            'Hệ thống chưa nhận được tiền từ tài khoản ngân hàng. Nếu bạn vừa chuyển khoản, vui lòng chờ 5-10 giây để hệ thống đối soát!'
        );
      }
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Lỗi xác nhận thanh toán');
    },
  });

  if (isAuthInitializing || (isAuthenticated && !accessToken) || isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
        <Header />
        <div className="flex-1 flex items-center justify-center py-20">
          <div className="text-center space-y-3">
            <div className="w-9 h-9 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500 font-medium">Đang tải thông tin thanh toán VietQR...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  if (isError || !data?.data) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
        <Header />
        <div className="flex-1 flex items-center justify-center py-20 px-4">
          <div className="max-w-md w-full bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-4 shadow-xs">
            <AlertCircle className="w-12 h-12 text-rose-500 mx-auto" />
            <h2 className="text-base font-bold text-slate-900">Không tìm thấy thông tin đơn hàng</h2>
            <p className="text-xs text-slate-500">
              {parseErrorMessage(error) || 'Đơn hàng này không tồn tại hoặc bạn không có quyền truy cập.'}
            </p>
            <Button
              onClick={() => navigate('/explore')}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs h-10"
            >
              Khám phá khóa học khác
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const { course, bankDetails, order } = data.data;
  const orderItems = data.data.items || order?.items || [];
  const isMultiCourse = orderItems.length > 1;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
      <Header />

      <main className="flex-1 py-10 px-4 sm:px-6 lg:px-8">
        <div className="max-w-lg w-full mx-auto space-y-6">
          {/* Top Bar Navigation */}
          <div className="flex items-center justify-between">
            <button
              onClick={() => navigate(isMultiCourse ? '/cart' : `/courses/${course.slug}`)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />{' '}
              {isMultiCourse ? 'Quay lại giỏ hàng' : 'Quay lại khóa học'}
            </button>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200/60">
              <ShieldCheck className="w-3.5 h-3.5" /> Chuyển khoản an toàn Napas 247
            </span>
          </div>

          {isOrderCompleted ? (
            /* ── ĐƠN ĐÃ THANH TOÁN THÀNH CÔNG ── */
            <div className="bg-white border-2 border-emerald-500 rounded-2xl p-8 text-center space-y-4 shadow-sm animate-in fade-in zoom-in-95">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                <Sparkles className="w-8 h-8" />
              </div>
              <h2 className="text-xl font-bold text-slate-900">Thanh toán Thành Công!</h2>
              <p className="text-sm text-slate-600">
                {isMultiCourse ? (
                  <>
                    Đơn hàng đăng ký <strong>{orderItems.length} khóa học</strong> đã được kích hoạt
                    thành công.
                  </>
                ) : (
                  <>
                    Đơn hàng đăng ký khóa học <strong>{course.title}</strong> đã được kích hoạt.
                  </>
                )}
              </p>
              <div className="pt-2 space-y-2">
                <Button
                  onClick={() =>
                    navigate(isMultiCourse ? '/my-courses' : `/courses/${course.slug}/learn`)
                  }
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-11 text-xs flex items-center justify-center gap-1.5"
                >
                  <span>{isMultiCourse ? 'Đến Khóa học của tôi' : 'Vào học ngay'}</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
                <Link
                  to="/my-orders"
                  className="block text-xs font-semibold text-slate-500 hover:text-slate-800 py-1"
                >
                  Xem lịch sử đơn hàng
                </Link>
              </div>
            </div>
          ) : isOrderTerminated ? (
            /* ── ĐƠN ĐÃ HẾT HẠN 60 PHÚT / ĐÃ HỦY / ĐÃ HOÀN TIỀN (ẨN QR & DỪNG POLLING) ── */
            <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4 shadow-sm">
              <div className="w-16 h-16 bg-rose-50 text-rose-600 rounded-full flex items-center justify-center mx-auto">
                <XCircle className="w-8 h-8" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                {effectiveStatus === 'refunded'
                  ? 'Đơn hàng này đã được hoàn tiền'
                  : effectiveStatus === 'failed'
                  ? 'Giao dịch thanh toán thất bại'
                  : 'Đơn hàng đã hết hạn hoặc bị hủy'}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Mã VietQR của đơn hàng này không còn hiệu lực nhận thanh toán. Vui lòng quay lại trang khóa học để tạo đơn thanh toán mới.
              </p>
              <div className="pt-2 space-y-2">
                <Button
                  onClick={() => navigate(`/courses/${course.slug}`)}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-11 text-xs"
                >
                  Quay lại trang khóa học để tạo đơn mới
                </Button>
                <Link
                  to="/my-orders"
                  className="block text-xs font-semibold text-slate-500 hover:text-slate-800 py-1"
                >
                  Xem lịch sử đơn hàng
                </Link>
              </div>
            </div>
          ) : (
            /* ── MAIN CHECKOUT CARD (PENDING) ── */
            <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
              <div className="p-6 bg-gradient-to-br from-blue-600 to-indigo-700 text-white space-y-2 text-center">
                <span className="inline-block text-[11px] font-semibold uppercase tracking-wider bg-white/20 text-white px-2.5 py-0.5 rounded-full">
                  {isMultiCourse ? `Thanh toán Giỏ hàng (${orderItems.length} khóa học)` : 'Thanh toán Khóa học'}
                </span>
                <h1 className="text-lg sm:text-xl font-bold leading-tight line-clamp-2">
                  {isMultiCourse
                    ? orderItems
                        .map((it: any) =>
                          typeof it.courseId === 'object' ? it.courseId?.title : ''
                        )
                        .filter(Boolean)
                        .join(' + ') || `${orderItems.length} khóa học`
                    : course.title}
                </h1>
                {order?.discountAmount && order.discountAmount > 0 ? (
                  <p className="text-xs text-blue-100">
                    Tiết kiệm {Number(order.discountAmount).toLocaleString('vi-VN')} đ từ mã giảm
                    giá
                  </p>
                ) : null}
                <div className="pt-2">
                  <span className="text-2xl sm:text-3xl font-extrabold text-amber-300">
                    {bankDetails.amount.toLocaleString('vi-VN')} đ
                  </span>
                </div>
              </div>

              <div className="p-6 space-y-6">
                <div className="text-center space-y-2">
                  <p className="text-xs text-slate-500">
                    Mở ứng dụng ngân hàng bất kỳ (MB Bank, VCB, Techcombank, MoMo...) để quét mã:
                  </p>

                  <div className="relative inline-block bg-white p-3 rounded-2xl border-2 border-dashed border-blue-200 shadow-xs hover:border-blue-400 transition-colors">
                    <img
                      src={bankDetails.qrCodeUrl}
                      alt="Mã VietQR Napas 247"
                      className="w-56 h-auto mx-auto rounded-lg"
                      loading="lazy"
                    />
                    <div className="mt-2 flex items-center justify-center gap-1.5 text-[11px] font-semibold text-blue-700">
                      <QrCode className="w-3.5 h-3.5" /> Quét mã tự động điền thông tin
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 pt-1">
                    <Loader2 className="w-3 h-3 animate-spin text-blue-600" />
                    <span>Đang tự động lắng nghe giao dịch chuyển khoản...</span>
                  </div>
                </div>

                <div className="bg-slate-50 rounded-xl p-4 border border-slate-200/60 space-y-3">
                  <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5 pb-1 border-b border-slate-200/60">
                    <Building2 className="w-4 h-4 text-blue-600" /> Thông tin chuyển khoản thủ công
                  </h3>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Ngân hàng:</span>
                    <span className="font-bold text-slate-900">{bankDetails.bankName}</span>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Số tài khoản:</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 text-sm">{bankDetails.accountNo}</span>
                      <button
                        onClick={() => copyToClipboard(bankDetails.accountNo, 'accountNo')}
                        className="p-1 text-slate-400 hover:text-blue-600 transition-colors rounded hover:bg-slate-200/60"
                        title="Sao chép số tài khoản"
                      >
                        {copiedField === 'accountNo' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Chủ tài khoản:</span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{bankDetails.accountName}</span>
                      <button
                        onClick={() => copyToClipboard(bankDetails.accountName, 'accountName')}
                        className="p-1 text-slate-400 hover:text-blue-600 transition-colors rounded hover:bg-slate-200/60"
                        title="Sao chép tên chủ tài khoản"
                      >
                        {copiedField === 'accountName' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Số tiền:</span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-emerald-600 text-sm">{bankDetails.amount.toLocaleString('vi-VN')} đ</span>
                      <button
                        onClick={() => copyToClipboard(String(bankDetails.amount), 'amount')}
                        className="p-1 text-slate-400 hover:text-blue-600 transition-colors rounded hover:bg-slate-200/60"
                        title="Sao chép số tiền"
                      >
                        {copiedField === 'amount' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs bg-amber-50 p-2 rounded-lg border border-amber-200/60">
                    <span className="text-amber-800 font-medium">Nội dung CK:</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-amber-900 text-sm tracking-wide">{bankDetails.transferContent}</span>
                      <button
                        onClick={() => copyToClipboard(bankDetails.transferContent, 'content')}
                        className="p-1 text-amber-700 hover:text-amber-900 transition-colors rounded hover:bg-amber-100"
                        title="Sao chép nội dung chuyển khoản"
                      >
                        {copiedField === 'content' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2 text-[11px] text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200/60">
                  <HelpCircle className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <p>
                    Vui lòng giữ nguyên <strong className="text-slate-700">Nội dung chuyển khoản</strong> để hệ thống tự động nhận diện và kích hoạt khóa học sau vài giây.
                  </p>
                </div>

                <div className="space-y-2 pt-2">
                  <Button
                    onClick={() => confirmMutation.mutate()}
                    disabled={confirmMutation.isPending}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl h-12 text-sm shadow-xs transition-colors flex items-center justify-center gap-2"
                  >
                    {confirmMutation.isPending ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Đang kiểm tra giao dịch...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Tôi đã chuyển khoản thành công</span>
                      </>
                    )}
                  </Button>

                  <Link
                    to={`/courses/${course.slug}`}
                    className="block text-center text-xs font-semibold text-slate-500 hover:text-slate-800 py-1"
                  >
                    Hủy và quay lại khóa học
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
