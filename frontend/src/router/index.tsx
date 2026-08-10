/**
 * frontend/src/router/index.tsx
 *
 * Centralized route configuration for the LMS.
 * Routes are organized by role: public, student, instructor, admin.
 *
 * Route Protection:
 * - Public routes: accessible without login
 * - Protected routes: require authentication (PrivateRoute)
 * - Role routes: require specific role (RoleRoute)
 *
 * Lazy loading: Each page is loaded lazily using React.lazy()
 * → Reduces initial bundle size (code splitting)
 * → Each route's code is only downloaded when the user visits it
 */

import { Routes, Route, Navigate } from 'react-router-dom';
import { Suspense, lazy } from 'react';

// Lazy-loaded pages (code splitting)
const LoginPage = lazy(() => import('@/pages/auth/LoginPage'));
const RegisterPage = lazy(() => import('@/pages/auth/RegisterPage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));

// Loading fallback
const PageLoader = () => (
  <div className="flex items-center justify-center min-h-screen">
    <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
  </div>
);

export const AppRouter = () => {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        {/* Public routes */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />

        {/* Redirect root to login for now */}
        <Route path="/" element={<Navigate to="/login" replace />} />

        {/* 404 */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
};
