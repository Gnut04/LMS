/**
 * frontend/src/pages/Register.tsx
 *
 * Giao diện Đăng ký tinh gọn (Basic 1-column card), sạch sẽ, trực quan
 * với bộ chọn vai trò Học viên / Giảng viên.
 */

import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { BookOpen, Eye, EyeOff, GraduationCap, Presentation } from 'lucide-react';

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
import { isValidPasswordPolicy, PASSWORD_POLICY_MESSAGE } from '@/lib/passwordPolicy';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';

const registerSchema = z.object({
  role: z.enum(['student', 'instructor']),
  firstName: z.string().min(1, { message: "Vui lòng nhập họ & tên đệm" }),
  lastName: z.string().min(1, { message: "Vui lòng nhập tên" }),
  email: z.string().email({ message: "Địa chỉ email không hợp lệ" }),
  password: z.string().refine(isValidPasswordPolicy, { message: PASSWORD_POLICY_MESSAGE }),
  confirmPassword: z.string().min(6, { message: "Vui lòng nhập lại mật khẩu" }),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Mật khẩu xác nhận không khớp",
  path: ["confirmPassword"],
});

type RegisterFormValues = z.infer<typeof registerSchema>;

export function Register() {
  const navigate = useNavigate();
  const { isAuthenticated, isAuthInitializing, user } = useAuthStore();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  useEffect(() => {
    if (isAuthInitializing || !isAuthenticated) return;
    if (user?.role === 'admin' || (user?.role as string) === 'super_admin') {
      navigate('/admin', { replace: true });
    } else if (user?.role === 'instructor') {
      navigate('/instructor/courses', { replace: true });
    } else {
      navigate('/', { replace: true });
    }
  }, [isAuthInitializing, isAuthenticated, user, navigate]);

  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      role: 'student',
      firstName: '',
      lastName: '',
      email: '',
      password: '',
      confirmPassword: '',
    },
  });

  const selectedRole = form.watch('role');

  const registerMutation = useMutation({
    mutationFn: (values: RegisterFormValues) => {
      return authService.register({
        email: values.email,
        password: values.password,
        firstName: values.firstName,
        lastName: values.lastName,
        role: values.role,
      });
    },
    onSuccess: (_, variables) => {
      if (variables.role === 'instructor') {
        toast.success(
          "Đăng ký Giảng viên thành công! Yêu cầu của bạn đang chờ Ban Quản trị xét duyệt. Bạn sẽ nhận được email thông báo khi tài khoản được phê duyệt để sử dụng Instructor Studio tạo khóa học.",
          10000
        );
      } else {
        toast.success("Đăng ký thành công! Vui lòng nhập mã OTP đã gửi đến email của bạn.");
      }
      navigate(`/verify-email?email=${encodeURIComponent(variables.email)}`);
    },
    onError: (error: any) => {
      const msg = parseErrorMessage(error) || 'Đăng ký tài khoản thất bại. Vui lòng thử lại.';
      toast.error(msg);
    }
  });

  function onSubmit(values: RegisterFormValues) {
    registerMutation.mutate(values);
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
            Tạo tài khoản mới
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Điền thông tin bên dưới để bắt đầu sử dụng LMS
          </p>
        </div>

        {/* Card Form */}
        <div className="bg-white border border-slate-200/90 py-8 px-6 sm:px-8 rounded-2xl shadow-xs">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              
              {/* Role Selection Tabs */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">Vai trò của bạn</label>
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl border border-slate-200/60">
                  <button
                    type="button"
                    onClick={() => form.setValue('role', 'student')}
                    className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                      selectedRole === 'student'
                        ? 'bg-white text-blue-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <GraduationCap className="w-4 h-4" />
                    <span>Học viên</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => form.setValue('role', 'instructor')}
                    className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                      selectedRole === 'instructor'
                        ? 'bg-white text-blue-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Presentation className="w-4 h-4" />
                    <span>Giảng viên</span>
                  </button>
                </div>
                {selectedRole === 'instructor' && (
                  <p className="text-[11px] text-amber-700 bg-amber-50/80 border border-amber-200/70 rounded-lg p-2 leading-relaxed">
                    ⏳ Tài khoản Giảng viên sẽ cần Ban Quản trị phê duyệt (1-3 ngày làm việc) trước khi có thể vào Studio tạo khóa học.
                  </p>
                )}
              </div>

              {/* Name Fields (2 Columns) */}
              <div className="grid grid-cols-2 gap-3">
                <FormField
                  control={form.control}
                  name="firstName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700">Họ & Tên đệm</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="Nguyễn Văn" 
                          {...field} 
                          className="bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-xl h-10 text-xs focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                        />
                      </FormControl>
                      <FormMessage className="text-[11px] text-rose-600" />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="lastName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700">Tên</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="An" 
                          {...field} 
                          className="bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-xl h-10 text-xs focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                        />
                      </FormControl>
                      <FormMessage className="text-[11px] text-rose-600" />
                    </FormItem>
                  )}
                />
              </div>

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
                    <FormLabel className="text-xs font-semibold text-slate-700">Mật khẩu</FormLabel>
                    <div className="relative">
                      <FormControl>
                        <Input 
                          type={showPassword ? 'text' : 'password'} 
                          placeholder="Ít nhất 6 ký tự, gồm chữ và số" 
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

              {/* Confirm Password */}
              <FormField
                control={form.control}
                name="confirmPassword"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-semibold text-slate-700">Xác nhận mật khẩu</FormLabel>
                    <div className="relative">
                      <FormControl>
                        <Input 
                          type={showConfirmPassword ? 'text' : 'password'} 
                          placeholder="Nhập lại mật khẩu" 
                          {...field} 
                          className="bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-xl h-10 pr-10 text-xs focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                        />
                      </FormControl>
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <FormMessage className="text-[11px] text-rose-600" />
                  </FormItem>
                )}
              />

              {/* Submit Button */}
              <Button
                type="submit"
                disabled={registerMutation.isPending}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl h-10 text-xs shadow-xs transition-colors mt-2"
              >
                {registerMutation.isPending ? 'Đang tạo tài khoản...' : 'Đăng ký tài khoản'}
              </Button>
            </form>
          </Form>

          {/* Footer Link */}
          <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-500">
            Đã có tài khoản?{' '}
            <Link to="/login" className="font-semibold text-blue-600 hover:text-blue-700">
              Đăng nhập
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
