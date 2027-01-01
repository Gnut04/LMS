/**
 * frontend/src/pages/admin/AdminPayouts.tsx
 *
 * Trang Quản lý & Phê duyệt yêu cầu Rút tiền Giảng viên dành cho Admin / Super Admin.
 */

import { useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { payoutService, type PayoutItem } from '@/services/payout.service';
import { adminService } from '@/services/admin.service';
import { parseErrorMessage } from '@/services/api';
import { useHighlightTarget } from '@/hooks/useHighlightTarget';
import { toast } from '@/store/toast.store';
import { exportToCsv } from '@/lib/csv';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Wallet,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  X,
  AlertCircle,
  FileCheck,
  Ban,
  Download
} from 'lucide-react';

type PayoutStatusFilter = 'all' | 'pending' | 'completed' | 'rejected' | 'cancelled';

export function AdminPayouts() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const targetPayoutId = searchParams.get('payoutId');

  const [statusOverride, setStatusOverride] = useState<{
    key: string;
    status: PayoutStatusFilter;
  } | null>(null);
  const statusFilter: PayoutStatusFilter =
    statusOverride && statusOverride.key === location.key
      ? statusOverride.status
      : targetPayoutId
      ? 'all'
      : 'pending';
  const setStatusFilter = (status: PayoutStatusFilter) =>
    setStatusOverride({ key: location.key, status });
  const [searchKeyword, setSearchKeyword] = useState('');

  // Modal xử lý duyệt / từ chối
  const [selectedPayout, setSelectedPayout] = useState<PayoutItem | null>(null);
  const [actionType, setActionType] = useState<'completed' | 'rejected'>('completed');
  const [adminNote, setAdminNote] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Lấy danh sách yêu cầu rút tiền
  const { data: payouts = [], isLoading } = useQuery({
    queryKey: ['admin-payouts', statusFilter],
    queryFn: () => payoutService.adminGetPayouts(statusFilter),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });

  const { highlightedId } = useHighlightTarget(targetPayoutId, !isLoading);

  // Tận dụng cache ['admin-stats'] từ AdminLayout để đếm chính xác tổng yêu cầu chờ duyệt bất kể đang ở tab lọc nào
  const { data: statsData } = useQuery({
    queryKey: ['admin-stats'],
    queryFn: () => adminService.getStats(),
    staleTime: 30000,
  });

  // Mutation xử lý duyệt / từ chối
  const processPayoutMutation = useMutation({
    mutationFn: ({ id, status, adminNote }: { id: string; status: 'completed' | 'rejected'; adminNote?: string }) =>
      payoutService.adminProcessPayout(id, { status, adminNote }),
    onSuccess: (res) => {
      toast.success(res.message || 'Xử lý yêu cầu thành công!');
      setSelectedPayout(null);
      setAdminNote('');
      setErrorMsg('');
      queryClient.invalidateQueries({ queryKey: ['admin-payouts'] });
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
    },
    onError: (err: any) => {
      setErrorMsg(parseErrorMessage(err) || 'Không thể xử lý yêu cầu.');
    },
  });

  const handleOpenActionModal = (payout: PayoutItem, type: 'completed' | 'rejected') => {
    setSelectedPayout(payout);
    setActionType(type);
    setAdminNote('');
    setErrorMsg('');
  };

  const handleConfirmAction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPayout) return;

    const trimmedNote = adminNote.trim();
    if (trimmedNote.length < 3) {
      setErrorMsg(
        actionType === 'completed'
          ? 'Vui lòng nhập mã giao dịch / chứng từ chuyển khoản đối soát (tối thiểu 3 ký tự).'
          : 'Vui lòng nhập lý do từ chối yêu cầu rút tiền (tối thiểu 3 ký tự).'
      );
      return;
    }

    processPayoutMutation.mutate({
      id: selectedPayout._id,
      status: actionType,
      adminNote: trimmedNote,
    });
  };

  // Lọc theo từ khóa tìm kiếm
  const filteredPayouts = payouts.filter((p) => {
    const instructorName = `${p.instructorId?.profile?.firstName || ''} ${p.instructorId?.profile?.lastName || ''}`.toLowerCase();
    const email = (p.instructorId?.email || '').toLowerCase();
    const bankAccount = (p.bankInfo?.accountNumber || '').toLowerCase();
    const holderName = (p.bankInfo?.accountHolderName || '').toLowerCase();
    const q = searchKeyword.toLowerCase();

    return (
      instructorName.includes(q) ||
      email.includes(q) ||
      bankAccount.includes(q) ||
      holderName.includes(q)
    );
  });

  const pendingCount =
    (statsData as any)?.data?.stats?.pendingPayoutsCount ??
    payouts.filter((p) => p.status === 'pending').length;

  const handleExportCsv = () => {
    if (filteredPayouts.length === 0) {
      toast.warning('Không có dữ liệu rút tiền để xuất CSV.');
      return;
    }
    const headers = [
      'Mã yêu cầu',
      'Giảng viên',
      'Email',
      'Số tiền (VND)',
      'Ngân hàng',
      'Số tài khoản',
      'Chủ tài khoản',
      'Trạng thái',
      'Ghi chú đối soát',
      'Ngày tạo',
    ];
    const rows = filteredPayouts.map((p) => [
      p._id,
      `${p.instructorId?.profile?.firstName || ''} ${p.instructorId?.profile?.lastName || ''}`.trim() ||
      p.instructorId?.email ||
      '',
      p.instructorId?.email || '',
      p.amount,
      p.bankInfo?.bankName || '',
      p.bankInfo?.accountNumber || '',
      p.bankInfo?.accountHolderName || '',
      p.status,
      p.adminNote || '',
      new Date(p.createdAt).toLocaleString('vi-VN'),
    ]);
    exportToCsv(`chi-tra-giang-vien-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    toast.success('Đã xuất báo cáo chi trả giảng viên CSV.');
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* ── Title Header đồng bộ với Admin Layout ─────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Wallet className="w-5 h-5 text-emerald-600" />
            Xét duyệt & Chi trả Doanh thu Giảng viên
          </h2>
          <p className="text-xs text-slate-500">
            Xem xét và phê duyệt các yêu cầu rút tiền từ doanh số bán khóa học của giảng viên.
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
      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {/* Status Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {[
            { id: 'pending', label: 'Chờ xử lý', count: pendingCount },
            { id: 'all', label: 'Tất cả' },
            { id: 'completed', label: 'Đã thanh toán' },
            { id: 'rejected', label: 'Bị từ chối' },
            { id: 'cancelled', label: 'Đã hủy' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id as any)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 ${statusFilter === tab.id
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && tab.count > 0 && (
                <span className="bg-amber-500 text-slate-900 text-[10px] font-black px-1.5 py-0.2 rounded-full">
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            type="text"
            placeholder="Tìm theo tên, email, STK..."
            value={searchKeyword}
            onChange={(e) => setSearchKeyword(e.target.value)}
            className="pl-9 h-9 text-xs rounded-xl bg-slate-50 border-slate-200"
          />
        </div>
      </div>

      {/* Payouts Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        {isLoading ? (
          <div className="py-16 text-center space-y-3">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500">Đang tải danh sách yêu cầu rút tiền...</p>
          </div>
        ) : filteredPayouts.length === 0 ? (
          <div className="py-16 text-center text-slate-400 space-y-2">
            <Wallet className="w-10 h-10 mx-auto text-slate-300" />
            <p className="text-xs sm:text-sm font-medium">Không có yêu cầu rút tiền nào trong danh sách.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                <tr>
                  <th className="py-3.5 px-4">Giảng viên</th>
                  <th className="py-3.5 px-4">Số tiền rút</th>
                  <th className="py-3.5 px-4">Tài khoản Ngân hàng thụ hưởng</th>
                  <th className="py-3.5 px-4">Ngày yêu cầu</th>
                  <th className="py-3.5 px-4">Trạng thái</th>
                  <th className="py-3.5 px-4 text-right">Hành động</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPayouts.map((payout) => {
                  const instructorName = `${payout.instructorId?.profile?.firstName || ''} ${payout.instructorId?.profile?.lastName || ''}`.trim() || payout.instructorId?.email?.split('@')[0] || 'Giảng viên';

                  return (
                    <tr
                      key={payout._id}
                      data-highlight-id={payout._id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        highlightedId === payout._id ? 'notification-highlight-target' : ''
                      }`}
                    >
                      {/* Instructor Info */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-slate-200 overflow-hidden shrink-0 flex items-center justify-center text-slate-600 font-bold text-xs">
                            {payout.instructorId?.profile?.avatar ? (
                              <img src={payout.instructorId.profile.avatar} alt={instructorName} className="w-full h-full object-cover" />
                            ) : (
                              instructorName.charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{instructorName}</div>
                            <div className="text-[11px] text-slate-500 truncate">{payout.instructorId?.email}</div>
                          </div>
                        </div>
                      </td>

                      {/* Amount */}
                      <td className="py-3.5 px-4">
                        <span className="font-black text-slate-900 text-sm sm:text-base">
                          {payout.amount.toLocaleString('vi-VN')} đ
                        </span>
                      </td>

                      {/* Bank Info */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{payout.bankInfo.accountHolderName}</div>
                        <div className="text-xs text-blue-700 font-mono font-semibold">
                          {payout.bankInfo.accountNumber}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {payout.bankInfo.bankName} {payout.bankInfo.branch ? `(${payout.bankInfo.branch})` : ''}
                        </div>
                      </td>

                      {/* Date */}
                      <td className="py-3.5 px-4 text-slate-500 font-mono text-xs">
                        {new Date(payout.createdAt).toLocaleString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })}
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4">
                        {payout.status === 'completed' ? (
                          <div>
                            <span className="inline-flex items-center gap-1 text-[11px] bg-emerald-50 text-emerald-700 font-bold px-2.5 py-0.5 rounded-full border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Đã thanh toán
                            </span>
                            {payout.adminNote && (
                              <div className="text-[10px] text-slate-500 mt-1 truncate max-w-[180px]" title={payout.adminNote}>
                                Ref: {payout.adminNote}
                              </div>
                            )}
                          </div>
                        ) : payout.status === 'rejected' ? (
                          <div>
                            <span className="inline-flex items-center gap-1 text-[11px] bg-red-50 text-red-700 font-bold px-2.5 py-0.5 rounded-full border border-red-200">
                              <XCircle className="w-3 h-3 text-red-600" /> Bị từ chối
                            </span>
                            {payout.adminNote && (
                              <div className="text-[10px] text-red-600 mt-1 truncate max-w-[180px]" title={payout.adminNote}>
                                Lý do: {payout.adminNote}
                              </div>
                            )}
                          </div>
                        ) : payout.status === 'cancelled' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] bg-slate-100 text-slate-600 font-bold px-2.5 py-0.5 rounded-full border border-slate-200">
                            <Ban className="w-3 h-3 text-slate-500" /> Giảng viên đã hủy
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] bg-amber-50 text-amber-800 font-bold px-2.5 py-0.5 rounded-full border border-amber-200 animate-pulse">
                            <Clock className="w-3 h-3 text-amber-600" /> Chờ xử lý
                          </span>
                        )}
                      </td>

                      {/* Action Buttons */}
                      <td className="py-3.5 px-4 text-right">
                        {payout.status === 'pending' || payout.status === 'approved' ? (
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              size="sm"
                              onClick={() => handleOpenActionModal(payout, 'completed')}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold h-8 px-3 shadow-2xs"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Duyệt chi
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleOpenActionModal(payout, 'rejected')}
                              className="border-red-200 text-red-600 hover:bg-red-50 rounded-xl text-xs font-semibold h-8 px-2.5"
                            >
                              <Ban className="w-3.5 h-3.5 mr-1" /> Từ chối
                            </Button>
                          </div>
                        ) : payout.status === 'cancelled' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] bg-slate-100 text-slate-600 font-bold px-2.5 py-0.5 rounded-full border border-slate-200">
                            <Ban className="w-3 h-3 text-slate-500" /> Giảng viên đã hủy
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400 italic">Đã hoàn tất</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── MODAL PHÊ DUYỆT / TỪ CHỐI RÚT TIỀN ───────────────────────── */}
      {selectedPayout && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 relative animate-in fade-in zoom-in duration-200">
            {/* Close Button */}
            <button
              onClick={() => setSelectedPayout(null)}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 p-1 rounded-full hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${actionType === 'completed' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
                }`}>
                {actionType === 'completed' ? <FileCheck className="w-5 h-5" /> : <Ban className="w-5 h-5" />}
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900">
                  {actionType === 'completed' ? 'Xác nhận Đã Chuyển Khoản' : 'Từ Chối Yêu Cầu Rút Tiền'}
                </h3>
                <p className="text-xs text-slate-500">
                  Số tiền: <strong className="text-slate-900">{selectedPayout.amount.toLocaleString('vi-VN')} đ</strong>
                </p>
              </div>
            </div>

            {/* Thông tin tài khoản nhận tiền */}
            <div className="mt-4 p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-1.5 text-xs text-slate-700">
              <div className="flex justify-between">
                <span className="text-slate-500">Chủ tài khoản:</span>
                <span className="font-bold text-slate-900">{selectedPayout.bankInfo.accountHolderName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Số tài khoản:</span>
                <span className="font-bold text-blue-700 font-mono text-sm">{selectedPayout.bankInfo.accountNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Ngân hàng:</span>
                <span className="font-semibold text-slate-900">{selectedPayout.bankInfo.bankName}</span>
              </div>
              {selectedPayout.bankInfo.branch && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Chi nhánh:</span>
                  <span>{selectedPayout.bankInfo.branch}</span>
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleConfirmAction} className="space-y-4 mt-4 text-xs sm:text-sm">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  {actionType === 'completed'
                    ? 'Mã tham chiếu / Ghi chú giao dịch ngân hàng * (Bắt buộc, tối thiểu 3 ký tự)'
                    : 'Lý do từ chối yêu cầu * (Bắt buộc, tối thiểu 3 ký tự)'}
                </label>
                <textarea
                  rows={3}
                  placeholder={
                    actionType === 'completed'
                      ? 'Ví dụ: FT260816889912 - Đã chuyển khoản qua Vietcombank'
                      : 'Ví dụ: Số tài khoản và tên chủ tài khoản không khớp với thông tin ngân hàng...'
                  }
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                  autoFocus
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setSelectedPayout(null)}
                  className="rounded-xl text-xs font-semibold text-slate-600"
                >
                  Hủy
                </Button>

                <Button
                  type="submit"
                  disabled={processPayoutMutation.isPending}
                  className={`rounded-xl text-xs sm:text-sm font-semibold px-6 shadow-sm ${actionType === 'completed'
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-red-600 hover:bg-red-700 text-white'
                    }`}
                >
                  {processPayoutMutation.isPending
                    ? 'Đang xử lý...'
                    : actionType === 'completed'
                      ? 'Xác nhận Đã Thanh Toán'
                      : 'Xác nhận Từ Chối'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
