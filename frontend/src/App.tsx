import { lazy, Suspense, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AppLayout } from '@/components/AppLayout';
import { HomeRedirect, ProtectedRoute } from '@/components/RouteGuards';
import { AuthProvider } from '@/context/AuthContext';
import { SocketProvider } from '@/context/SocketContext';
import { ThemeProvider, useTheme } from '@/context/ThemeContext';
import { getPageVariants } from '@/lib/motion';

const AdminAllotmentPage = lazy(() =>
  import('@/pages/admin/AdminAllotmentPage').then((m) => ({ default: m.AdminAllotmentPage })),
);
const AdminApplicationsPage = lazy(() =>
  import('@/pages/admin/AdminApplicationsPage').then((m) => ({ default: m.AdminApplicationsPage })),
);
const AdminAuditLogsPage = lazy(() =>
  import('@/pages/admin/AdminAuditLogsPage').then((m) => ({ default: m.AdminAuditLogsPage })),
);
const AdminIposPage = lazy(() =>
  import('@/pages/admin/AdminIposPage').then((m) => ({ default: m.AdminIposPage })),
);
const AdminOverviewPage = lazy(() =>
  import('@/pages/admin/AdminOverviewPage').then((m) => ({ default: m.AdminOverviewPage })),
);
const AdminRequestsPage = lazy(() =>
  import('@/pages/admin/AdminRequestsPage').then((m) => ({ default: m.AdminRequestsPage })),
);
const AdminUsersPage = lazy(() =>
  import('@/pages/admin/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage })),
);
const ChangePasswordPage = lazy(() =>
  import('@/pages/auth/ChangePasswordPage').then((m) => ({ default: m.ChangePasswordPage })),
);
const LoginPage = lazy(() =>
  import('@/pages/auth/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const UserAvailableIposPage = lazy(() =>
  import('@/pages/user/UserAvailableIposPage').then((m) => ({ default: m.UserAvailableIposPage })),
);
const UserDashboardPage = lazy(() =>
  import('@/pages/user/UserDashboardPage').then((m) => ({ default: m.UserDashboardPage })),
);
const UserMyApplicationsPage = lazy(() =>
  import('@/pages/user/UserMyApplicationsPage').then((m) => ({
    default: m.UserMyApplicationsPage,
  })),
);
const UserMyRequestsPage = lazy(() =>
  import('@/pages/user/UserMyRequestsPage').then((m) => ({ default: m.UserMyRequestsPage })),
);
const UserNotificationsPage = lazy(() =>
  import('@/pages/user/UserNotificationsPage').then((m) => ({ default: m.UserNotificationsPage })),
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[240px] items-center justify-center text-xs text-muted-foreground">
      Loading workspace...
    </div>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 10_000,
      refetchOnWindowFocus: true,
    },
  },
});

function StandalonePageMotion({ children }: { children: ReactNode }) {
  const location = useLocation();
  const prefersReduced = useReducedMotion();
  const variants = getPageVariants(prefersReduced);

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={location.pathname}
        variants={variants}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      position="top-right"
      theme={resolvedTheme}
      richColors
      closeButton
      toastOptions={{
        classNames: {
          toast: 'border border-border bg-surface text-foreground shadow-elevated',
        },
      }}
    />
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MotionConfig reducedMotion="user">
          <AuthProvider>
            <SocketProvider>
              <BrowserRouter>
                <Suspense fallback={<RouteLoadingFallback />}>
                  <Routes>
                    <Route path="/" element={<HomeRedirect />} />
                    <Route
                      path="/login"
                      element={
                        <StandalonePageMotion>
                          <LoginPage />
                        </StandalonePageMotion>
                      }
                    />
                    <Route
                      path="/change-password"
                      element={
                        <StandalonePageMotion>
                          <ChangePasswordPage />
                        </StandalonePageMotion>
                      }
                    />

                    {/* Persistent Admin Layout Shell */}
                    <Route
                      element={
                        <ProtectedRoute allowedRole="ADMIN">
                          <AppLayout />
                        </ProtectedRoute>
                      }
                    >
                      <Route path="/admin" element={<AdminOverviewPage />} />
                      <Route path="/admin/users" element={<AdminUsersPage />} />
                      <Route path="/admin/ipos" element={<AdminIposPage />} />
                      <Route path="/admin/requests" element={<AdminRequestsPage />} />
                      <Route path="/admin/applications" element={<AdminApplicationsPage />} />
                      <Route path="/admin/allotment" element={<AdminAllotmentPage />} />
                      <Route path="/admin/audit-logs" element={<AdminAuditLogsPage />} />
                      <Route path="/admin/settings" element={<SettingsPage />} />
                    </Route>

                    {/* Persistent Regular User Layout Shell */}
                    <Route
                      element={
                        <ProtectedRoute allowedRole="USER">
                          <AppLayout />
                        </ProtectedRoute>
                      }
                    >
                      <Route path="/dashboard" element={<UserDashboardPage />} />
                      <Route path="/available-ipos" element={<UserAvailableIposPage />} />
                      <Route path="/my-requests" element={<UserMyRequestsPage />} />
                      <Route path="/my-applications" element={<UserMyApplicationsPage />} />
                      <Route path="/notifications" element={<UserNotificationsPage />} />
                      <Route path="/profile" element={<SettingsPage />} />
                      <Route path="/settings" element={<SettingsPage />} />
                    </Route>

                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
              </BrowserRouter>
              <ThemedToaster />
            </SocketProvider>
          </AuthProvider>
        </MotionConfig>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
