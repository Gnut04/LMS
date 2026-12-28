import { useState, useEffect, Fragment } from 'react';
import { useQuery } from '@tanstack/react-query';
import { adminService, type AuditLogItem } from '@/services/admin.service';
import { useAuthStore } from '@/store/auth.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  FileText,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from 'lucide-react';

const ACTION_OPTIONS = [
  { value: 'all', label: 'Tất cả hành động' },
  { value: 'COURSE_APPROVE', label: 'Phê duyệt khóa học' },
  { value: 'COURSE_REJECT', label: 'Từ chối khóa học' },
  { value: 'COURSE_UNPUBLISH', label: 'Gỡ xuất bản khóa học' },
  { value: 'INSTRUCTOR_APPROVE', label: 'Duyệt Giảng viên' },
  { value: 'INSTRUCTOR_REJECT', label: 'Từ chối Giảng viên' },
  { value: 'USER_ROLE_CHANGE', label: 'Đổi vai trò người dùng' },
  { value: 'USER_BAN_TOGGLE', label: 'Khóa / Mở khóa tài khoản' },
  { value: 'PAYOUT_PROCESS', label: 'Xử lý rút tiền' },
  { value: 'ORDER_REFUND', label: 'Hoàn tiền đơn hàng' },
  { value: 'CATEGORY_CREATE', label: 'Tạo danh mục' },
  { value: 'CATEGORY_UPDATE', label: 'Cập nhật danh mục' },
  { value: 'CATEGORY_DELETE', label: 'Xóa danh mục' },
  { value: 'CATEGORY_REASSIGN_DELETE', label: 'Chuyển & Xóa danh mục' },
  { value: 'REVIEW_DELETE', label: 'Xóa đánh giá' },
  { value: 'DISCUSSION_DELETE', label: 'Xóa thảo luận' },
];

const RESOURCE_OPTIONS = [
  { value: 'all', label: 'Tất cả tài nguyên' },
  { value: 'course', label: 'Khóa học (course)' },
  { value: 'user', label: 'Người dùng (user)' },
  { value: 'order', label: 'Đơn hàng (order)' },
  { value: 'payout', label: 'Rút tiền (payout)' },
  { value: 'category', label: 'Danh mục (category)' },
  { value: 'review', label: 'Đánh giá (review)' },
  { value: 'discussion', label: 'Thảo luận (discussion)' },
];

