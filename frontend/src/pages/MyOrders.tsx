import { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Header } from '@/components/Header';
import { orderService, type StudentOrderItem } from '@/services/order.service';
import { useAuthStore } from '@/store/auth.store';
import { useHighlightTarget } from '@/hooks/useHighlightTarget';
import { Button } from '@/components/ui/button';
import {
  Receipt,
  BookOpen,
  PlayCircle,
  CreditCard,
  Clock,
  CheckCircle2,
  RotateCcw,
  XCircle,
  ArrowRight,
} from 'lucide-react';

const STATUS_META: Record<
  StudentOrderItem['status'],
  { label: string; badgeClass: string }
> = {
  completed: {
    label: 'Đã thanh toán',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  pending: {
    label: 'Chờ thanh toán',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  refunded: {
    label: 'Đã hoàn tiền',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  failed: {
    label: 'Thất bại',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
  cancelled: {
    label: 'Đã hủy',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  vietqr: 'VietQR / Chuyển khoản',
  momo: 'Ví MoMo',
  vnpay: 'VNPay',
  free: 'Miễn phí',
};

type FilterTab = 'all' | 'completed' | 'pending' | 'refunded' | 'other';

export function MyOrders() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const targetOrderId = searchParams.get('orderId');
  const { isAuthenticated, accessToken, isAuthInitializing } = useAuthStore();
  const [activeTab, setActiveTab] = useState<FilterTab>('all');

  useEffect(() => {
    if (!isAuthInitializing && !isAuthenticated) {
      navigate('/login');
    }
  }, [isAuthInitializing, isAuthenticated, navigate]);

  const { data: ordersRes, isLoading } = useQuery({
    queryKey: ['my-orders'],
    queryFn: () => orderService.getMyOrders(),
    enabled: isAuthenticated && !!accessToken,
  });

  const { highlightedId } = useHighlightTarget(
    targetOrderId,
    !isLoading && Boolean(ordersRes),
    { notFoundMessage: 'Đơn hàng này không còn tồn tại trong lịch sử của bạn.' }
  );

  const orders: StudentOrderItem[] = useMemo(() => {
    return (ordersRes as any)?.data || [];
  }, [ordersRes]);

  const counts = useMemo(() => {
    return {
      all: orders.length,
      completed: orders.filter((o) => o.status === 'completed').length,
      pending: orders.filter((o) => o.status === 'pending').length,
      refunded: orders.filter((o) => o.status === 'refunded').length,
      other: orders.filter((o) => o.status === 'failed' || o.status === 'cancelled').length,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    if (activeTab === 'all') return orders;
    if (activeTab === 'other') {
      return orders.filter((o) => o.status === 'failed' || o.status === 'cancelled');
    }
    return orders.filter((o) => o.status === activeTab);
  }, [orders, activeTab]);

  if (isAuthInitializing || (!isAuthenticated && !accessToken)) {
    return null;
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <Header />

      {/* Hero Header */}
      <section className="bg-slate-900 text-white py-10 px-4 border-b border-slate-800">
        <div className="container mx-auto max-w-5xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-blue-400 text-xs font-semibold uppercase tracking-wider mb-2">
              <Receipt className="w-4 h-4" />
              <span>Giao dịch & Hóa đơn</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Lịch sử đơn hàng của tôi
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              Theo dõi trạng thái thanh toán, tiếp tục đơn hàng đang chờ hoặc xem thông tin hoàn tiền.
            </p>
          </div>

          <Link to="/my-courses">
            <Button
              variant="outline"
              className="bg-slate-800 border-slate-700 text-white hover:bg-slate-700 rounded-xl text-xs font-semibold"
            >
              <BookOpen className="w-4 h-4 mr-1.5" />
              Khóa học của tôi
            </Button>
          </Link>
        </div>
      </section>

      <main className="container mx-auto max-w-5xl px-4 py-8 flex-1 space-y-6">
        {/* Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'Tất cả', count: counts.all },
              { id: 'completed', label: 'Đã thanh toán', count: counts.completed },
              { id: 'pending', label: 'Chờ thanh toán', count: counts.pending },
              { id: 'refunded', label: 'Đã hoàn tiền', count: counts.refunded },
              { id: 'other', label: 'Khác / Thất bại', count: counts.other },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                activeTab === tab.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                  activeTab === tab.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Orders List */}
        {isLoading ? (
          <div className="bg-white border border-slate-200 rounded-2xl py-16 text-center space-y-3">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500">Đang tải lịch sử đơn hàng...</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl py-16 px-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <Receipt className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Chưa có đơn hàng nào</h3>
              <p className="text-xs text-slate-500 mt-1">
                {activeTab === 'all'
                  ? 'Bạn chưa phát sinh giao dịch đăng ký khóa học nào.'
                  : 'Không có đơn hàng nào thuộc trạng thái này.'}
              </p>
            </div>
            <Link to="/explore">
              <Button className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold">
                Khám phá khóa học <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
              </Button>
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredOrders.map((order) => {
              const statusMeta = STATUS_META[order.status] || {
                label: order.status,
                badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
              };
              const methodLabel =
                PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod;
              const course = order.courseId;
              const orderCodeDisplay = order.orderCode || order._id.slice(-8).toUpperCase();

              return (
                <div
                  key={order._id}
                  data-highlight-id={order._id}
                  className={`bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs hover:border-slate-300 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                    highlightedId === order._id ? 'notification-highlight-target' : ''
                  }`}
                >
                  <div className="flex items-start gap-4 min-w-0">
                    {/* Thumbnail */}
                    <div className="w-20 h-14 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 hidden sm:flex items-center justify-center">
                      {course?.thumbnail ? (
                        <img
                          src={course.thumbnail}
                          alt={course.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <BookOpen className="w-6 h-6 text-slate-300" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded-md">
                          #{orderCodeDisplay}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${statusMeta.badgeClass}`}
                        >
                          {order.status === 'completed' && <CheckCircle2 className="w-3 h-3" />}
                          {order.status === 'pending' && <Clock className="w-3 h-3" />}
                          {order.status === 'refunded' && <RotateCcw className="w-3 h-3" />}
                          {(order.status === 'failed' || order.status === 'cancelled') && (
                            <XCircle className="w-3 h-3" />
                          )}
                          {statusMeta.label}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {new Date(order.createdAt).toLocaleString('vi-VN')}
                        </span>
                      </div>

                      {Array.isArray(order.items) && order.items.length > 1 ? (
                        <div className="space-y-1.5">
                          <span className="inline-block text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
                            Đơn giỏ hàng ({order.items.length} khóa học)
                          </span>
                          <ul className="space-y-1">
                            {order.items.map((it, idx) => {
                              const itemCourse =
                                typeof it.courseId === 'object' ? it.courseId : null;
                              return (
                                <li
                                  key={itemCourse?._id || idx}
                                  className="flex flex-wrap items-center gap-2 text-xs"
                                >
                                  {itemCourse ? (
                                    <Link
                                      to={`/courses/${itemCourse.slug}`}
                                      className="font-bold text-slate-900 hover:text-blue-600 transition-colors"
                                    >
                                      • {itemCourse.title}
                                    </Link>
                                  ) : (
                                    <span className="text-slate-500 italic">• Khóa học</span>
                                  )}
                                  {it.couponCode && (
                                    <span className="text-[10px] font-mono font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">
                                      {it.couponCode} (-{it.discountAmount.toLocaleString('vi-VN')}đ)
                                    </span>
                                  )}
                                  {order.status === 'completed' && itemCourse && (
                                    <Link
                                      to={`/courses/${itemCourse.slug}/learn`}
                                      className="text-[11px] font-semibold text-blue-600 hover:underline"
                                    >
                                      Vào học →
                                    </Link>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ) : course ? (
                        <Link
                          to={`/courses/${course.slug}`}
                          className="block text-sm font-bold text-slate-900 hover:text-blue-600 transition-colors truncate"
                          title={course.title}
                        >
                          {course.title}
                        </Link>
                      ) : (
                        <p className="text-sm font-semibold text-slate-500 italic">
                          Khóa học không còn tồn tại trên hệ thống
                        </p>
                      )}

                      {order.discountAmount && order.discountAmount > 0 ? (
                        <p className="text-[11px] font-semibold text-emerald-700">
                          Đã áp mã giảm giá: tiết kiệm{' '}
                          {Number(order.discountAmount).toLocaleString('vi-VN')} đ
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                          {methodLabel}
                        </span>
                        {order.transactionId && (
                          <span className="font-mono text-[11px] text-slate-400">
                            Mã GD: {order.transactionId}
                          </span>
                        )}
                      </div>

                      {order.status === 'refunded' && order.refundReason && (
                        <div className="mt-1.5 inline-block bg-purple-50 border border-purple-200 text-purple-800 rounded-xl px-3 py-1.5 text-xs">
                          <strong>Lý do hoàn tiền:</strong> {order.refundReason}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right: Price & Action */}
                  <div className="flex flex-row md:flex-col items-center md:items-end justify-between gap-2 pt-3 md:pt-0 border-t md:border-t-0 border-slate-100 shrink-0">
                    <div className="text-base font-extrabold text-slate-900">
                      {order.amount === 0
                        ? 'Miễn phí'
                        : new Intl.NumberFormat('vi-VN', {
                            style: 'currency',
                            currency: 'VND',
                          }).format(order.amount)}
                    </div>

                    {order.status === 'pending' && order.paymentMethod === 'vietqr' && course && (
                      <Link to={`/payment/vietqr/${order._id}`}>
                        <Button
                          size="sm"
                          className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs h-8 px-3.5"
                        >
                          Tiếp tục thanh toán
                        </Button>
                      </Link>
                    )}

                    {order.status === 'completed' &&
                      !(Array.isArray(order.items) && order.items.length > 1) &&
                      course && (
                        <Link to={`/courses/${course.slug}/learn`}>
                          <Button
                            size="sm"
                            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs h-8 px-3.5"
                          >
                            <PlayCircle className="w-3.5 h-3.5 mr-1.5" />
                            Vào học ngay
                          </Button>
                        </Link>
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
