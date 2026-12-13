import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, Lock } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ThemeToggle } from '@/components/ThemeToggle';
import { UdaanLogo } from '@/components/UdaanLogo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/services/api';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { user, isLoading, login } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
  });

  if (!isLoading && user) {
    if (user.mustChangePassword) {
      return <Navigate to="/change-password" replace />;
    }
    return <Navigate to={user.role === 'ADMIN' ? '/admin' : '/dashboard'} replace />;
  }

  const onSubmit = async (values: LoginValues) => {
    setServerError(null);
    try {
      const authenticated = await login({
        username: values.username.trim().toLowerCase(),
        password: values.password,
      });

      if (authenticated.mustChangePassword) {
        navigate('/change-password', { replace: true });
        return;
      }

      navigate(authenticated.role === 'ADMIN' ? '/admin' : '/dashboard', { replace: true });
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'Unable to sign in. Please try again.';
      setServerError(message);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12 text-foreground">
      <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-surface shadow-elevated">
        <div className="border-b border-sidebar-border bg-sidebar px-6 py-6 text-sidebar-foreground">
          <div className="flex items-center justify-between gap-3">
            <UdaanLogo variant="wordmark" onDark tagline="Investor Workspace" size="lg" />
          </div>
          <h1 className="sr-only">Udaan | Investor Workspace</h1>
        </div>

        <div className="p-6 sm:p-7">
          <div className="mb-6">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              Sign in to Udaan
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Enter your assigned institutional credentials to access your ledger.
            </p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {serverError ? (
              <div
                role="alert"
                className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--status-danger-fg)]"
              >
                {serverError}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                type="text"
                autoComplete="username"
                placeholder="e.g. arnab"
                {...register('username')}
              />
              {errors.username ? (
                <p className="text-xs text-[var(--status-danger)]">{errors.username.message}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                {...register('password')}
              />
              {errors.password ? (
                <p className="text-xs text-[var(--status-danger)]">{errors.password.message}</p>
              ) : null}
            </div>

            <Button type="submit" className="mt-2 w-full" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {isSubmitting ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>

          <div className="mt-6 flex items-start gap-2 border-t border-border pt-4 text-[11px] leading-relaxed text-muted-foreground">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold" />
            <span>
              Accounts are provisioned exclusively by the Udaan administrator. Public registration
              is disabled.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
