import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { queryClient } from './lib/queryClient';
import { AuthSync } from './components/AuthSync';
import { Home } from './pages/Home';
import { Explore } from './pages/Explore';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { VerifyEmail } from './pages/VerifyEmail';
import { ForgotPassword } from './pages/ForgotPassword';
import { MomoPaymentReturn } from './pages/MomoPaymentReturn';
import { VnpayPaymentReturn } from './pages/VnpayPaymentReturn';
import { VietqrCheckout } from './pages/VietqrCheckout';
import { CourseDetail } from './pages/CourseDetail';
import { CoursePlayer } from './pages/CoursePlayer';
import { MyCourses } from './pages/MyCourses';
import { InstructorDashboard } from './pages/instructor/InstructorDashboard';
import { CourseEditor } from './pages/instructor/CourseEditor';
import { InstructorRevenue } from './pages/instructor/InstructorRevenue';
import { InstructorGuard } from './components/InstructorGuard';
import { AdminLayout } from './pages/admin/AdminLayout';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AdminCourses } from './pages/admin/AdminCourses';
import { AdminPayouts } from './pages/admin/AdminPayouts';
import { AdminUsers } from './pages/admin/AdminUsers';
import { AdminCategories } from './pages/admin/AdminCategories';
import { AdminInstructorRequests } from './pages/admin/AdminInstructorRequests';
import { ProfileSettings } from './pages/ProfileSettings';
import { PublicProfile } from './pages/PublicProfile';
import { ToastContainer } from './components/ui/ToastContainer';

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthSync />
        <ToastContainer />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/explore" element={<Explore />} />
          <Route path="/my-courses" element={<MyCourses />} />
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
            <Route path="courses" element={<InstructorDashboard />} />
            <Route path="courses/new" element={<CourseEditor />} />
            <Route path="courses/:id/edit" element={<CourseEditor />} />
            <Route path="revenue" element={<InstructorRevenue />} />
          </Route>

          {/* Admin Portal Routes */}
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminDashboard />} />
            <Route path="courses" element={<AdminCourses />} />
            <Route path="payouts" element={<AdminPayouts />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="categories" element={<AdminCategories />} />
            <Route path="instructor-requests" element={<AdminInstructorRequests />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
