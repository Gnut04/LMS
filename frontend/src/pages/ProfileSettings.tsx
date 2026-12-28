/**
 * frontend/src/pages/ProfileSettings.tsx
 *
 * Trang Quản lý Hồ sơ Cá nhân, Thay đổi Ảnh đại diện (Cloudflare R2), Đổi mật khẩu & Tổng quan hoạt động.
 */

import { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Header } from '@/components/Header';
import { userService, type UpdateProfilePayload, type ChangePasswordPayload } from '@/services/user.service';
import { authService, type ActiveSession } from '@/services/auth.service';
import { parseErrorMessage } from '@/services/api';
import { isValidPasswordPolicy, PASSWORD_POLICY_MESSAGE } from '@/lib/passwordPolicy';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  User, 
  Shield, 
  Activity, 
  Camera, 
  Mail, 
  Calendar, 
  CheckCircle2, 
  AlertCircle, 
  Eye, 
  EyeOff, 
  BookOpen, 
  GraduationCap, 
  ArrowRight,
  LogOut,
  Monitor,
  Smartphone
} from 'lucide-react';

function parseUserAgentLabel(ua: string): { device: string; isMobile: boolean } {
  const raw = (ua || '').trim();
  if (!raw) return { device: 'Thiết bị không xác định', isMobile: false };

  let browser = 'Trình duyệt khác';
  if (/Edg\//i.test(raw)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(raw) && !/Chromium/i.test(raw)) browser = 'Google Chrome';
  else if (/Firefox\//i.test(raw)) browser = 'Mozilla Firefox';
  else if (/Safari\//i.test(raw) && !/Chrome\//i.test(raw)) browser = 'Safari';

  let os = 'Hệ điều hành khác';
  let isMobile = false;
  if (/Windows/i.test(raw)) os = 'Windows';
  else if (/Android/i.test(raw)) {
    os = 'Android';
    isMobile = true;
  } else if (/iPhone|iPad|iPod/i.test(raw)) {
    os = 'iOS';
    isMobile = true;
  } else if (/Mac OS X|Macintosh/i.test(raw)) os = 'macOS';
  else if (/Linux/i.test(raw)) os = 'Linux';

  return { device: `${browser} trên ${os}`, isMobile };
}

export function ProfileSettings() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    user: authUser,
    isAuthenticated,
    accessToken,
    isAuthInitializing,
    setUser: setAuthUser,
    logout,
  } = useAuthStore();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<'profile' | 'security' | 'activity'>('profile');

  // Profile Form State
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | 'other' | ''>('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [bio, setBio] = useState('');
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [profileSuccessMsg, setProfileSuccessMsg] = useState('');
  const [profileErrorMsg, setProfileErrorMsg] = useState('');

  // Password Form State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [passwordSuccessMsg, setPasswordSuccessMsg] = useState('');
  const [passwordErrorMsg, setPasswordErrorMsg] = useState('');

  useEffect(() => {
    if (!isAuthInitializing && !isAuthenticated) {
      navigate('/login', { replace: true });
    }
  }, [isAuthInitializing, isAuthenticated, navigate]);

  // Fetch User Profile (chỉ gọi khi đã có accessToken trong RAM)
  const { data: profileData, isLoading } = useQuery({
    queryKey: ['user-profile'],
    queryFn: () => userService.getMyProfile(),
    enabled: isAuthenticated && !!accessToken,
  });

  // Fetch Active Sessions (tab Bảo mật)
  const { data: sessionsData, isLoading: isLoadingSessions } = useQuery({
    queryKey: ['auth-sessions'],
    queryFn: () => authService.getSessions(),
    enabled: isAuthenticated && !!accessToken && activeTab === 'security',
  });

  const activeSessions: ActiveSession[] = sessionsData?.data || [];
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);

  const revokeSessionMutation = useMutation({
    mutationFn: (sessionId: string) => {
      setRevokingSessionId(sessionId);
      return authService.revokeSession(sessionId);
    },
    onSuccess: (res) => {
      setRevokingSessionId(null);
      toast.success(res.message || 'Đã đăng xuất khỏi thiết bị thành công.');
      queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
    },
    onError: (err: any) => {
      setRevokingSessionId(null);
      toast.error(parseErrorMessage(err) || 'Không thể thu hồi phiên đăng nhập.');
    },
  });

  // Mutation Đăng xuất khỏi tất cả thiết bị (chỉ thông báo thành công khi Backend xác nhận)
  const logoutAllMutation = useMutation({
    mutationFn: () => authService.logoutAll(),
    onSuccess: (res) => {
      if (res?.success) {
        logout();
        toast.success(res.message || 'Đã đăng xuất khỏi tất cả các thiết bị thành công.');
        navigate('/login', { replace: true });
      } else {
        toast.error('Không thể đăng xuất khỏi tất cả thiết bị. Vui lòng thử lại.');
      }
    },
    onError: (err: any) => {
      toast.error(
        parseErrorMessage(err) || 'Không thể đăng xuất khỏi tất cả thiết bị. Vui lòng thử lại.'
      );
    },
  });

  const userData = profileData?.user;
  const stats = profileData?.stats || {
    enrolledCount: 0,
    completedCoursesCount: 0,
    createdCoursesCount: 0,
  };

  // Đồng bộ form khi có dữ liệu từ backend
  useEffect(() => {
    if (userData) {
      setFirstName(userData.profile?.firstName || '');
      setLastName(userData.profile?.lastName || '');
      setPhone(userData.profile?.phone || '');
      setGender(userData.profile?.gender || '');
      setBio(userData.profile?.bio || '');
      setAvatarPreview(userData.profile?.avatar || null);
      if (userData.profile?.dateOfBirth) {
        setDateOfBirth(new Date(userData.profile.dateOfBirth).toISOString().split('T')[0]);
      }
    }
  }, [userData]);

  // Mutation Cập nhật Profile
  const updateProfileMutation = useMutation({
    mutationFn: (payload: UpdateProfilePayload) => userService.updateProfile(payload),
    onSuccess: (res) => {
      setProfileSuccessMsg('Cập nhật thông tin hồ sơ thành công!');
      setProfileErrorMsg('');
      queryClient.invalidateQueries({ queryKey: ['user-profile'] });

      // Cập nhật thông tin trong Auth store
      if (authUser) {
        setAuthUser({
          ...authUser,
          name: res.data?.fullName || `${res.data?.profile?.firstName} ${res.data?.profile?.lastName}`.trim(),
          avatarUrl: res.data?.profile?.avatar || authUser.avatarUrl,
        });
      }

      setTimeout(() => setProfileSuccessMsg(''), 4000);
    },
    onError: (err: any) => {
      setProfileErrorMsg(parseErrorMessage(err) || 'Không thể cập nhật hồ sơ');
      setProfileSuccessMsg('');
    },
  });

  // Mutation Đăng ký / Gửi duyệt lại hồ sơ Giảng viên
  const applyInstructorMutation = useMutation({
    mutationFn: () =>
      userService.applyInstructor({
        bio: bio.trim() || undefined,
        phone: phone.trim() || undefined,
      }),
    onSuccess: (res) => {
      toast.success(res.message || 'Đã gửi hồ sơ xét duyệt Giảng viên thành công!');
      if (authUser) {
        setAuthUser({
          ...authUser,
          instructorStatus: 'pending',
          instructorRejectionReason: null,
        });
      }
      queryClient.invalidateQueries({ queryKey: ['user-profile'] });
    },
    onError: (err: any) => {
      toast.error(parseErrorMessage(err) || 'Không thể gửi hồ sơ đăng ký Giảng viên');
    },
  });

  // Mutation Đổi mật khẩu
  const changePasswordMutation = useMutation({
    mutationFn: (payload: ChangePasswordPayload) => userService.changePassword(payload),
    onSuccess: (res) => {
      setPasswordSuccessMsg(res.message || 'Đổi mật khẩu thành công!');
      setPasswordErrorMsg('');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
      setTimeout(() => setPasswordSuccessMsg(''), 5000);
    },
    onError: (err: any) => {
      setPasswordErrorMsg(parseErrorMessage(err) || 'Không thể đổi mật khẩu');
      setPasswordSuccessMsg('');
    },
  });

  // Xử lý Upload Avatar lên Cloudflare R2
  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Kiểm tra định dạng ảnh
    if (!file.type.startsWith('image/')) {
      toast.warning('Vui lòng chọn file hình ảnh hợp lệ (JPG, PNG, WebP).');
      return;
    }

    // Kiểm tra dung lượng (< 5MB)
    if (file.size > 5 * 1024 * 1024) {
      toast.warning('Kích thước ảnh đại diện không được vượt quá 5MB.');
      return;
    }

    try {
      setIsUploadingAvatar(true);
      setProfileErrorMsg('');
      
      // Upload trực tiếp lên Cloudflare R2
      const uploadedUrl = await userService.uploadAvatar(file);
      setAvatarPreview(uploadedUrl);

      // Tự động lưu profile với avatar mới
      await updateProfileMutation.mutateAsync({ avatar: uploadedUrl });
    } catch (error: any) {
      setProfileErrorMsg(parseErrorMessage(error) || 'Lỗi khi tải ảnh lên máy chủ');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  // Submit Profile Form
  const handleProfileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSuccessMsg('');
    setProfileErrorMsg('');

    if (!firstName.trim() || !lastName.trim()) {
      setProfileErrorMsg('Vui lòng điền đầy đủ Họ và Tên.');
      return;
    }

    updateProfileMutation.mutate({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      phone: phone.trim() || undefined,
      gender: gender ? (gender as any) : undefined,
      dateOfBirth: dateOfBirth || undefined,
      bio: bio.trim() || undefined,
    });
  };

  // Submit Password Form
  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordSuccessMsg('');
    setPasswordErrorMsg('');

    if (!currentPassword) {
      setPasswordErrorMsg('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }

    if (!isValidPasswordPolicy(newPassword)) {
      setPasswordErrorMsg(PASSWORD_POLICY_MESSAGE);
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordErrorMsg('Xác nhận mật khẩu mới không khớp.');
      return;
    }

    if (currentPassword === newPassword) {
      setPasswordErrorMsg('Mật khẩu mới không được trùng với mật khẩu hiện tại.');
      return;
    }

    changePasswordMutation.mutate({
      currentPassword,
      newPassword,
    });
  };

  // Tính toán độ mạnh của mật khẩu mới (chuẩn tối thiểu 6 ký tự + chữ & số)
  const getPasswordStrength = () => {
    if (!newPassword) return 0;
    let score = 0;
    if (newPassword.length >= 6) score += 1;
    if (/[A-Za-z]/.test(newPassword) && /\d/.test(newPassword)) score += 1;
    if (newPassword.length >= 10) score += 1;
    if (/[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword)) score += 1;
    if (/[^A-Za-z0-9]/.test(newPassword)) score += 1;
    return score;
  };

  const passStrength = getPasswordStrength();

  const fullName = userData?.fullName || `${firstName} ${lastName}`.trim() || 'Người dùng LMS';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      <Header />

      {/* ── Subheader / Breadcrumbs ──────────────────────────────────── */}
      <section className="bg-slate-900 text-white border-b border-slate-800 py-8 px-4">
        <div className="container mx-auto max-w-5xl">
          <div className="flex flex-col sm:flex-row items-center gap-6">
            {/* Avatar with Camera Overlay */}
            <div className="relative group shrink-0">
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-slate-800 border-4 border-slate-700 overflow-hidden flex items-center justify-center text-white font-bold text-3xl shadow-xl">
                {avatarPreview ? (
                  <img src={avatarPreview} alt={fullName} className="w-full h-full object-cover" />
                ) : (
                  fullName.charAt(0).toUpperCase()
                )}
              </div>

              {/* Upload Button Overlay */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingAvatar}
                className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shadow-lg border-2 border-slate-900 cursor-pointer transition-transform hover:scale-105"
                title="Thay đổi ảnh đại diện"
              >
                {isUploadingAvatar ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleAvatarChange}
                className="hidden"
              />
            </div>

            {/* User Details */}
            <div className="text-center sm:text-left space-y-1.5 flex-1 min-w-0">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">{fullName}</h1>
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                  userData?.role === 'admin' || (userData?.role as string) === 'super_admin'
                    ? 'bg-purple-500/20 text-purple-300 border-purple-500/30'
                    : userData?.role === 'instructor'
                    ? 'bg-blue-500/20 text-blue-300 border-blue-500/30'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                }`}>
                  {userData?.role === 'admin' || (userData?.role as string) === 'super_admin'
                    ? 'Quản trị viên'
                    : userData?.role === 'instructor'
                    ? 'Giảng viên'
                    : 'Học viên'}
                </span>

                {userData?.instructorStatus === 'pending' && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-amber-500/20 text-amber-300 border-amber-500/30">
                    Chờ duyệt Giảng viên
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-4 text-xs text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-500" />
                  {userData?.email}
                </span>
                {userData?.createdAt && (
                  <span className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    Tham gia từ {new Date(userData.createdAt).toLocaleDateString('vi-VN', { month: '2-digit', year: 'numeric' })}
                  </span>
                )}
              </div>
            </div>

            {/* Quick Stat Pill */}
            <div className="hidden md:flex items-center gap-3 bg-slate-800/80 border border-slate-700 px-4 py-3 rounded-2xl">
              <div className="text-center px-3 border-r border-slate-700">
                <span className="text-base font-bold text-white block">{stats.enrolledCount}</span>
                <span className="text-[10px] text-slate-400">Khóa học</span>
              </div>
              <div className="text-center px-3">
                <span className="text-base font-bold text-emerald-400 block">{stats.completedCoursesCount}</span>
                <span className="text-[10px] text-slate-400">Hoàn thành</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Main Content Area ────────────────────────────────────────── */}
      <main className="container mx-auto max-w-5xl px-4 py-8 flex-1 space-y-6">
        {isLoading ? (
          <div className="py-16 text-center space-y-3">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-slate-500">Đang tải thông tin hồ sơ cá nhân...</p>
          </div>
        ) : (
          <>
            {/* ── Tabs Navigation ─────────────────────────────────────── */}
            <div className="flex border-b border-slate-200 gap-8 text-xs sm:text-sm font-semibold">
              <button
                onClick={() => setActiveTab('profile')}
                className={`pb-3.5 transition-colors flex items-center gap-2 ${
                  activeTab === 'profile'
                    ? 'text-blue-600 border-b-2 border-blue-600'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <User className="w-4 h-4" />
                Thông tin cá nhân
              </button>

              <button
                onClick={() => setActiveTab('security')}
                className={`pb-3.5 transition-colors flex items-center gap-2 ${
                  activeTab === 'security'
                    ? 'text-blue-600 border-b-2 border-blue-600'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Shield className="w-4 h-4" />
                Bảo mật & Đổi mật khẩu
              </button>

              <button
                onClick={() => setActiveTab('activity')}
                className={`pb-3.5 transition-colors flex items-center gap-2 ${
                  activeTab === 'activity'
                    ? 'text-blue-600 border-b-2 border-blue-600'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Activity className="w-4 h-4" />
                Hoạt động & Thành tích
              </button>
            </div>

            {/* ── TAB 1: THÔNG TIN CÁ NHÂN ─────────────────────────────── */}
            {activeTab === 'profile' && (
              <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-xs">
                <div className="mb-6 pb-4 border-b border-slate-100">
                  <h3 className="text-base font-bold text-slate-900">Chi tiết Hồ sơ</h3>
                  <p className="text-xs text-slate-500">Cập nhật họ tên, thông tin liên lạc và giới thiệu bản thân hiển thị trên hồ sơ và thảo luận.</p>
                </div>

                {profileSuccessMsg && (
                  <div className="mb-6 p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{profileSuccessMsg}</span>
                  </div>
                )}

                {profileErrorMsg && (
                  <div className="mb-6 p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 flex items-center gap-2.5">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{profileErrorMsg}</span>
                  </div>
                )}

                <form onSubmit={handleProfileSubmit} className="space-y-5 text-xs sm:text-sm">
                  {/* Họ & Tên */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Họ & Tên đệm <span className="text-red-500">*</span>
                      </label>
                      <Input
                        type="text"
                        placeholder="Ví dụ: Nguyễn Văn"
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        className="rounded-xl h-10 text-xs sm:text-sm font-medium"
                      />
                    </div>

                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Tên <span className="text-red-500">*</span>
                      </label>
                      <Input
                        type="text"
                        placeholder="Ví dụ: An"
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        className="rounded-xl h-10 text-xs sm:text-sm font-medium"
                      />
                    </div>
                  </div>

                  {/* Email & Số điện thoại */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Địa chỉ Email</label>
                      <Input
                        type="email"
                        value={userData?.email || ''}
                        disabled
                        className="rounded-xl h-10 text-xs sm:text-sm bg-slate-50 text-slate-500 border-slate-200 cursor-not-allowed"
                      />
                      <span className="text-[10px] text-slate-400 mt-1 block">Email được sử dụng để đăng nhập và nhận thông báo hệ thống.</span>
                    </div>

                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Số điện thoại</label>
                      <Input
                        type="tel"
                        placeholder="Ví dụ: 0987654321"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="rounded-xl h-10 text-xs sm:text-sm font-medium"
                      />
                    </div>
                  </div>

                  {/* Giới tính & Ngày sinh */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Giới tính</label>
                      <select
                        value={gender}
                        onChange={(e) => setGender(e.target.value as any)}
                        className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none font-medium"
                      >
                        <option value="">-- Chọn giới tính --</option>
                        <option value="male">Nam</option>
                        <option value="female">Nữ</option>
                        <option value="other">Khác</option>
                      </select>
                    </div>

                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Ngày sinh</label>
                      <Input
                        type="date"
                        value={dateOfBirth}
                        onChange={(e) => setDateOfBirth(e.target.value)}
                        className="rounded-xl h-10 text-xs sm:text-sm font-medium"
                      />
                    </div>
                  </div>

                  {/* Giới thiệu bản thân (Bio) */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-semibold text-slate-700">Giới thiệu ngắn (Bio)</label>
                      <span className="text-[10px] text-slate-400">{bio.length} / 500 ký tự</span>
                    </div>
                    <textarea
                      rows={3}
                      maxLength={500}
                      placeholder="Chia sẻ đôi nét về kinh nghiệm, mục tiêu học tập hoặc chuyên môn giảng dạy của bạn..."
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-2xl p-3 text-xs sm:text-sm text-slate-800 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                    />
                  </div>

                  {/* Submit Button */}
                  <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    {userData?.role === 'student' && (userData.instructorStatus === 'none' || userData.instructorStatus === 'rejected' || !userData.instructorStatus) ? (
                      <div className="flex-1 min-w-[240px] space-y-2">
                        {userData.instructorStatus === 'rejected' && userData.instructorRejectionReason && (
                          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
                            <strong>Lý do từ chối hồ sơ Giảng viên:</strong> {userData.instructorRejectionReason}
                          </div>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          disabled={applyInstructorMutation.isPending}
                          onClick={() => applyInstructorMutation.mutate()}
                          className="border-blue-200 text-blue-700 hover:bg-blue-50 rounded-xl text-xs font-semibold"
                        >
                          {applyInstructorMutation.isPending
                            ? 'Đang gửi...'
                            : userData.instructorStatus === 'rejected'
                            ? 'Cập nhật hồ sơ & Gửi duyệt lại Giảng viên'
                            : 'Đăng ký trở thành Giảng viên'}
                        </Button>
                      </div>
                    ) : userData?.role === 'student' && userData.instructorStatus === 'pending' ? (
                      <span className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl">
                        Hồ sơ Giảng viên đang chờ Ban Quản trị xét duyệt
                      </span>
                    ) : <div />}

                    <Button
                      type="submit"
                      disabled={updateProfileMutation.isPending}
                      className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs sm:text-sm font-semibold px-6 shadow-sm"
                    >
                      {updateProfileMutation.isPending ? 'Đang lưu...' : 'Lưu thay đổi'}
                    </Button>
                  </div>
                </form>
              </div>
            )}

            {/* ── TAB 2: BẢO MẬT & ĐỔI MẬT KHẨU ──────────────────────── */}
            {activeTab === 'security' && (
              <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-xs max-w-2xl">
                <div className="mb-6 pb-4 border-b border-slate-100">
                  <h3 className="text-base font-bold text-slate-900">Đổi mật khẩu tài khoản</h3>
                  <p className="text-xs text-slate-500">Để đảm bảo an toàn, mật khẩu phải có ít nhất 6 ký tự và bao gồm cả chữ cái lẫn chữ số.</p>
                </div>

                {passwordSuccessMsg && (
                  <div className="mb-6 p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{passwordSuccessMsg}</span>
                  </div>
                )}

                {passwordErrorMsg && (
                  <div className="mb-6 p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 flex items-center gap-2.5">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{passwordErrorMsg}</span>
                  </div>
                )}

                <form onSubmit={handlePasswordSubmit} className="space-y-4 text-xs sm:text-sm">
                  {/* Current Password */}
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Mật khẩu hiện tại <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <Input
                        type={showCurrentPass ? 'text' : 'password'}
                        placeholder="Nhập mật khẩu đang sử dụng"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="rounded-xl h-10 text-xs sm:text-sm pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPass(!showCurrentPass)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showCurrentPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* New Password */}
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Mật khẩu mới <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <Input
                        type={showNewPass ? 'text' : 'password'}
                        placeholder="Nhập mật khẩu mới (ít nhất 6 ký tự, gồm chữ và số)"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="rounded-xl h-10 text-xs sm:text-sm pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPass(!showNewPass)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    {/* Password Strength Meter */}
                    {newPassword && (
                      <div className="mt-2 space-y-1">
                        <div className="flex gap-1 h-1.5">
                          {[1, 2, 3, 4, 5].map((lvl) => (
                            <div
                              key={lvl}
                              className={`flex-1 rounded-full transition-all duration-300 ${
                                passStrength >= lvl
                                  ? passStrength <= 2
                                    ? 'bg-red-500'
                                    : passStrength <= 3
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                                  : 'bg-slate-100'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-[10px] text-slate-500 block">
                          Độ mạnh: {passStrength <= 2 ? 'Yếu' : passStrength <= 3 ? 'Trung bình' : 'Mạnh'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Confirm Password */}
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Xác nhận mật khẩu mới <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <Input
                        type={showConfirmPass ? 'text' : 'password'}
                        placeholder="Nhập lại mật khẩu mới"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="rounded-xl h-10 text-xs sm:text-sm pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPass(!showConfirmPass)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Submit Button */}
                  <div className="pt-4 border-t border-slate-100 flex justify-end">
                    <Button
                      type="submit"
                      disabled={changePasswordMutation.isPending}
                      className="bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs sm:text-sm font-semibold px-6 shadow-sm"
                    >
                      {changePasswordMutation.isPending ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
                    </Button>
                  </div>
                </form>

                {/* Quản lý phiên đăng nhập đa thiết bị */}
                <div className="mt-8 pt-6 border-t border-slate-200 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">Thiết bị đang đăng nhập</h4>
                      <p className="text-xs text-slate-500 mt-1">
                        Hệ thống giới hạn tối đa 3 thiết bị hoạt động đồng thời. Bạn có thể đăng xuất từng thiết bị riêng lẻ hoặc thu hồi toàn bộ phiên ngay lập tức.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={logoutAllMutation.isPending}
                      onClick={() => logoutAllMutation.mutate()}
                      className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 rounded-xl text-xs font-semibold shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5 mr-1.5" />
                      {logoutAllMutation.isPending ? 'Đang xử lý...' : 'Đăng xuất khỏi tất cả thiết bị'}
                    </Button>
                  </div>

                  {isLoadingSessions ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      Đang tải danh sách thiết bị đang đăng nhập...
                    </div>
                  ) : activeSessions.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-100">
                      Không tìm thấy phiên đăng nhập nào đang hoạt động.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {activeSessions.map((session) => {
                        const { device, isMobile } = parseUserAgentLabel(session.userAgent);
                        const isRevoking = revokingSessionId === session.sessionId;
                        return (
                          <div
                            key={session.sessionId}
                            className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              session.isCurrent
                                ? 'bg-blue-50/50 border-blue-200'
                                : 'bg-slate-50/70 border-slate-200/80'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                  session.isCurrent
                                    ? 'bg-blue-100 text-blue-600'
                                    : 'bg-slate-200/70 text-slate-600'
                                }`}
                              >
                                {isMobile ? (
                                  <Smartphone className="w-4 h-4" />
                                ) : (
                                  <Monitor className="w-4 h-4" />
                                )}
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-bold text-slate-900">{device}</span>
                                  {session.isCurrent && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200">
                                      Thiết bị hiện tại
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                                  {session.ip && <span className="font-mono">IP: {session.ip}</span>}
                                  <span>
                                    Đăng nhập: {new Date(session.createdAt).toLocaleString('vi-VN')}
                                  </span>
                                  {session.lastRotatedAt && (
                                    <span>
                                      Hoạt động gần nhất:{' '}
                                      {new Date(session.lastRotatedAt).toLocaleString('vi-VN')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {!session.isCurrent && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isRevoking}
                                onClick={() => revokeSessionMutation.mutate(session.sessionId)}
                                className="h-8 px-3 rounded-xl text-xs font-semibold border-slate-200 text-slate-700 hover:text-red-600 hover:border-red-200 hover:bg-red-50 shrink-0"
                              >
                                <LogOut className="w-3.5 h-3.5 mr-1.5" />
                                {isRevoking ? 'Đang đăng xuất...' : 'Đăng xuất thiết bị này'}
                              </Button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ── TAB 3: TỔNG QUAN HOẠT ĐỘNG & THÀNH TÍCH ─────────────── */}
            {activeTab === 'activity' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Card 1: Khóa học đã ghi danh */}
                  <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs flex flex-col justify-between">
                    <div>
                      <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-4">
                        <BookOpen className="w-5 h-5" />
                      </div>
                      <h4 className="font-bold text-sm text-slate-900">Khóa học đã đăng ký</h4>
                      <p className="text-xs text-slate-500 mt-1">Tổng số lượng khóa học bạn đang theo học trên nền tảng.</p>
                      <span className="text-3xl font-black text-slate-900 mt-4 block">{stats.enrolledCount}</span>
                    </div>

                    <Link to="/my-courses" className="mt-6 text-xs text-blue-600 font-semibold flex items-center gap-1 hover:underline">
                      Xem danh sách khóa học <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>

                  {/* Card 2: Khóa học đã hoàn thành */}
                  <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs flex flex-col justify-between">
                    <div>
                      <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-4">
                        <GraduationCap className="w-5 h-5" />
                      </div>
                      <h4 className="font-bold text-sm text-slate-900">Khóa học hoàn thành</h4>
                      <p className="text-xs text-slate-500 mt-1">Số khóa học bạn đã học đủ 100% tất cả các bài giảng.</p>
                      <span className="text-3xl font-black text-emerald-600 mt-4 block">{stats.completedCoursesCount}</span>
                    </div>

                    <Link to="/my-courses" className="mt-6 text-xs text-blue-600 font-semibold flex items-center gap-1 hover:underline">
                      Tiếp tục học tập <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>

                {/* Giảng viên Studio Card (nếu là instructor hoặc admin) */}
                {(userData?.role === 'instructor' || userData?.role === 'admin' || (userData?.role as string) === 'super_admin') && (
                  <div className="bg-gradient-to-r from-blue-900 to-slate-900 text-white rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row items-center justify-between gap-6 shadow-md">
                    <div className="space-y-1 text-center sm:text-left">
                      <span className="text-xs text-blue-400 font-semibold uppercase tracking-wider">Instructor Hub</span>
                      <h4 className="text-lg font-bold text-white">Bạn đang quản lý {stats.createdCoursesCount} khóa học trên hệ thống</h4>
                      <p className="text-xs text-slate-300 max-w-xl">
                        Truy cập Studio Giảng viên để tiếp tục soạn thảo bài giảng, theo dõi số lượng học viên và quản lý yêu cầu rút tiền doanh thu.
                      </p>
                    </div>

                    <Link to="/instructor/courses" className="shrink-0">
                      <Button className="bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs sm:text-sm h-11 px-6 shadow-lg shadow-blue-600/20">
                        Vào Studio Giảng viên
                      </Button>
                    </Link>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
