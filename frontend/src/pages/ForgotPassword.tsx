/**
 * frontend/src/pages/ForgotPassword.tsx
 *
 * Trang Khôi phục Mật khẩu 2 bước tinh gọn (Basic 1-column card):
 * - Bước 1: Nhập email nhận mã OTP
 * - Bước 2: Nhập OTP + Thiết lập mật khẩu mới
 */

import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { BookOpen, Eye, EyeOff, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { authService } from '@/services/auth.service';
import { parseErrorMessage } from '@/services/api';
import { isValidPasswordPolicy, PASSWORD_POLICY_MESSAGE } from '@/lib/passwordPolicy';
import { toast } from '@/store/toast.store';

export function ForgotPassword() {
  const navigate = useNavigate();
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(60);

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Đếm ngược gửi lại mã ở bước 2
  useEffect(() => {
    if (step === 2 && resendCooldown > 0) {
      const timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [step, resendCooldown]);

  // Mutation Bước 1: Gửi yêu cầu OTP
  const forgotMutation = useMutation({
    mutationFn: () => authService.forgotPassword({ email }),
    onSuccess: (data) => {
      toast.success(data.message || 'Mã xác thực OTP đã được gửi đến email của bạn.');
      setStep(2);
      setResendCooldown(60);
    },
    onError: (error: any) => {
      const msg = parseErrorMessage(error) || 'Không tìm thấy tài khoản với email này.';
      toast.error(msg);
    }
  });

  // Mutation Bước 2: Đặt lại mật khẩu
  const resetMutation = useMutation({
    mutationFn: (otpCode: string) => {
      return authService.resetPassword({ email, otp: otpCode, newPassword });
    },
    onSuccess: (data) => {
      toast.success(data.message || 'Đặt lại mật khẩu thành công! Vui lòng đăng nhập.');
      navigate('/login');
    },
    onError: (error: any) => {
      const msg = parseErrorMessage(error) || 'Mã OTP không hợp lệ hoặc đã hết hạn.';
      toast.error(msg);
    }
  });

  const handleOtpChange = (index: number, value: string) => {
    const cleanValue = value.replace(/\D/g, '');
    if (cleanValue.length > 1) {
      const chars = cleanValue.slice(0, 6).split('');
      const newOtp = [...otp];
      chars.forEach((c, i) => {
        if (index + i < 6) newOtp[index + i] = c;
      });
      setOtp(newOtp);
      const nextIndex = Math.min(index + chars.length, 5);
      inputRefs.current[nextIndex]?.focus();
      return;
    }

    const newOtp = [...otp];
    newOtp[index] = cleanValue;
    setOtp(newOtp);

    if (cleanValue && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (pastedData) {
      const newOtp = pastedData.split('').concat(Array(6).fill('')).slice(0, 6);
      setOtp(newOtp);
      const focusIndex = Math.min(pastedData.length, 5);
      inputRefs.current[focusIndex]?.focus();
    }
  };

  const fullOtpString = otp.join('');

  const handleStep1Submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !email.includes('@')) {
      toast.warning('Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }
    forgotMutation.mutate();
  };

  const handleStep2Submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (fullOtpString.length < 6) {
      toast.warning('Vui lòng nhập đủ 6 chữ số mã OTP.');
      return;
    }
    if (!isValidPasswordPolicy(newPassword)) {
      toast.warning(PASSWORD_POLICY_MESSAGE);
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.warning('Mật khẩu xác nhận không trùng khớp.');
      return;
    }
    resetMutation.mutate(fullOtpString);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 font-sans text-slate-800">
      <div className="sm:mx-auto sm:w-full sm:max-w-md space-y-6">
        
        {/* Brand Header */}
        <div className="text-center">
          <Link to="/" className="inline-flex items-center gap-2 text-slate-900 font-extrabold text-2xl tracking-tight">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-xs">
              <BookOpen className="w-5 h-5" />
            </div>
            <span>LMS Platform</span>
          </Link>
          <h1 className="mt-5 text-2xl font-bold text-slate-900 tracking-tight">
            {step === 1 ? 'Khôi phục Mật khẩu' : 'Đặt lại Mật khẩu Mới'}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {step === 1 
              ? 'Nhập email của bạn để nhận mã xác thực đặt lại mật khẩu'
              : `Mã OTP đã được gửi đến: ${email}`}
          </p>
        </div>

        {/* Card Form */}
        <div className="bg-white border border-slate-200/90 py-8 px-6 sm:px-8 rounded-2xl shadow-xs space-y-4">
          
          {step === 1 ? (
            /* Bước 1: Nhập email */
            <form onSubmit={handleStep1Submit} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Địa chỉ Email</label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tenban@example.com"
                  className="bg-white border-slate-200 text-slate-900 rounded-xl h-10 text-xs focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                  required
                />
              </div>

              <Button
                type="submit"
                disabled={forgotMutation.isPending || !email}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-10 text-xs shadow-xs transition-colors mt-2"
              >
                {forgotMutation.isPending ? 'Đang gửi mã OTP...' : 'Gửi mã xác nhận'}
              </Button>

              <div className="pt-4 border-t border-slate-100 text-center">
                <Link to="/login" className="text-xs text-slate-500 hover:text-slate-800">
                  ← Quay lại Đăng nhập
                </Link>
              </div>
            </form>
          ) : (
            /* Bước 2: Nhập OTP & Đặt mật khẩu mới */
            <form onSubmit={handleStep2Submit} className="space-y-4">
              
              {/* 6-box OTP Input */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-700 block text-center">
                  Mã xác nhận (6 số)
                </label>
                <div className="flex justify-center gap-2" onPaste={handlePaste}>
                  {otp.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => { inputRefs.current[idx] = el; }}
                      type="text"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handleOtpChange(idx, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(idx, e)}
                      className="w-11 h-12 text-center text-lg font-bold bg-slate-50 border border-slate-200 focus:border-blue-600 focus:bg-white text-slate-900 rounded-xl outline-hidden transition-all"
                    />
                  ))}
                </div>
              </div>

              {/* New Password */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Mật khẩu mới</label>
                <div className="relative">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Ít nhất 6 ký tự, gồm chữ và số"
                    className="bg-white border-slate-200 text-slate-900 rounded-xl h-10 pr-10 text-xs focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Confirm New Password */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Xác nhận mật khẩu mới</label>
                <div className="relative">
                  <Input
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu mới"
                    className="bg-white border-slate-200 text-slate-900 rounded-xl h-10 pr-10 text-xs focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Submit Reset Button */}
              <Button
                type="submit"
                disabled={resetMutation.isPending || fullOtpString.length < 6 || !newPassword || !confirmPassword}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-10 text-xs shadow-xs transition-colors mt-2"
              >
                {resetMutation.isPending ? 'Đang cập nhật...' : 'Đổi mật khẩu & Đăng nhập'}
              </Button>

              {/* Resend OTP */}
              <div className="pt-2 text-center text-xs text-slate-500 space-y-1">
                <p>Chưa nhận được mã OTP?</p>
                {resendCooldown > 0 ? (
                  <p className="text-slate-400">
                    Gửi lại sau <strong className="text-blue-600">{resendCooldown}s</strong>
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => forgotMutation.mutate()}
                    disabled={forgotMutation.isPending}
                    className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-700"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Gửi lại mã mới
                  </button>
                )}
              </div>

              {/* Back options */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <button
                  type="button"
                  onClick={() => { setStep(1); setOtp(['', '', '', '', '', '']); }}
                  className="hover:text-slate-800"
                >
                  ← Đổi email
                </button>
                <Link to="/login" className="hover:text-slate-800">
                  Về Đăng nhập
                </Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
