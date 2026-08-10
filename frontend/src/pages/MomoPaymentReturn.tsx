/**
 * frontend/src/pages/MomoPaymentReturn.tsx
 *
 * Trang Tiếp nhận & Hiển thị kết quả thanh toán từ Cổng MoMo (Return URL Callback)
 */

import { useEffect } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { 
  CheckCircle2, 
  XCircle, 
  ArrowRight, 
  RotateCcw 
} from 'lucide-react';

import { Header } from '@/components/Header';
import { Button } from '@/components/ui/button';
import { orderService } from '@/services/order.service';
import { queryClient } from '@/lib/queryClient';

export function MomoPaymentReturn() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const queryParamsObj = Object.fromEntries(searchParams.entries());
  const resultCode = searchParams.get('resultCode');
  const orderId = searchParams.get('orderId');
  const amount = searchParams.get('amount');
  const transId = searchParams.get('transId');
  const message = searchParams.get('message');

  const isSuccessCode = resultCode === '0';

  const { data, isLoading, isError } = useQuery({
    queryKey: ['momo-verify-return', orderId, resultCode],
    queryFn: () => orderService.verifyMomoReturn(queryParamsObj),
    enabled: Boolean(orderId),
    staleTime: Infinity,
  });

  // Khi thanh toán thành công, cập nhật cache ghi danh
  useEffect(() => {
    if (data?.data?.success && data?.data?.course?._id) {
      queryClient.setQueryData(['course-enrollment', data.data.course._id], {
        success: true,
        data: { isEnrolled: true }
      });
      queryClient.invalidateQueries({ queryKey: ['course-enrollment', data.data.course._id] });
      queryClient.invalidateQueries({ queryKey: ['my-courses'] });
    }
  }, [data]);

  const course = data?.data?.course;
  const courseSlug = course?.slug;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
      <Header />

      <main className="flex-1 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-md w-full mx-auto">
          
          {isLoading ? (
            <div className="bg-white border border-slate-200/90 py-12 px-6 rounded-2xl shadow-xs text-center space-y-4">
              <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <h2 className="text-base font-bold text-slate-900">Đang xác thực giao dịch MoMo...</h2>
              <p className="text-xs text-slate-500">Vui lòng chờ trong giây lát trong khi hệ thống đồng bộ với máy chủ MoMo.</p>
            </div>
          ) : isSuccessCode && (data?.data?.success || !isError) ? (
            /* ── GIAO DỊCH THÀNH CÔNG ── */
            <div className="bg-white border border-slate-200/90 p-6 sm:p-8 rounded-2xl shadow-xs space-y-6">
              
              {/* Header Icon */}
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

              {/* Order Details Card */}
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200/60 space-y-2.5 text-xs">
                {course && (
                  <div className="flex justify-between items-start pb-2.5 border-b border-slate-200/60">
                    <span className="text-slate-500">Khóa học:</span>
                    <span className="font-bold text-slate-900 text-right max-w-[220px] line-clamp-2">
                      {course.title}
                    </span>
                  </div>
                )}

                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Số tiền:</span>
                  <span className="font-bold text-emerald-600 text-sm">
                    {amount ? Number(amount).toLocaleString('vi-VN') + ' đ' : 'Đã thanh toán'}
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

              {/* Action Buttons */}
              <div className="space-y-2.5">
                {courseSlug ? (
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
                <p className="text-xs text-slate-500">
                  {message || 'Giao dịch qua Ví MoMo không thành công hoặc bạn đã hủy giao dịch.'}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2.5 pt-2">
                <Button
                  onClick={() => navigate(courseSlug ? `/courses/${courseSlug}` : '/explore')}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-11 text-xs shadow-xs transition-colors flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" /> Quay lại thử lại
                </Button>

                <Link
                  to="/"
                  className="block text-center text-xs font-semibold text-slate-600 hover:text-slate-900 py-1"
                >
                  Về trang chủ
                </Link>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
