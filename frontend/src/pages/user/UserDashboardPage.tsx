import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  Briefcase,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Eye,
  EyeOff,
  FileText,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { ApplicationStatusBadge, IpoStatusBadge } from '@/components/StatusBadge';
import { StatusDistributionChart } from '@/components/StatusDistributionChart';
import { TableSkeleton } from '@/components/TableSkeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';
import { ApiError } from '@/services/api';
import {
  fetchUserApplications,
  fetchUserApplicationSensitive,
  fetchUserAvailableIpos,
  fetchUserDashboard,
  fetchUserNotifications,
} from '@/services/userApi';
import { formatDateTime, formatIpoPrice } from '@/utils/format';

export function UserDashboardPage() {
  const { user } = useAuth();
  const [revealedMap, setRevealedMap] = useState<Record<string, { upiId: string }>>({});
  const [revealingId, setRevealingId] = useState<string | null>(null);

  const todayLabel = useMemo(
    () =>
      new Intl.DateTimeFormat('en-IN', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date()),
    [],
  );

  const dashboardQuery = useQuery({
    queryKey: ['user', 'dashboard'],
    queryFn: () => fetchUserDashboard(),
  });

  const availableIposQuery = useQuery({
    queryKey: ['user', 'available-ipos'],
    queryFn: fetchUserAvailableIpos,
  });

  const applicationsQuery = useQuery({
    queryKey: ['user', 'applications', 'dashboard-recent'],
    queryFn: () => fetchUserApplications({ page: 1, limit: 8 }),
  });

  const recentNotificationsQuery = useQuery({
    queryKey: ['user', 'notifications', 'dashboard-preview'],
    queryFn: () => fetchUserNotifications({ page: 1, limit: 4 }),
  });

  const allocationSegments = useMemo(
    () => [
      {
        key: 'applied',
        label: 'Applied',
        value: dashboardQuery.data?.stats.appliedCount ?? 0,
        color: 'var(--status-warning)',
      },
      {
        key: 'allotted',
        label: 'Allotted',
        value: dashboardQuery.data?.stats.allottedCount ?? 0,
        color: 'var(--status-success)',
      },
      {
        key: 'not-allotted',
        label: 'Not Allotted',
        value: dashboardQuery.data?.stats.notAllottedCount ?? 0,
        color: 'var(--status-danger)',
      },
    ],
    [dashboardQuery.data],
  );

  const toggleReveal = async (appId: string) => {
    if (revealedMap[appId]) {
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[appId];
        return next;
      });
      return;
    }

    setRevealingId(appId);
    try {
      const data = await fetchUserApplicationSensitive(appId);
      setRevealedMap((prev) => ({
        ...prev,
        [appId]: { upiId: data.upiId },
      }));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to reveal UPI details');
    } finally {
      setRevealingId(null);
    }
  };

  const publishedPreview = (availableIposQuery.data?.ipos ?? []).slice(0, 4);

  return (
    <>
      <PageHeader
        title={`${user?.name ?? 'User'}'s IPO Dashboard`}
        meta={todayLabel}
        description="Browse published IPO offerings, inspect issue pricing, and monitor real-time applicant outcomes."
        breadcrumbs={[{ label: 'Dashboard' }]}
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link to="/available-ipos">Browse Available IPOs</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/my-applications">My Applications</Link>
            </Button>
          </>
        }
      />

      {dashboardQuery.isError ? (
        <div className="mb-5">
          <ErrorState
            message={
              dashboardQuery.error instanceof Error
                ? dashboardQuery.error.message
                : 'Unable to load dashboard metrics.'
            }
            onRetry={() => void dashboardQuery.refetch()}
          />
        </div>
      ) : null}

      {/* Stat Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Applicants"
          value={dashboardQuery.isLoading ? '—' : (dashboardQuery.data?.stats.totalApplicants ?? 0)}
          sublabel="Across all your approved IPOs"
          icon={FileText}
          tone="primary"
        />
        <StatCard
          label="Applied"
          value={dashboardQuery.isLoading ? '—' : (dashboardQuery.data?.stats.appliedCount ?? 0)}
          icon={Clock}
          tone="warning"
        />
        <StatCard
          label="Allotted"
          value={dashboardQuery.isLoading ? '—' : (dashboardQuery.data?.stats.allottedCount ?? 0)}
          icon={CheckCircle2}
          tone="success"
        />
        <StatCard
          label="Not Allotted"
          value={
            dashboardQuery.isLoading ? '—' : (dashboardQuery.data?.stats.notAllottedCount ?? 0)
          }
          icon={XCircle}
          tone="danger"
        />
      </div>

      {/* Quick Navigation & Summaries */}
      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
        <Link
          to="/available-ipos"
          className="group flex items-center justify-between rounded-lg border border-border bg-surface px-4 py-3.5 shadow-card transition-all duration-200 hover:-translate-y-[1px] hover:border-[var(--accent-gold-border)] hover:shadow-elevated motion-reduce:hover:translate-y-0"
        >
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Published Offerings
            </div>
            <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
              {dashboardQuery.isLoading
                ? '—'
                : (dashboardQuery.data?.stats.publishedIposCount ?? 0)}{' '}
              <span className="text-xs font-normal text-muted-foreground">Available IPOs</span>
            </div>
          </div>
          <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[var(--accent-gold-soft)] text-gold transition-transform duration-200 group-hover:scale-105">
            <Briefcase className="h-4 w-4" />
          </span>
        </Link>

        <Link
          to="/my-requests"
          className="group flex items-center justify-between rounded-lg border border-border bg-surface px-4 py-3.5 shadow-card transition-all duration-200 hover:-translate-y-[1px] hover:border-[var(--accent-gold-border)] hover:shadow-elevated motion-reduce:hover:translate-y-0"
        >
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              IPO Requests
            </div>
            <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
              {dashboardQuery.isLoading
                ? '—'
                : (dashboardQuery.data?.stats.pendingRequestsCount ?? 0)}{' '}
              <span className="text-xs font-normal text-muted-foreground">
                Pending &middot; {dashboardQuery.data?.stats.approvedRequestsCount ?? 0} Approved
              </span>
            </div>
          </div>
          <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[var(--status-warning-bg)] text-[var(--status-warning)] transition-transform duration-200 group-hover:scale-105">
            <ClipboardList className="h-4 w-4" />
          </span>
        </Link>

        <Link
          to="/my-applications"
          className="group flex items-center justify-between rounded-lg border border-border bg-surface px-4 py-3.5 shadow-card transition-all duration-200 hover:-translate-y-[1px] hover:border-[var(--accent-gold-border)] hover:shadow-elevated motion-reduce:hover:translate-y-0"
        >
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Read-Only Ledger
            </div>
            <div className="mt-1 text-sm font-semibold text-gold">Open My Applications &rarr;</div>
          </div>
          <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[var(--status-success-bg)] text-[var(--status-success)] transition-transform duration-200 group-hover:scale-105">
            <ClipboardCheck className="h-4 w-4" />
          </span>
        </Link>
      </div>

      {/* Allocation Breakdown + Published IPO Pricing Summary + Recent Notifications */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6 space-y-6">
          <StatusDistributionChart
            title="Application Outcome Summary"
            subtitle="Distribution of your active account-holder applications"
            segments={allocationSegments}
            emptyText="Once approved IPO applicants are entered, outcome metrics will appear here."
          />

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Published IPO Offerings</CardTitle>
                <CardDescription>Current issue prices for live IPOs</CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link to="/available-ipos">Browse all</Link>
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {publishedPreview.length === 0 ? (
                <EmptyState
                  icon={Briefcase}
                  title="No published IPOs"
                  description="Published offerings and issue prices will appear here once released."
                />
              ) : (
                <div className="divide-y divide-border">
                  {publishedPreview.map((ipo) => (
                    <div
                      key={ipo.id}
                      className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-foreground">{ipo.ipoName}</div>
                        <div className="truncate text-muted-foreground">{ipo.companyName}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <span className="font-semibold tabular-nums text-gold">
                          {formatIpoPrice(ipo.ipoPrice)}
                        </span>
                        <IpoStatusBadge status={ipo.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="lg:col-span-6">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Notifications</CardTitle>
              <CardDescription>
                Live alerts for request approvals and allotment changes
              </CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/notifications">View all</Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {!recentNotificationsQuery.data || recentNotificationsQuery.data.items.length === 0 ? (
              <EmptyState
                icon={Bell}
                title="No recent alerts"
                description="Real-time updates from your administrator will appear here."
              />
            ) : (
              <div className="divide-y divide-border">
                {recentNotificationsQuery.data.items.map((item) => (
                  <div
                    key={item.id}
                    className={cn(
                      'flex items-start justify-between gap-3 px-5 py-3 text-xs',
                      !item.isRead && 'bg-[var(--accent-gold-soft)]',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {!item.isRead ? <Badge variant="primary">Unread</Badge> : null}
                        <span className="text-[11px] font-medium text-muted-foreground">
                          {item.type}
                        </span>
                      </div>
                      <p className="mt-1 text-foreground">{item.message}</p>
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                      {formatDateTime(item.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Applications */}
      <Card className="mt-6">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Recent IPO Applications</CardTitle>
            <CardDescription>
              Read-only applicant records entered by your administrator
            </CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link to="/my-applications">View all</Link>
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {applicationsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                message={
                  applicationsQuery.error instanceof Error
                    ? applicationsQuery.error.message
                    : 'Unable to load applications.'
                }
                onRetry={() => void applicationsQuery.refetch()}
              />
            </div>
          ) : applicationsQuery.isLoading ? (
            <TableSkeleton rows={4} columns={5} />
          ) : !applicationsQuery.data || applicationsQuery.data.items.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No applicant records yet"
              description="Request an IPO from Available IPOs. Once approved, your administrator will enter applicant records here."
              action={
                <Button asChild size="sm">
                  <Link to="/available-ipos">Browse Available IPOs</Link>
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Applicant</TableHead>
                  <TableHead>IPO</TableHead>
                  <TableHead>UPI ID</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last Updated</TableHead>
                  <TableHead className="text-right">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {applicationsQuery.data.items.map((app) => {
                  const revealed = revealedMap[app.id];
                  return (
                    <TableRow key={app.id}>
                      <TableCell className="font-medium text-foreground">
                        {app.applicantName}
                      </TableCell>
                      <TableCell>
                        <div className="text-sm text-foreground">{app.ipo?.ipoName ?? '—'}</div>
                        <div className="text-xs text-muted-foreground">
                          {app.ipo?.companyName ?? ''} &middot;{' '}
                          <span className="font-medium tabular-nums text-gold">
                            {formatIpoPrice(app.ipo?.ipoPrice)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-foreground">
                        {revealed ? revealed.upiId : app.upiMasked}
                      </TableCell>
                      <TableCell>
                        <ApplicationStatusBadge status={app.status} />
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-muted-foreground">
                        {formatDateTime(app.updatedAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={revealingId === app.id}
                          onClick={() => void toggleReveal(app.id)}
                          title={revealed ? 'Hide UPI ID' : 'Reveal UPI ID'}
                        >
                          {revealed ? (
                            <EyeOff className="h-3.5 w-3.5 text-gold" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                          <span className="sr-only sm:not-sr-only">
                            {revealed ? 'Hide' : 'Reveal'}
                          </span>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
