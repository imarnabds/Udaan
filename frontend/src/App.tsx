import type { ReactNode } from 'react';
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
import { AdminAllotmentPage } from '@/pages/admin/AdminAllotmentPage';
import { AdminApplicationsPage } from '@/pages/admin/AdminApplicationsPage';
import { AdminAuditLogsPage } from '@/pages/admin/AdminAuditLogsPage';
import { AdminIposPage } from '@/pages/admin/AdminIposPage';
import { AdminOverviewPage } from '@/pages/admin/AdminOverviewPage';
import { AdminRequestsPage } from '@/pages/admin/AdminRequestsPage';
import { AdminUsersPage } from '@/pages/admin/AdminUsersPage';
import { ChangePasswordPage } from '@/pages/auth/ChangePasswordPage';
import { LoginPage } from '@/pages/auth/LoginPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { UserAvailableIposPage } from '@/pages/user/UserAvailableIposPage';
import { UserDashboardPage } from '@/pages/user/UserDashboardPage';
import { UserMyApplicationsPage } from '@/pages/user/UserMyApplicationsPage';
import { UserMyRequestsPage } from '@/pages/user/UserMyRequestsPage';
import { UserNotificationsPage } from '@/pages/user/UserNotificationsPage';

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
