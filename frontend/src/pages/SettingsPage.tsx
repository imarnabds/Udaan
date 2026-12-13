import { Lock } from 'lucide-react';
import { ChangePasswordForm } from '@/components/ChangePasswordForm';
import { PageHeader } from '@/components/PageHeader';
import { ActiveStatusBadge } from '@/components/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { formatDate } from '@/utils/format';

export function SettingsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  return (
    <>
      <PageHeader
        title={isAdmin ? 'Account Settings' : 'My Profile & Preferences'}
        description="Manage your verified identity and account security credentials."
        breadcrumbs={[
          { label: isAdmin ? 'Admin' : 'Dashboard', href: isAdmin ? '/admin' : '/dashboard' },
          { label: isAdmin ? 'Settings' : 'Profile' },
        ]}
      />

      {/* Account Identity & Password Security */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Verified Identity</CardTitle>
            <CardDescription>Session identity provisioned in MongoDB</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <span className="text-xs text-muted-foreground">Full Name</span>
              <span className="font-medium text-foreground">{user?.name}</span>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <span className="text-xs text-muted-foreground">Username</span>
              <span className="font-mono text-xs text-foreground">@{user?.username}</span>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <span className="text-xs text-muted-foreground">Email</span>
              <span className="text-muted-foreground">{user?.email ?? 'Not provided'}</span>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <span className="text-xs text-muted-foreground">Role</span>
              <Badge variant={isAdmin ? 'primary' : 'default'}>{user?.role}</Badge>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <span className="text-xs text-muted-foreground">Account Status</span>
              <ActiveStatusBadge isActive={Boolean(user?.isActive)} />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Member Since</span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {formatDate(user?.createdAt)}
              </span>
            </div>

            {isAdmin ? (
              <div className="mt-4 rounded-md border border-border bg-subtle/55 p-3.5 text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Lock className="h-4 w-4 text-[var(--status-success)]" />
                  Security Posture Active
                </div>
                <ul className="mt-2 list-disc space-y-1 pl-4">
                  <li>AES-256-GCM encryption enforced on PAN &amp; UPI IDs</li>
                  <li>Argon2id credential hashing &amp; HttpOnly session cookies</li>
                  <li>CSRF protection, Helmet headers, and login rate limiting active</li>
                </ul>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Password &amp; Session Security</CardTitle>
            <CardDescription>
              Updating your password automatically invalidates all other active sessions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
