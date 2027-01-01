/**
 * frontend/src/pages/MomoPaymentReturn.tsx
 *
 * Trang Tiếp nhận & Hiển thị kết quả thanh toán từ Cổng MoMo (Return URL Callback)
 */

import { useEffect, useState } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  XCircle,
  ArrowRight,
  RotateCcw,
  Clock,
  RefreshCw,
} from 'lucide-react';

import { Header } from '@/components/Header';
import { Button } from '@/components/ui/button';
import { orderService } from '@/services/order.service';
import { parseErrorMessage } from '@/services/api';
import { queryClient } from '@/lib/queryClient';

const MAX_MOMO_SYNC_POLLS = 6;

export function MomoPaymentReturn() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [pollCount, setPollCount] = useState(0);

  const queryParamsObj = Object.fromEntries(searchParams.entries());
  const resultCode = searchParams.get('resultCode');
  const orderId = searchParams.get('orderId');
  const amount = searchParams.get('amount');
  const transId = searchParams.get('transId');
  const message = searchParams.get('message');

  const isSuccessCode = resultCode === '0';

  const { data, isLoading, isError, error, isFetching, refetch } = useQuery({
    queryKey: ['momo-verify-return', orderId, resultCode],
    queryFn: () => orderService.verifyMomoReturn(queryParamsObj),
    enabled: Boolean(orderId),
    staleTime: Infinity,
    retry: false,
  });

  const isVerifiedSuccess = Boolean(data?.data?.success) && !isError;
  const orderStatus = data?.data?.order?.status;
  const isPendingIpnSync =
    isSuccessCode && !isError && !isVerifiedSuccess && orderStatus === 'pending';

  // Nếu user redirect về trước khi IPN từ MoMo kịp tới (order còn pending), tự kiểm tra tối đa 6 nhịp (~2.5s/nhịp)
  useEffect(() => {
    if (!isPendingIpnSync || pollCount >= MAX_MOMO_SYNC_POLLS) return;

    const timer = window.setTimeout(() => {
      setPollCount((prev) => prev + 1);
      refetch();
    }, 2500);

    return () => window.clearTimeout(timer);
  }, [isPendingIpnSync, pollCount, refetch]);

  // Khi thanh toán đã được Backend xác nhận thành công, đồng bộ toàn bộ cache ghi danh & giỏ hàng
  useEffect(() => {
    if (!isVerifiedSuccess || !data?.data) return;
    const rawItems = data.data.items || data.data.order?.items || [];
    const cids: string[] = [];
    for (const it of rawItems) {
      const cid =
        typeof it?.courseId === 'object' ? it.courseId?._id : it?.course?._id || it?.courseId;
      if (cid) cids.push(String(cid));
    }
    if (cids.length === 0 && data.data.course?._id) {
      cids.push(data.data.course._id);
    }
    for (const cid of Array.from(new Set(cids))) {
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
  }, [isVerifiedSuccess, data]);

  const course = data?.data?.course;
  const orderItems = data?.data?.items || data?.data?.order?.items || [];
  const isMultiCourse = orderItems.length > 1;
  const courseSlug = course?.slug;
  const failureMessage =
    data?.data?.message ||
    parseErrorMessage(error) ||
    message ||
    'Giao dịch qua Ví MoMo không thành công hoặc bạn đã hủy giao dịch.';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
      <Header />

      <main className="flex-1 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-md w-full mx-auto">
          {isLoading || (isPendingIpnSync && pollCount < MAX_MOMO_SYNC_POLLS) ? (
            <div className="bg-white border border-slate-200/90 py-12 px-6 rounded-2xl shadow-xs text-center space-y-4">
              <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <h2 className="text-base font-bold text-slate-900">
                {isPendingIpnSync
                  ? 'Đang chờ hệ thống xác nhận giao dịch từ Ví MoMo...'
                  : 'Đang xác thực giao dịch MoMo...'}
              </h2>
              <p className="text-xs text-slate-500">
                Vui lòng chờ trong giây lát trong khi hệ thống đối soát kết quả thanh toán với máy chủ MoMo.
              </p>
            </div>
          ) : isVerifiedSuccess ? (
            /* ── GIAO DỊCH ĐÃ ĐƯỢC BACKEND XÁC NHẬN THÀNH CÔNG ── */
            <div className="bg-white border border-slate-200/90 p-6 sm:p-8 rounded-2xl shadow-xs space-y-6">
              <div className="text-center space-y-2">
                <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto ring-8 ring-emerald-50/50">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                  Thanh toán thành công!
                </h1>
                <p className="text-xs text-slate-500">
                  Giao dịch qua Ví MoMo đã được xác nhận. Khóa học đã sẵn sàng để bạn bắt đầu!
                </p>
              </div>

              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200/60 space-y-2.5 text-xs">
                {isMultiCourse ? (
                  <div className="pb-2.5 border-b border-slate-200/60 space-y-1.5">
                    <span className="text-slate-500 block">
                      Khóa học ({orderItems.length}):
                    </span>
                    <ul className="space-y-1">
                      {orderItems.map((it: any, idx: number) => (
                        <li key={idx} className="font-bold text-slate-900 flex justify-between gap-2">
                          <span className="truncate">
                            • {it.course?.title || (typeof it.courseId === 'object' ? it.courseId?.title : 'Khóa học')}
                          </span>
                          {it.couponCode && (
                            <span className="text-[10px] font-mono text-emerald-700 shrink-0">
                              ({it.couponCode})
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  course && (
                    <div className="flex justify-between items-start pb-2.5 border-b border-slate-200/60">
                      <span className="text-slate-500">Khóa học:</span>
                      <span className="font-bold text-slate-900 text-right max-w-[220px] line-clamp-2">
                        {course.title}
                      </span>
                    </div>
                  )
                )}

                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Số tiền:</span>
                  <span className="font-bold text-emerald-600 text-sm">
                    {amount && Number.isFinite(Number(amount))
                      ? Number(amount).toLocaleString('vi-VN') + ' đ'
                      : 'Đã thanh toán'}
                  </span>
                </div>

                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Phương thức:</span>
                  <span className="font-semibold text-[#a50064]">Ví điện tử MoMo</span>
                </div>

                {transId && (
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Mã giao dịch MoMo:</span>
                    <span className="font-mono text-slate-700 text-[11px]">{transId}</span>
                  </div>
                )}

                {orderId && (
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Mã đơn hàng:</span>
                    <span className="font-mono text-slate-700 text-[11px]">{orderId}</span>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                {!isMultiCourse && courseSlug ? (
                  <Button
                    onClick={() => navigate(`/courses/${courseSlug}/learn`)}
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-11 text-xs shadow-xs transition-colors flex items-center justify-center gap-1.5"
                  >
                    Vào học ngay <ArrowRight className="w-4 h-4" />
                  </Button>
                ) : (
                  <Button
                    onClick={() => navigate('/my-courses')}
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-11 text-xs shadow-xs transition-colors"
                  >
                    Đến Khóa học của tôi
                  </Button>
                )}

                <Link
                  to="/my-courses"
                  className="block text-center text-xs font-semibold text-slate-600 hover:text-slate-900 py-1"
                >
                  Xem danh sách khóa học đã mua
                </Link>
              </div>
            </div>
          ) : isPendingIpnSync ? (
            /* ── ĐƠN ĐANG CHỜ ĐỒNG BỘ TỪ MOMO (KHÔNG BÁO THÀNH CÔNG GIẢ) ── */
            <div className="bg-white border border-amber-200 p-6 sm:p-8 rounded-2xl shadow-xs space-y-6">
              <div className="text-center space-y-2">
                <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto ring-8 ring-amber-50/50">
                  <Clock className="w-9 h-9" />
                </div>
                <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                  Đang chờ xác nhận thanh toán
                </h1>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {data?.data?.message ||
                    'Hệ thống chưa nhận được tín hiệu chốt giao dịch từ Ví MoMo. Bạn có thể bấm kiểm tra lại hoặc theo dõi tại Lịch sử đơn hàng.'}
                </p>
              </div>

              <div className="space-y-2.5">
                <Button
                  onClick={() => refetch()}
                  disabled={isFetching}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-11 text-xs flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
                  {isFetching ? 'Đang kiểm tra...' : 'Kiểm tra lại trạng thái'}
                </Button>

                <Link
                  to="/my-orders"
                  className="block text-center text-xs font-semibold text-blue-600 hover:text-blue-700 py-1"
                >
                  Xem Lịch sử đơn hàng của tôi
                </Link>
              </div>
            </div>
          ) : (
            /* ── GIAO DỊCH THẤT BẠI HOẶC BỊ TỪ CHỐI ĐỐI SOÁT ── */
            <div className="bg-white border border-slate-200/90 p-6 sm:p-8 rounded-2xl shadow-xs space-y-6">
              <div className="text-center space-y-2">
                <div className="w-16 h-16 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto ring-8 ring-rose-50/50">
                  <XCircle className="w-9 h-9" />
                </div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                  Thanh toán chưa hoàn tất
                </h1>
                <p className="text-xs text-slate-500">{failureMessage}</p>
              </div>

              <div className="space-y-2.5 pt-2">
                <Button
                  onClick={() => navigate(courseSlug ? `/courses/${courseSlug}` : '/explore')}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-11 text-xs shadow-xs transition-colors flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" /> Quay lại thử lại
                </Button>

                <Link
                  to="/my-orders"
                  className="block text-center text-xs font-semibold text-slate-600 hover:text-slate-900 py-1"
                >
                  Xem Lịch sử đơn hàng
                </Link>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
