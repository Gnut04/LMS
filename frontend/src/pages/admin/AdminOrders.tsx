import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminService, type AdminOrderItem } from '@/services/admin.service';
import { parseErrorMessage } from '@/services/api';
import { useHighlightTarget } from '@/hooks/useHighlightTarget';
import { toast } from '@/store/toast.store';
import { exportToCsv } from '@/lib/csv';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Receipt,
  Search,
  Download,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  X,
  AlertTriangle,
} from 'lucide-react';

const STATUS_BADGES: Record<string, { label: string; className: string }> = {
  completed: {
    label: 'Đã thanh toán',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  pending: {
    label: 'Chờ thanh toán',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  refunded: {
    label: 'Đã hoàn tiền',
    className: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  cancelled: {
    label: 'Đã hủy',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  failed: {
    label: 'Thất bại',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
};

export function AdminOrders() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const targetOrderId = searchParams.get('orderId');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [paymentMethod, setPaymentMethod] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  // Refund modal state
  const [refundTarget, setRefundTarget] = useState<AdminOrderItem | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundError, setRefundError] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['admin-orders', debouncedQ, statusFilter, paymentMethod, fromDate, toDate, page, targetOrderId],
    queryFn: () =>
      adminService.getOrders({
        q: debouncedQ || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        paymentMethod: paymentMethod !== 'all' ? paymentMethod : undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        page,
        limit: 20,
        focusId: page === 1 && targetOrderId ? targetOrderId : undefined,
      }),
  });

  const { highlightedId } = useHighlightTarget(targetOrderId, !isLoading && Boolean(data));

  const orders: AdminOrderItem[] = (data as any)?.data?.orders || [];
  const summary = (data as any)?.data?.summary || { totalOrders: 0, totalAmount: 0 };
  const pagination = (data as any)?.data?.pagination || { total: 0, page: 1, totalPages: 1 };
  const serverTotalPages = (data as any)?.data?.pagination?.totalPages;

  useEffect(() => {
    if (!isLoading && !isFetching && typeof serverTotalPages === 'number' && serverTotalPages >= 1 && page > serverTotalPages) {
      setPage(serverTotalPages);
    }
  }, [isLoading, isFetching, serverTotalPages, page]);

  const refundMutation = useMutation({
    mutationFn: ({ orderId, reason }: { orderId: string; reason: string }) =>
      adminService.refundOrder(orderId, reason),
    onSuccess: (res) => {
      if (res.walletOverdrawnWarning) {
        toast.warning(res.message);
      } else {
        toast.success(res.message || 'Đã hoàn tiền đơn hàng thành công');
      }
      setRefundTarget(null);
      setRefundReason('');
      setRefundError('');
      queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
      queryClient.invalidateQueries({ queryKey: ['admin-payouts'] });
      queryClient.invalidateQueries({ queryKey: ['instructor-revenue-analytics'] });
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      queryClient.invalidateQueries({ queryKey: ['my-courses'] });
      queryClient.invalidateQueries({ queryKey: ['course-enrollment'] });
    },
    onError: (err: any) => {
      setRefundError(parseErrorMessage(err) || 'Không thể hoàn tiền đơn hàng');
    },
  });

  const handleConfirmRefund = (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    const trimmed = refundReason.trim();
    if (trimmed.length < 3) {
      setRefundError('Vui lòng nhập lý do hoàn tiền (tối thiểu 3 ký tự).');
      return;
    }
    refundMutation.mutate({ orderId: refundTarget._id, reason: trimmed });
  };

  const handleExportCsv = () => {
    if (orders.length === 0) {
      toast.warning('Không có dữ liệu đơn hàng để xuất CSV.');
      return;
    }
    const headers = [
      'Mã đơn hàng',
      'Mã giao dịch',
      'Email học viên',
      'Khóa học',
      'Mã giảm giá',
      'Tiền giảm (VND)',
      'Số tiền thực thu (VND)',
      'Phương thức',
      'Trạng thái',
      'Lý do hoàn tiền',
      'Ngày tạo',
    ];
    const rows = orders.map((o) => {
      const courseTitles =
        Array.isArray(o.items) && o.items.length > 0
          ? o.items
              .map((it) => (typeof it.courseId === 'object' ? it.courseId?.title : ''))
              .filter(Boolean)
              .join(' | ') || o.courseId?.title || ''
          : o.courseId?.title || '';
      const couponCodes = Array.isArray(o.items)
        ? Array.from(new Set(o.items.map((it) => it.couponCode).filter(Boolean))).join(', ')
        : '';

      return [
        o.orderCode || o._id,
        o.transactionId || '',
        o.userId?.email || '',
        courseTitles,
        couponCodes,
        o.discountAmount || 0,
        o.amount,
        o.paymentMethod,
        STATUS_BADGES[o.status]?.label || o.status,
        o.refundReason || '',
        new Date(o.createdAt).toLocaleString('vi-VN'),
      ];
    });
    exportToCsv(`don-hang-lms-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    toast.success('Đã xuất báo cáo đơn hàng CSV thành công.');
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Receipt className="w-5 h-5 text-blue-600" />
            Quản lý Đơn hàng & Hoàn tiền
          </h2>
          <p className="text-xs text-slate-500">
            Tra cứu giao dịch thanh toán, đối soát mã đơn hàng và thực hiện hoàn tiền an toàn.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleExportCsv}
          className="h-9 text-xs font-semibold rounded-xl border-slate-200 text-slate-700 hover:bg-slate-100 self-start sm:self-auto"
        >
          <Download className="w-3.5 h-3.5 mr-1.5" /> Xuất CSV
        </Button>
      </div>

      {/* Summary Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-500 font-medium block">Tổng đơn theo bộ lọc</span>
            <span className="text-xl font-bold text-slate-900">{summary.totalOrders}</span>
          </div>
          <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700">
            Đơn hàng
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-500 font-medium block">Tổng giá trị theo bộ lọc</span>
            <span className="text-xl font-bold text-emerald-700">
              {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
                summary.totalAmount || 0
              )}
            </span>
          </div>
          <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700">
            VND
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            type="text"
            placeholder="Tìm theo email, tên khóa học, mã đơn, mã GD..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-9 h-9 text-xs rounded-xl bg-slate-50 border-slate-200"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="h-9 text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="completed">Đã thanh toán</option>
          <option value="pending">Chờ thanh toán</option>
          <option value="refunded">Đã hoàn tiền</option>
          <option value="cancelled">Đã hủy</option>
          <option value="failed">Thất bại</option>
        </select>

        <select
          value={paymentMethod}
          onChange={(e) => {
            setPaymentMethod(e.target.value);
            setPage(1);
          }}
          className="h-9 text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
        >
          <option value="all">Tất cả phương thức</option>
          <option value="vietqr">VietQR / SePay</option>
          <option value="momo">MoMo</option>
          <option value="vnpay">VNPay</option>
          <option value="free">Miễn phí</option>
        </select>

        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            title="Từ ngày"
            className="h-9 text-xs bg-slate-50 border-slate-200 rounded-xl"
          />
          <Input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            title="Đến ngày"
            className="h-9 text-xs bg-slate-50 border-slate-200 rounded-xl"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        {isLoading ? (
          <div className="py-16 text-center space-y-3">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500">Đang tải danh sách đơn hàng...</p>
          </div>
        ) : orders.length === 0 ? (
          <div className="py-16 text-center text-slate-400 space-y-2">
            <Receipt className="w-10 h-10 mx-auto text-slate-300" />
            <p className="text-xs font-medium">Không tìm thấy đơn hàng nào khớp bộ lọc.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Mã đơn / Thời gian</th>
                  <th className="py-3 px-4">Học viên</th>
                  <th className="py-3 px-4">Khóa học</th>
                  <th className="py-3 px-4">Số tiền / Cổng</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((order) => {
                  const badge = STATUS_BADGES[order.status] || {
                    label: order.status,
                    className: 'bg-slate-100 text-slate-600 border-slate-200',
                  };
                  const studentName = order.userId?.profile?.firstName
                    ? `${order.userId.profile.firstName} ${order.userId.profile.lastName || ''}`.trim()
                    : order.userId?.email?.split('@')[0] || 'Học viên';

                  return (
                    <tr
                      key={order._id}
                      data-highlight-id={order._id}
                      className={`hover:bg-slate-50/70 transition-colors ${
                        highlightedId === order._id ? 'notification-highlight-target' : ''
                      }`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">
                          {order.orderCode || order._id.slice(-8).toUpperCase()}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {new Date(order.createdAt).toLocaleString('vi-VN')}
                        </div>
                        {order.transactionId && (
                          <div className="text-[10px] text-slate-400 font-mono">
                            TX: {order.transactionId}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{studentName}</div>
                        <div className="text-[11px] text-slate-400">{order.userId?.email}</div>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        {Array.isArray(order.items) && order.items.length > 1 ? (
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="font-medium text-slate-800 truncate"
                                title={order.items
                                  .map((it) =>
                                    typeof it.courseId === 'object' ? it.courseId?.title : ''
                                  )
                                  .filter(Boolean)
                                  .join(' | ')}
                              >
                                {order.courseId?.title || 'Đơn giỏ hàng'}
                              </span>
                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                                +{order.items.length - 1} khóa
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div
                            className="font-medium text-slate-800 truncate"
                            title={order.courseId?.title}
                          >
                            {order.courseId?.title || 'Khóa học không xác định'}
                          </div>
                        )}
                        {order.discountAmount && order.discountAmount > 0 ? (
                          <div className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                            Giảm {Number(order.discountAmount).toLocaleString('vi-VN')}đ
                            {Array.isArray(order.items) &&
                            order.items.some((it) => it.couponCode)
                              ? ` (${Array.from(
                                  new Set(order.items.map((it) => it.couponCode).filter(Boolean))
                                ).join(', ')})`
                              : ''}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-bold text-slate-900">
                          {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
                            order.amount || 0
                          )}
                        </div>
                        <span className="text-[10px] uppercase font-semibold text-slate-400">
                          {order.paymentMethod}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {order.status === 'refunded' && order.refundReason && (
                          <p className="text-[10px] text-purple-700 mt-1 max-w-[180px] truncate" title={order.refundReason}>
                            Lý do: {order.refundReason}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {order.status === 'completed' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setRefundTarget(order);
                              setRefundReason('');
                              setRefundError('');
                            }}
                            className="h-7 px-2.5 rounded-lg text-xs text-purple-700 border-purple-200 hover:bg-purple-50"
                          >
                            <RotateCcw className="w-3 h-3 mr-1" /> Hoàn tiền
                          </Button>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>
              Trang <strong>{pagination.page}</strong> / {pagination.totalPages} ({pagination.total} đơn)
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-7 px-2.5 rounded-lg text-xs"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="h-7 px-2.5 rounded-lg text-xs"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Refund Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-purple-600" />
                Xác nhận Hoàn tiền Đơn hàng
              </h3>
              <button
                onClick={() => setRefundTarget(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
              <div>
                <span className="text-slate-500">Mã đơn:</span>{' '}
                <strong className="font-mono">{refundTarget.orderCode || refundTarget._id}</strong>
              </div>
              <div>
                <span className="text-slate-500">Học viên:</span>{' '}
                <strong>{refundTarget.userId?.email}</strong>
              </div>
              <div>
                <span className="text-slate-500">Số tiền:</span>{' '}
                <strong className="text-purple-700">
                  {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
                    refundTarget.amount
                  )}
                </strong>
              </div>
              <p className="text-[11px] text-amber-700 pt-1">
                Thao tác này sẽ thu hồi quyền học (hủy Enrollment) của học viên ngay lập tức và ghi vào Nhật ký Kiểm toán.
              </p>
            </div>

            <form onSubmit={handleConfirmRefund} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Lý do hoàn tiền *
                </label>
                <textarea
                  rows={3}
                  placeholder="Nhập lý do hoàn tiền (ví dụ: Học viên yêu cầu hoàn tiền trong 7 ngày, mã phiếu hỗ trợ #123)..."
                  value={refundReason}
                  onChange={(e) => {
                    setRefundReason(e.target.value);
                    setRefundError('');
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 focus:ring-1 focus:ring-purple-500 focus:outline-none"
                  required
                />
                {refundError && <p className="text-[11px] text-red-600 mt-1">{refundError}</p>}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setRefundTarget(null)}
                  className="text-xs rounded-xl"
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={refundMutation.isPending}
                  className="bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-xl px-4"
                >
                  {refundMutation.isPending ? 'Đang xử lý...' : 'Xác nhận hoàn tiền'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
