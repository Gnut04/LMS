/**
 * frontend/src/pages/VnpayPaymentReturn.tsx
 *
 * Trang Tiếp nhận & Hiển thị kết quả thanh toán từ Cổng VNPAY (Return URL Callback)
 */

import { useEffect } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  XCircle,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';

import { Header } from '@/components/Header';
import { Button } from '@/components/ui/button';
import { orderService } from '@/services/order.service';
import { parseErrorMessage } from '@/services/api';
import { queryClient } from '@/lib/queryClient';

export function VnpayPaymentReturn() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const queryParamsObj = Object.fromEntries(searchParams.entries());
  const responseCode = searchParams.get('vnp_ResponseCode');
  const orderId = searchParams.get('vnp_TxnRef');
  const rawAmount = searchParams.get('vnp_Amount');
  const amount = rawAmount ? Number(rawAmount) / 100 : 0;
  const transId = searchParams.get('vnp_TransactionNo');
  const bankCode = searchParams.get('vnp_BankCode');

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['vnpay-verify-return', orderId, responseCode],
    queryFn: () => orderService.verifyReturn('vnpay', queryParamsObj),
    enabled: Boolean(orderId),
    staleTime: Infinity,
    retry: false,
  });

  const isVerifiedSuccess = Boolean(data?.data?.success) && !isError;

  // Khi thanh toán đã được Backend đối soát chữ ký & số tiền thành công, cập nhật cache cho tất cả khóa học trong đơn + giỏ hàng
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
    'Giao dịch qua VNPAY không thành công, chữ ký không hợp lệ hoặc bạn đã hủy giao dịch.';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
      <Header />

      <main className="flex-1 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-md w-full mx-auto">
          {isLoading ? (
            <div className="bg-white border border-slate-200/90 py-12 px-6 rounded-2xl shadow-xs text-center space-y-4">
              <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <h2 className="text-base font-bold text-slate-900">Đang xác thực giao dịch VNPAY...</h2>
              <p className="text-xs text-slate-500">Vui lòng chờ trong giây lát trong khi hệ thống đối soát chữ ký bảo mật VNPAY.</p>
            </div>
          ) : isVerifiedSuccess ? (
            /* ── GIAO DỊCH ĐÃ ĐƯỢC BACKEND XÁC NHẬN THÀNH CÔNG ── */
            <div className="bg-white border border-slate-200/90 p-6 sm:p-8 rounded-2xl shadow-xs space-y-6">
              <div className="text-center space-y-2">
                <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto ring-8 ring-emerald-50/50">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                  Thanh toán VNPAY thành công!
                </h1>
                <p className="text-xs text-slate-500">
                  Giao dịch đã được ghi nhận. Bạn có thể bắt đầu bài học ngay bây giờ.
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
                    {amount ? amount.toLocaleString('vi-VN') + ' đ' : 'Đã thanh toán'}
                  </span>
                </div>

                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Phương thức:</span>
                  <span className="font-semibold text-blue-600">Cổng thanh toán VNPAY</span>
                </div>

                {bankCode && (
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Ngân hàng:</span>
                    <span className="font-semibold text-slate-800">{bankCode}</span>
                  </div>
                )}

                {transId && (
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Mã giao dịch VNPAY:</span>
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
          ) : (
            /* ── GIAO DỊCH THẤT BẠI HOẶC BỊ HỦY ── */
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
