import type { ReactNode } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { UdaanLogo } from '@/components/UdaanLogo';
import { useAuth } from '@/context/AuthContext';
import type { UserRole } from '@/types';

function SessionGateScreen({ message }: { message: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background text-sm text-muted-foreground">
      <UdaanLogo variant="icon" onDark={false} size="lg" />
      <span className="text-xs font-medium tracking-wide">{message}</span>
    </div>
  );
}

export function ProtectedRoute({
  children,
  allowedRole,
}: {
  children?: ReactNode;
  allowedRole?: UserRole;
}) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <SessionGateScreen message="Verifying Udaan session..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }

  if (allowedRole && user.role !== allowedRole) {
    return <Navigate to={user.role === 'ADMIN' ? '/admin' : '/dashboard'} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}

export function HomeRedirect() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <SessionGateScreen message="Loading Udaan | Investor Workspace..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }

  return <Navigate to={user.role === 'ADMIN' ? '/admin' : '/dashboard'} replace />;
}
