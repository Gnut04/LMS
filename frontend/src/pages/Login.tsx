/**
 * frontend/src/pages/Login.tsx
 *
 * Giao diện Đăng nhập tinh gọn (Basic 1-column card), sạch sẽ, trực quan
 */

import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Link, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { BookOpen, Eye, EyeOff } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { authService } from '@/services/auth.service';
import { parseErrorMessage } from '@/services/api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';

const loginSchema = z.object({
  email: z.string().email({ message: "Địa chỉ email không hợp lệ" }),
  password: z.string().min(6, { message: "Mật khẩu phải có tối thiểu 6 ký tự" }),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const { setAuth, isAuthenticated, isAuthInitializing, user } = useAuthStore();
  const [showPassword, setShowPassword] = useState(false);

  const rawRedirect = searchParams.get('redirect') || (location.state as any)?.from || '';
  const safeRedirect =
    typeof rawRedirect === 'string' &&
    rawRedirect.startsWith('/') &&
    !rawRedirect.startsWith('//') &&
    !rawRedirect.startsWith('/login') &&
    !rawRedirect.startsWith('/register')
      ? rawRedirect
      : '';

  useEffect(() => {
    if (isAuthInitializing || !isAuthenticated) return;
    if (safeRedirect) {
      navigate(safeRedirect, { replace: true });
    } else if (user?.role === 'admin' || (user?.role as string) === 'super_admin') {
      navigate('/admin', { replace: true });
    } else if (user?.role === 'instructor') {
      navigate('/instructor/courses', { replace: true });
    } else {
      navigate('/', { replace: true });
    }
  }, [isAuthInitializing, isAuthenticated, user, safeRedirect, navigate]);

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const loginMutation = useMutation({
    mutationFn: (values: LoginFormValues) => {
      return authService.login(values);
    },
    onSuccess: (data) => {
      setAuth(data.user, data.accessToken);
      toast.success(`Đăng nhập thành công! Chào mừng ${data.user.name || 'bạn'} quay trở lại.`);
      
      if (safeRedirect) {
        navigate(safeRedirect, { replace: true });
      } else if (data.user.role === 'admin' || (data.user.role as string) === 'super_admin') {
        navigate('/admin');
      } else if (data.user.role === 'instructor') {
        navigate('/instructor/courses');
      } else {
        navigate('/');
      }
    },
    onError: (error: any, variables) => {
      const errCode = error?.code || error?.error?.code;
      const msg =
        parseErrorMessage(error) ||
        'Đăng nhập thất bại. Vui lòng kiểm tra lại email hoặc mật khẩu.';

      if (errCode === 'EMAIL_NOT_VERIFIED') {
        toast.warning(
          msg || 'Tài khoản chưa được xác thực email. Vui lòng nhập mã OTP để kích hoạt.'
        );
        navigate(`/verify-email?email=${encodeURIComponent(variables.email.trim())}`);
        return;
      }

      toast.error(msg);
    }
  });

  function onSubmit(values: LoginFormValues) {
    loginMutation.mutate(values);
  }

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
            Đăng nhập tài khoản
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Nhập thông tin tài khoản của bạn để tiếp tục
          </p>
        </div>

        {/* Card Form */}
        <div className="bg-white border border-slate-200/90 py-8 px-6 sm:px-8 rounded-2xl shadow-xs">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              
              {/* Email */}
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-semibold text-slate-700">Email</FormLabel>
                    <FormControl>
                      <Input 
                        type="email" 
                        placeholder="tenban@example.com" 
                        {...field} 
                        className="bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-xl h-10 text-xs focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                      />
                    </FormControl>
                    <FormMessage className="text-[11px] text-rose-600" />
                  </FormItem>
                )}
              />

              {/* Password */}
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between">
                      <FormLabel className="text-xs font-semibold text-slate-700">Mật khẩu</FormLabel>
                      <Link 
                        to="/forgot-password" 
                        className="text-[11px] text-blue-600 hover:text-blue-700 font-medium"
                      >
                        Quên mật khẩu?
                      </Link>
                    </div>
                    <div className="relative">
                      <FormControl>
                        <Input 
                          type={showPassword ? 'text' : 'password'} 
                          placeholder="Nhập mật khẩu" 
                          {...field} 
                          className="bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-xl h-10 pr-10 text-xs focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                        />
                      </FormControl>
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <FormMessage className="text-[11px] text-rose-600" />
                  </FormItem>
                )}
              />

              {/* Submit Button */}
              <Button
                type="submit"
                disabled={loginMutation.isPending}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-10 text-xs shadow-xs transition-colors mt-2"
              >
                {loginMutation.isPending ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </Button>
            </form>
          </Form>

          {/* Footer Link */}
          <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-500">
            Chưa có tài khoản?{' '}
            <Link to="/register" className="font-semibold text-blue-600 hover:text-blue-700">
              Đăng ký ngay
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
