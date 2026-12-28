import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminService, type AdminUserItem } from '@/services/admin.service';
import { parseErrorMessage } from '@/services/api';
import { toast } from '@/store/toast.store';
import { useAuthStore } from '@/store/auth.store';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { 
  Search, 
  Ban, 
  CheckCircle
} from 'lucide-react';

export function AdminUsers() {
  const queryClient = useQueryClient();
  const { user: currentAdmin } = useAuthStore();
  const isCurrentUserSuperAdmin = (currentAdmin?.role as string) === 'super_admin';
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedRole, setSelectedRole] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [userConfirm, setUserConfirm] = useState<
    | { type: 'role'; targetUser: AdminUserItem; newRole: string }
    | { type: 'ban'; targetUser: AdminUserItem; nextBanned: boolean }
    | null
  >(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Fetch users
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['admin-users', debouncedSearch, selectedRole, selectedStatus, page],
    queryFn: () =>
      adminService.getUsers({
        q: debouncedSearch || undefined,
        role: selectedRole,
        status: selectedStatus,
        page,
        limit: 15,
      }),
  });

  const responseData = (data as any)?.data;
  const users: AdminUserItem[] = responseData?.users || [];
  const pagination = responseData?.pagination || { total: 0, totalPages: 1 };
  const serverTotalPages = responseData?.pagination?.totalPages;

  useEffect(() => {
    if (!isLoading && !isFetching && typeof serverTotalPages === 'number' && serverTotalPages >= 1 && page > serverTotalPages) {
      setPage(serverTotalPages);
    }
  }, [isLoading, isFetching, serverTotalPages, page]);

  // Mutation đổi vai trò
  const updateRoleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) =>
      adminService.updateUserRole(userId, role),
    onSuccess: (res) => {
      setUserConfirm(null);
      toast.success(res.message || 'Cập nhật vai trò thành công');
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
    },
    onError: (err: any) => {
      setUserConfirm(null);
      toast.error(parseErrorMessage(err) || 'Không thể đổi vai trò người dùng');
    },
  });

  // Mutation khóa / mở khóa
  const toggleBanMutation = useMutation({
    mutationFn: ({ userId, isBanned }: { userId: string; isBanned: boolean }) =>
      adminService.toggleUserBan(userId, isBanned),
    onSuccess: (res) => {
      setUserConfirm(null);
      toast.success(res.message || 'Thao tác thành công');
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err: any) => {
      setUserConfirm(null);
      toast.error(parseErrorMessage(err) || 'Không thể thực hiện thao tác');
    },
  });

  const handleRoleChange = (targetUser: AdminUserItem, newRole: string) => {
    if (targetUser.role === newRole) return;
    setUserConfirm({ type: 'role', targetUser, newRole });
  };

  const handleToggleBan = (targetUser: AdminUserItem) => {
    const isCurrentlyBanned = targetUser.status === 'banned';
    setUserConfirm({ type: 'ban', targetUser, nextBanned: !isCurrentlyBanned });
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Quản lý Người dùng</h2>
          <p className="text-xs text-slate-500">Phân quyền tài khoản, quản lý danh sách học viên, giảng viên và quản trị viên.</p>
        </div>
        <div className="text-xs text-slate-500 font-semibold bg-white border border-slate-200 px-3 py-1.5 rounded-xl shadow-2xs">
          Tổng cộng: <strong className="text-blue-700">{pagination.total}</strong> người dùng
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            type="text"
            placeholder="Tìm theo tên hoặc email người dùng..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            className="pl-9 h-9 text-xs bg-slate-50 border-slate-200 rounded-xl"
          />
        </div>

        {/* Role Filter */}
        <select
          value={selectedRole}
          onChange={(e) => {
            setSelectedRole(e.target.value);
            setPage(1);
          }}
          className="h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700 focus:outline-none"
        >
          <option value="all">Tất cả vai trò</option>
          <option value="student">Học viên (Student)</option>
          <option value="instructor">Giảng viên (Instructor)</option>
          <option value="admin">Quản trị viên (Admin)</option>
          <option value="super_admin">Quản trị viên cấp cao (Super Admin)</option>
        </select>

        {/* Status Filter */}
        <select
          value={selectedStatus}
          onChange={(e) => {
            setSelectedStatus(e.target.value);
            setPage(1);
          }}
          className="h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700 focus:outline-none"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="active">Đang hoạt động</option>
          <option value="banned">Bị khóa</option>
        </select>
      </div>

      {/* Users Table */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
        {isLoading ? (
          <div className="text-center py-16">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            <p className="text-xs text-slate-400">Đang tải danh sách người dùng...</p>
          </div>
        ) : users.length === 0 ? (
          <div className="text-center py-16 text-slate-400 text-xs">
            Không tìm thấy người dùng nào phù hợp với bộ lọc.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold sticky top-0 z-10 shadow-2xs">
                <tr>
                  <th className="py-3 px-4 bg-slate-50">Người dùng</th>
                  <th className="py-3 px-4 bg-slate-50">Ngày tham gia</th>
                  <th className="py-3 px-4 bg-slate-50">Vai trò (Phân quyền)</th>
                  <th className="py-3 px-4 bg-slate-50">Trạng thái</th>
                  <th className="py-3 px-4 text-right bg-slate-50">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {users.map((u) => {
                  const fullName = u.profile?.firstName
                    ? `${u.profile.firstName} ${u.profile.lastName || ''}`.trim()
                    : u.email.split('@')[0];
                  const userAvatar = (u.profile as any)?.avatar || u.avatar;

                  const isMe = u._id === currentAdmin?.id;
                  const isSuperAdmin = (u.role as string) === 'super_admin';
                  const isBanned = u.status === 'banned';

                  return (
                    <tr key={u._id} className="hover:bg-slate-50/80 transition-colors">
                      {/* User Info */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-bold flex items-center justify-center text-xs shrink-0 overflow-hidden">
                            {userAvatar ? (
                              <img src={userAvatar} alt={fullName} className="w-full h-full object-cover" />
                            ) : (
                              fullName.charAt(0).toUpperCase()
                            )}
                          </div>
                          <div>
                            <span className="font-bold text-slate-900 block">{fullName} {isMe && '(Tôi)'}</span>
                            <span className="text-[11px] text-slate-400 block">{u.email}</span>
                          </div>
                        </div>
                      </td>

                      {/* Join Date */}
                      <td className="py-3 px-4 text-slate-400">
                        {new Date(u.createdAt).toLocaleDateString('vi-VN')}
                      </td>

                      {/* Role Selector */}
                      <td className="py-3 px-4">
                        {u.role === 'super_admin' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full bg-slate-900 text-white border border-slate-700">
                            Super Admin
                          </span>
                        ) : u.role === 'admin' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                            Admin
                          </span>
                        ) : (
                          <select
                            value={u.role}
                            onChange={(e) => handleRoleChange(u, e.target.value)}
                            disabled={isMe || updateRoleMutation.isPending}
                            className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-700 focus:outline-none disabled:opacity-50"
                          >
                            <option value="student">Học viên</option>
                            <option value="instructor">Giảng viên</option>
                            {isCurrentUserSuperAdmin && <option value="admin">Quản trị viên</option>}
                          </select>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-3 px-4">
                        {isBanned ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-600 border border-red-200">
                            <Ban className="w-3 h-3" /> Bị khóa
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle className="w-3 h-3" /> Hoạt động
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right">
                        {!isSuperAdmin && !isMe && (isCurrentUserSuperAdmin || u.role !== 'admin') && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleBan(u)}
                            disabled={toggleBanMutation.isPending}
                            className={`h-7 px-2.5 rounded-lg text-xs font-medium ${
                              isBanned
                                ? 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50'
                                : 'text-red-500 hover:text-red-700 hover:bg-red-50'
                            }`}
                          >
                            {isBanned ? 'Mở khóa' : 'Khóa tài khoản'}
                          </Button>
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
                Trước
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                disabled={page >= pagination.totalPages}
                className="h-7 text-xs rounded-lg"
              >
                Sau
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Modal xác nhận đổi vai trò / khóa tài khoản */}
      {userConfirm && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              {userConfirm.type === 'role'
                ? 'Xác nhận thay đổi vai trò'
                : userConfirm.nextBanned
                ? 'Xác nhận khóa tài khoản'
                : 'Xác nhận mở khóa tài khoản'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {userConfirm.type === 'role' ? (
                <>
                  Bạn có chắc chắn muốn chuyển vai trò của <strong>{userConfirm.targetUser.email}</strong> sang{' '}
                  <strong>{userConfirm.newRole.toUpperCase()}</strong>? Toàn bộ phiên đăng nhập cũ của tài khoản này sẽ bị thu hồi.
                </>
              ) : userConfirm.nextBanned ? (
                <>
                  Bạn có chắc chắn muốn khóa tài khoản <strong>{userConfirm.targetUser.email}</strong>? Người dùng sẽ bị đăng xuất khỏi toàn bộ thiết bị ngay lập tức.
                </>
              ) : (
                <>
                  Bạn có chắc chắn muốn mở khóa tài khoản <strong>{userConfirm.targetUser.email}</strong>?
                </>
              )}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setUserConfirm(null)}
                className="text-xs rounded-xl"
              >
                Hủy
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={updateRoleMutation.isPending || toggleBanMutation.isPending}
                onClick={() => {
                  if (userConfirm.type === 'role') {
                    updateRoleMutation.mutate({
                      userId: userConfirm.targetUser._id,
                      role: userConfirm.newRole,
                    });
                  } else {
                    toggleBanMutation.mutate({
                      userId: userConfirm.targetUser._id,
                      isBanned: userConfirm.nextBanned,
                    });
                  }
                }}
                className={`text-xs font-semibold rounded-xl px-4 text-white ${
                  userConfirm.type === 'ban' && userConfirm.nextBanned
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                Xác nhận
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
