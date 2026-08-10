/**
 * frontend/src/pages/VerifyEmail.tsx
 *
 * Trang Xác thực Email bằng mã OTP 6 chữ số tinh gọn, sạch sẽ
 */

import { useState, useRef, useEffect } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { BookOpen, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { authService } from '@/services/auth.service';
import { parseErrorMessage } from '@/services/api';
import { toast } from '@/store/toast.store';

export function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const emailParam = searchParams.get('email') || '';

  const [email, setEmail] = useState(emailParam);
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [resendCooldown, setResendCooldown] = useState(60);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Đếm ngược gửi lại mã
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [resendCooldown]);

  // Focus ô đầu tiên khi mở trang
  useEffect(() => {
    if (inputRefs.current[0]) {
      inputRefs.current[0].focus();
    }
  }, []);

  const verifyMutation = useMutation({
    mutationFn: (otpCode: string) => {
      return authService.verifyEmail({ email, otp: otpCode });
    },
    onSuccess: (data) => {
      toast.success(data.message || 'Xác thực email thành công! Bạn có thể đăng nhập ngay.');
      navigate('/login');
    },
    onError: (error: any) => {
      const msg = parseErrorMessage(error) || 'Mã xác thực không hợp lệ hoặc đã hết hạn.';
      toast.error(msg);
    }
  });

  const resendMutation = useMutation({
    mutationFn: () => {
      return authService.resendVerificationOtp({ email });
    },
    onSuccess: (data) => {
      toast.success(data.message || 'Đã gửi lại mã xác thực OTP vào email.');
      setResendCooldown(60);
      setOtp(['', '', '', '', '', '']);
      if (inputRefs.current[0]) inputRefs.current[0].focus();
    },
    onError: (error: any) => {
      const msg = parseErrorMessage(error) || 'Gửi lại mã OTP thất bại.';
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      toast.warning('Vui lòng nhập địa chỉ email.');
      return;
    }
    if (fullOtpString.length < 6) {
      toast.warning('Vui lòng nhập đủ 6 chữ số mã OTP.');
      return;
    }
    verifyMutation.mutate(fullOtpString);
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
            Xác thực Email
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Nhập mã OTP 6 số đã được gửi đến: <strong className="text-slate-800">{email || 'email của bạn'}</strong>
          </p>
        </div>

        {/* Card Container */}
        <div className="bg-white border border-slate-200/90 py-8 px-6 sm:px-8 rounded-2xl shadow-xs space-y-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            
            {/* Email Edit if empty */}
            {!emailParam && (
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
            )}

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

            {/* Submit Button */}
            <Button
              type="submit"
              disabled={verifyMutation.isPending || fullOtpString.length < 6}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-10 text-xs shadow-xs transition-colors mt-2"
            >
              {verifyMutation.isPending ? 'Đang xác thực...' : 'Xác thực tài khoản'}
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
                  onClick={() => resendMutation.mutate()}
                  disabled={resendMutation.isPending}
                  className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-700"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {resendMutation.isPending ? 'Đang gửi...' : 'Gửi lại mã'}
                </button>
              )}
            </div>

            {/* Back to Login */}
            <div className="mt-4 pt-4 border-t border-slate-100 text-center">
              <Link to="/login" className="text-xs text-slate-500 hover:text-slate-800">
                ← Quay lại Đăng nhập
              </Link>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
