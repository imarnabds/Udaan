import { KeyRound, LogOut } from 'lucide-react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ChangePasswordForm } from '@/components/ChangePasswordForm';
import { ThemeToggle } from '@/components/ThemeToggle';
import { UdaanLogo } from '@/components/UdaanLogo';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';

export function ChangePasswordPage() {
  const { user, isLoading, logout } = useAuth();
  const navigate = useNavigate();

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background text-sm text-muted-foreground">
        <UdaanLogo variant="icon" onDark={false} size="lg" />
        <span className="text-xs font-medium tracking-wide">Verifying Udaan session...</span>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const handleSuccess = () => {
    navigate(user.role === 'ADMIN' ? '/admin' : '/dashboard', { replace: true });
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12 text-foreground">
      <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-surface shadow-elevated">
        <div className="flex items-center justify-between border-b border-sidebar-border bg-sidebar px-6 py-5 text-sidebar-foreground">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-gold">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-sidebar-foreground">
                Password Update Required
              </h1>
              <p className="text-xs text-sidebar-muted">
                Udaan &middot; @{user.username}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleLogout}
            className="text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground"
          >
            <LogOut className="h-3.5 w-3.5" />
            Logout
          </Button>
        </div>

        <div className="p-6">
          <div className="mb-5 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--status-warning-fg)]">
            For account security, you must replace your temporary password before accessing the
            Udaan workspace.
          </div>

          <ChangePasswordForm onSuccess={handleSuccess} />
        </div>
      </div>
    </div>
  );
}
