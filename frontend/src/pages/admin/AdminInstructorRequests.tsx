/**
 * frontend/src/pages/admin/AdminInstructorRequests.tsx
 *
 * Trang quản lý yêu cầu đăng ký Giảng viên:
 * - Hiển thị danh sách pending/approved/rejected
 * - Admin có thể Duyệt hoặc Từ chối (kèm lý do)
 */

import { useState, useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminService, type InstructorRequestItem } from '@/services/admin.service';
import { parseErrorMessage } from '@/services/api';
import { useHighlightTarget } from '@/hooks/useHighlightTarget';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { CheckCircle, XCircle, Clock, GraduationCap, ChevronLeft, ChevronRight, Phone } from 'lucide-react';

type TabStatus = 'all' | 'pending' | 'approved' | 'rejected';

export function AdminInstructorRequests() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const targetUserId = searchParams.get('userId');

  const [tabOverride, setTabOverride] = useState<{ key: string; tab: TabStatus } | null>(null);
  const activeTab: TabStatus =
    tabOverride && tabOverride.key === location.key
      ? tabOverride.tab
      : targetUserId
      ? 'all'
      : 'pending';
  const setActiveTab = (tab: TabStatus) => setTabOverride({ key: location.key, tab });

  const [page, setPage] = useState(1);
  const [approveModal, setApproveModal] = useState<{ userId: string; name: string } | null>(null);
  const [rejectModal, setRejectModal] = useState<{ userId: string; name: string } | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['admin-instructor-requests', activeTab, page, targetUserId],
    queryFn: () =>
      adminService.getInstructorRequests({
        status: activeTab,
        page,
        limit: 15,
        focusId: page === 1 && targetUserId ? targetUserId : undefined,
      }),
  });

  const { highlightedId } = useHighlightTarget(targetUserId, !isLoading && Boolean(data));

  const responseData = (data as any)?.data;
  const users: InstructorRequestItem[] = responseData?.users || [];
  const pagination = responseData?.pagination || { total: 0, totalPages: 1 };
  const serverTotalPages = responseData?.pagination?.totalPages;

  useEffect(() => {
    if (!isLoading && !isFetching && typeof serverTotalPages === 'number' && serverTotalPages >= 1 && page > serverTotalPages) {
      setPage(serverTotalPages);
    }
  }, [isLoading, isFetching, serverTotalPages, page]);

  // Mutation duyệt
  const approveMutation = useMutation({
    mutationFn: (userId: string) => adminService.approveInstructor(userId),
    onSuccess: (res) => {
      setApproveModal(null);
      toast.success(res.message || 'Đã phê duyệt tài khoản Giảng viên thành công');
      queryClient.invalidateQueries({ queryKey: ['admin-instructor-requests'] });
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
    },
    onError: (err: any) => {
      setApproveModal(null);
      toast.error(parseErrorMessage(err) || 'Không thể phê duyệt yêu cầu');
    },
  });

  // Mutation từ chối
  const rejectMutation = useMutation({
    mutationFn: ({ userId, reason }: { userId: string; reason: string }) =>
      adminService.rejectInstructor(userId, reason),
    onSuccess: (res) => {
      toast.success(res.message || 'Đã từ chối yêu cầu Giảng viên');
      setRejectModal(null);
      setRejectReason('');
      queryClient.invalidateQueries({ queryKey: ['admin-instructor-requests'] });
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể từ chối yêu cầu');
    },
  });

  const handleApprove = (u: InstructorRequestItem) => {
    const name = u.profile?.firstName ? `${u.profile.firstName} ${u.profile.lastName || ''}`.trim() : u.email;
    setApproveModal({ userId: u._id, name });
  };

  const handleRejectSubmit = () => {
    if (!rejectModal) return;
    if (!rejectReason.trim()) {
      toast.warning('Vui lòng nhập lý do từ chối yêu cầu đăng ký Giảng viên.');
      return;
    }
    rejectMutation.mutate({ userId: rejectModal.userId, reason: rejectReason.trim() });
  };

  const tabs: { key: TabStatus; label: string; color: string }[] = [
    { key: 'all', label: 'Tất cả', color: 'text-slate-700' },
    { key: 'pending', label: 'Chờ duyệt', color: 'text-amber-600' },
    { key: 'approved', label: 'Đã duyệt', color: 'text-emerald-600' },
    { key: 'rejected', label: 'Đã từ chối', color: 'text-red-500' },
  ];

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-blue-600" />
            Yêu cầu đăng ký Giảng viên
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Xét duyệt các yêu cầu trở thành Giảng viên từ người dùng đã đăng ký.
          </p>
        </div>
        <div className="text-xs text-slate-500 font-semibold bg-white border border-slate-200 px-3 py-1.5 rounded-xl shadow-2xs">
          Chờ duyệt: <strong className="text-amber-600">{activeTab === 'pending' ? pagination.total : '—'}</strong>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
        <div className="flex border-b border-slate-200">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => { setActiveTab(tab.key); setPage(1); }}
              className={`flex-1 py-3 text-xs font-semibold transition-colors ${
                activeTab === tab.key
                  ? `border-b-2 border-blue-600 text-blue-700 bg-blue-50/50`
                  : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Table */}
        {isLoading ? (
          <div className="text-center py-16">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            <p className="text-xs text-slate-400">Đang tải danh sách...</p>
          </div>
        ) : users.length === 0 ? (
          <div className="text-center py-16 text-slate-400 text-sm">
            <GraduationCap className="w-10 h-10 mx-auto mb-3 text-slate-300" />
            {activeTab === 'pending'
              ? 'Không có yêu cầu nào đang chờ duyệt.'
              : activeTab === 'approved'
                ? 'Chưa có yêu cầu nào được phê duyệt.'
                : 'Chưa có yêu cầu nào bị từ chối.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                <tr>
                  <th className="py-3 px-4">Người dùng</th>
                  <th className="py-3 px-4">Ngày đăng ký</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  {activeTab === 'pending' && (
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {users.map((u) => {
                  const fullName = u.profile?.firstName
                    ? `${u.profile.firstName} ${u.profile.lastName || ''}`.trim()
                    : u.email.split('@')[0];
                  const userAvatar = u.profile?.avatar || (u as any).avatar;

                  return (
                    <tr
                      key={u._id}
                      data-highlight-id={u._id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        highlightedId === u._id ? 'notification-highlight-target' : ''
                      }`}
                    >
                      {/* User Info */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-xs shrink-0 overflow-hidden">
                            {userAvatar ? (
                              <img src={userAvatar} alt={fullName} className="w-full h-full object-cover" />
                            ) : (
                              fullName.charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 block">{fullName}</span>
                            <span className="text-[11px] text-slate-400 block">{u.email}</span>
                            {u.profile?.phone && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 mt-0.5">
                                <Phone className="w-3 h-3 text-slate-400" /> {u.profile.phone}
                              </span>
                            )}
                            {u.profile?.bio && (
                              <p className="text-[11px] text-slate-600 mt-1 max-w-md line-clamp-2 bg-slate-50 border border-slate-100 rounded-lg px-2 py-1">
                                {u.profile.bio}
                              </p>
                            )}
                            {u.instructorStatus === 'rejected' && u.instructorRejectionReason && (
                              <p className="text-[11px] text-rose-700 mt-1 max-w-md bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                                <strong>Lý do từ chối:</strong> {u.instructorRejectionReason}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Date */}
                      <td className="py-3 px-4 text-slate-400">
                        {new Date(u.createdAt).toLocaleDateString('vi-VN')}
                      </td>

                      {/* Status Badge */}
                      <td className="py-3 px-4">
                        {u.instructorStatus === 'pending' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                            <Clock className="w-3 h-3" /> Chờ duyệt
                          </span>
                        )}
                        {u.instructorStatus === 'approved' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle className="w-3 h-3" /> Đã duyệt
                          </span>
                        )}
                        {u.instructorStatus === 'rejected' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-600 border border-red-200">
                            <XCircle className="w-3 h-3" /> Đã từ chối
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      {activeTab === 'pending' && (
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              size="sm"
                              onClick={() => handleApprove(u)}
                              disabled={approveMutation.isPending}
                              className="h-7 px-3 rounded-lg text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                            >
                              <CheckCircle className="w-3.5 h-3.5 mr-1" />
                              Duyệt
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setRejectModal({ userId: u._id, name: fullName })}
                              disabled={rejectMutation.isPending}
                              className="h-7 px-3 rounded-lg text-xs text-red-500 hover:text-red-700 hover:bg-red-50 font-semibold"
                            >
                              <XCircle className="w-3.5 h-3.5 mr-1" />
                              Từ chối
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Trang {page} / {pagination.totalPages}</span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="h-7 text-xs rounded-lg"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                disabled={page >= pagination.totalPages}
                className="h-7 text-xs rounded-lg"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Modal xác nhận phê duyệt */}
      {approveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-md mx-4 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Xác nhận phê duyệt Giảng viên</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Bạn có chắc chắn muốn phê duyệt tài khoản Giảng viên cho <strong>{approveModal.name}</strong>?
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setApproveModal(null)}
                className="h-8 px-4 text-xs rounded-xl"
              >
                Hủy
              </Button>
              <Button
                size="sm"
                onClick={() => approveMutation.mutate(approveModal.userId)}
                disabled={approveMutation.isPending}
                className="h-8 px-4 text-xs rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {approveMutation.isPending ? 'Đang duyệt...' : 'Xác nhận duyệt'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal từ chối */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-md mx-4">
            <h3 className="text-sm font-bold text-slate-900 mb-1">Từ chối yêu cầu Giảng viên</h3>
            <p className="text-xs text-slate-500 mb-4">
              Tài khoản: <strong>{rejectModal.name}</strong>. Vui lòng nhập rõ lý do để người dùng bổ sung hồ sơ.
            </p>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Nhập lý do từ chối (bắt buộc)..."
              rows={3}
              required
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-700 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-red-300 resize-none"
            />
            <div className="flex justify-end gap-2 mt-4">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => { setRejectModal(null); setRejectReason(''); }}
                className="h-8 px-4 text-xs rounded-xl"
              >
                Hủy
              </Button>
              <Button
                size="sm"
                onClick={handleRejectSubmit}
                disabled={rejectMutation.isPending || !rejectReason.trim()}
                className="h-8 px-4 text-xs rounded-xl bg-red-600 hover:bg-red-700 text-white"
              >
                {rejectMutation.isPending ? 'Đang xử lý...' : 'Xác nhận từ chối'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