export function AdminAuditLogs() {
  const { user } = useAuthStore();
  const isSuperAdmin = (user?.role as string) === 'super_admin';

  const [action, setAction] = useState('all');
  const [resource, setResource] = useState('all');
  const [status, setStatus] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['admin-audit-logs', action, resource, status, fromDate, toDate, page],
    queryFn: () =>
      adminService.getAuditLogs({
        action: action !== 'all' ? action : undefined,
        resource: resource !== 'all' ? resource : undefined,
        status: status !== 'all' ? status : undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        page,
        limit: 20,
      }),
    enabled: isSuperAdmin,
  });

  const logs: AuditLogItem[] = (data as any)?.data?.logs || [];
  const pagination = (data as any)?.data?.pagination || { total: 0, page: 1, totalPages: 1 };
  const serverTotalPages = (data as any)?.data?.pagination?.totalPages;

  useEffect(() => {
    if (!isLoading && !isFetching && typeof serverTotalPages === 'number' && serverTotalPages >= 1 && page > serverTotalPages) {
      setPage(serverTotalPages);
    }
  }, [isLoading, isFetching, serverTotalPages, page]);

  if (!isSuperAdmin) {
    return (
      <div className="max-w-xl mx-auto mt-12 bg-white border border-red-200 rounded-2xl p-8 text-center space-y-3 shadow-xs">
        <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-base font-bold text-slate-900">Không có quyền truy cập</h2>
        <p className="text-xs text-slate-500 leading-relaxed">
          Trang <strong>Nhật ký Kiểm toán (Audit Logs)</strong> chỉ dành riêng cho{' '}
          <strong>Quản trị viên cấp cao (Super Admin)</strong> nhằm bảo vệ tính toàn vẹn truy vết hệ thống.
        </p>
      </div>
    );
  }

  const handleResetFilters = () => {
    setAction('all');
    setResource('all');
    setStatus('all');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-5 h-5 text-blue-600" />
            Nhật ký Kiểm toán (Audit Logs)
          </h2>
          <p className="text-xs text-slate-500">
            Lưu vết bất biến mọi thao tác quản trị quan trọng (lưu trữ 365 ngày theo múi giờ Việt Nam).
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleResetFilters}
          className="h-8 text-xs rounded-xl border-slate-200 text-slate-600 self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Đặt lại bộ lọc
        </Button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div>
          <label className="text-[11px] font-semibold text-slate-500 block mb-1">Hành động</label>
          <select
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
            className="w-full h-9 text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            {ACTION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-500 block mb-1">Tài nguyên</label>
          <select
            value={resource}
            onChange={(e) => {
              setResource(e.target.value);
              setPage(1);
            }}
            className="w-full h-9 text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            {RESOURCE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-500 block mb-1">Trạng thái</label>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="w-full h-9 text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="all">Tất cả</option>
            <option value="success">Thành công</option>
            <option value="failure">Thất bại</option>
          </select>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-500 block mb-1">Từ ngày</label>
          <Input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="h-9 text-xs bg-slate-50 border-slate-200 rounded-xl"
          />
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-500 block mb-1">Đến ngày</label>
          <Input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="h-9 text-xs bg-slate-50 border-slate-200 rounded-xl"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        {isLoading ? (
          <div className="py-16 text-center space-y-3">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500">Đang tải nhật ký kiểm toán...</p>
          </div>
        ) : logs.length === 0 ? (
          <div className="py-16 text-center text-slate-400 space-y-2">
            <FileText className="w-10 h-10 mx-auto text-slate-300" />
            <p className="text-xs font-medium">Chưa có bản ghi kiểm toán nào khớp với bộ lọc.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Thời gian</th>
                  <th className="py-3 px-4">Người thực hiện</th>
                  <th className="py-3 px-4">Hành động</th>
                  <th className="py-3 px-4">Tài nguyên</th>
                  <th className="py-3 px-4">IP / Trạng thái</th>
                  <th className="py-3 px-4 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => {
                  const actorName = log.userId?.profile?.firstName
                    ? `${log.userId.profile.firstName} ${log.userId.profile.lastName || ''}`.trim()
                    : log.userId?.email || 'Hệ thống';
                  const isExpanded = expandedId === log._id;

                  return (
                    <Fragment key={log._id}>
                      <tr className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 text-slate-500 whitespace-nowrap font-mono text-[11px]">
                          {new Date(log.createdAt).toLocaleString('vi-VN')}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{actorName}</div>
                          {log.userId?.email && (
                            <div className="text-[11px] text-slate-400">{log.userId.email}</div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-block px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-mono font-semibold text-[11px]">
                            {log.action}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-medium text-slate-700">{log.resource}</span>
                          {log.resourceId && (
                            <span className="block text-[10px] text-slate-400 font-mono">
                              #{log.resourceId.slice(-8)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              log.status === 'success'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                            }`}
                          >
                            {log.status === 'success' ? 'Thành công' : 'Thất bại'}
                          </span>
                          {log.ip && (
                            <span className="block text-[10px] text-slate-400 font-mono mt-0.5">
                              {log.ip}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setExpandedId(isExpanded ? null : log._id)}
                            className="h-7 px-2 text-xs text-slate-600 rounded-lg"
                          >
                            {isExpanded ? (
                              <>
                                Ẩn <ChevronUp className="w-3.5 h-3.5 ml-1" />
                              </>
                            ) : (
                              <>
                                Xem <ChevronDown className="w-3.5 h-3.5 ml-1" />
                              </>
                            )}
                          </Button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={6} className="px-4 py-3">
                            <div className="space-y-2 text-[11px]">
                              {log.userAgent && (
                                <div className="text-slate-500">
                                  <strong>User-Agent:</strong> {log.userAgent}
                                </div>
                              )}
                              {log.errorMessage && (
                                <div className="text-red-600">
                                  <strong>Lỗi:</strong> {log.errorMessage}
                                </div>
                              )}
                              <div>
                                <strong className="text-slate-700 block mb-1">Dữ liệu thay đổi (changes):</strong>
                                <pre className="bg-slate-900 text-slate-100 rounded-xl p-3 overflow-x-auto text-[11px] leading-relaxed">
                                  {JSON.stringify(log.changes || {}, null, 2)}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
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
              Hiển thị trang <strong>{pagination.page}</strong> / {pagination.totalPages} ({pagination.total} bản ghi)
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
    </div>
  );
}
