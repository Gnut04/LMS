import { Suspense, lazy } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { queryClient } from './lib/queryClient';
import { AuthSync } from './components/AuthSync';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { VerifyEmail } from './pages/VerifyEmail';
import { ForgotPassword } from './pages/ForgotPassword';
import { ToastContainer } from './components/ui/ToastContainer';

const Explore = lazy(() => import('./pages/Explore').then((m) => ({ default: m.Explore })));
const CourseDetail = lazy(() => import('./pages/CourseDetail').then((m) => ({ default: m.CourseDetail })));
const CoursePlayer = lazy(() => import('./pages/CoursePlayer').then((m) => ({ default: m.CoursePlayer })));
const MyCourses = lazy(() => import('./pages/MyCourses').then((m) => ({ default: m.MyCourses })));
const MyOrders = lazy(() => import('./pages/MyOrders').then((m) => ({ default: m.MyOrders })));
const Cart = lazy(() => import('./pages/Cart').then((m) => ({ default: m.Cart })));
const Notifications = lazy(() => import('./pages/Notifications').then((m) => ({ default: m.Notifications })));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const ProfileSettings = lazy(() => import('./pages/ProfileSettings').then((m) => ({ default: m.ProfileSettings })));
const PublicProfile = lazy(() => import('./pages/PublicProfile').then((m) => ({ default: m.PublicProfile })));
const MomoPaymentReturn = lazy(() => import('./pages/MomoPaymentReturn').then((m) => ({ default: m.MomoPaymentReturn })));
const VnpayPaymentReturn = lazy(() => import('./pages/VnpayPaymentReturn').then((m) => ({ default: m.VnpayPaymentReturn })));
const VietqrCheckout = lazy(() => import('./pages/VietqrCheckout').then((m) => ({ default: m.VietqrCheckout })));
const InstructorGuard = lazy(() => import('./components/InstructorGuard').then((m) => ({ default: m.InstructorGuard })));
const InstructorDashboard = lazy(() => import('./pages/instructor/InstructorDashboard').then((m) => ({ default: m.InstructorDashboard })));
const CourseEditor = lazy(() => import('./pages/instructor/CourseEditor').then((m) => ({ default: m.CourseEditor })));
const InstructorRevenue = lazy(() => import('./pages/instructor/InstructorRevenue').then((m) => ({ default: m.InstructorRevenue })));
const InstructorQA = lazy(() => import('./pages/instructor/InstructorQA').then((m) => ({ default: m.InstructorQA })));
const InstructorReviews = lazy(() => import('./pages/instructor/InstructorReviews').then((m) => ({ default: m.InstructorReviews })));
const InstructorCoupons = lazy(() => import('./pages/instructor/InstructorCoupons').then((m) => ({ default: m.InstructorCoupons })));
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminCourses = lazy(() => import('./pages/admin/AdminCourses').then((m) => ({ default: m.AdminCourses })));
const AdminPayouts = lazy(() => import('./pages/admin/AdminPayouts').then((m) => ({ default: m.AdminPayouts })));
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers').then((m) => ({ default: m.AdminUsers })));
const AdminCategories = lazy(() => import('./pages/admin/AdminCategories').then((m) => ({ default: m.AdminCategories })));
const AdminInstructorRequests = lazy(() => import('./pages/admin/AdminInstructorRequests').then((m) => ({ default: m.AdminInstructorRequests })));
const AdminOrders = lazy(() => import('./pages/admin/AdminOrders').then((m) => ({ default: m.AdminOrders })));
const AdminAuditLogs = lazy(() => import('./pages/admin/AdminAuditLogs').then((m) => ({ default: m.AdminAuditLogs })));

function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
    </div>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ErrorBoundary>
          <AuthSync />
          <ToastContainer />
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/explore" element={<Explore />} />
              <Route path="/my-courses" element={<MyCourses />} />
              <Route path="/my-orders" element={<MyOrders />} />
              <Route path="/cart" element={<Cart />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/profile" element={<ProfileSettings />} />
              <Route path="/settings" element={<ProfileSettings />} />
              <Route path="/user/:id" element={<PublicProfile />} />
              <Route path="/instructors/:id" element={<PublicProfile />} />
              <Route path="/courses/:slug" element={<CourseDetail />} />
              <Route path="/courses/:slug/learn" element={<CoursePlayer />} />

              {/* Auth Routes */}
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/verify-email" element={<VerifyEmail />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ForgotPassword />} />

              {/* Payment Gateway Routes */}
              <Route path="/payment/momo-return" element={<MomoPaymentReturn />} />
              <Route path="/payment/vnpay-return" element={<VnpayPaymentReturn />} />
              <Route path="/payment/vietqr/:orderId" element={<VietqrCheckout />} />

              {/* Instructor Studio Routes (Protected by InstructorGuard) */}
              <Route path="/instructor" element={<InstructorGuard />}>
                <Route index element={<Navigate to="courses" replace />} />
                <Route path="courses" element={<InstructorDashboard />} />
                <Route path="courses/new" element={<CourseEditor />} />
                <Route path="courses/:id/edit" element={<CourseEditor />} />
                <Route path="coupons" element={<InstructorCoupons />} />
                <Route path="qa" element={<InstructorQA />} />
                <Route path="reviews" element={<InstructorReviews />} />
                <Route path="revenue" element={<InstructorRevenue />} />
              </Route>

              {/* Admin Portal Routes */}
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<AdminDashboard />} />
                <Route path="courses" element={<AdminCourses />} />
                <Route path="orders" element={<AdminOrders />} />
                <Route path="payouts" element={<AdminPayouts />} />
                <Route path="users" element={<AdminUsers />} />
                <Route path="categories" element={<AdminCategories />} />
                <Route path="instructor-requests" element={<AdminInstructorRequests />} />
                <Route path="audit-logs" element={<AdminAuditLogs />} />
              </Route>

              {/* Fallback 404 Route */}
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
