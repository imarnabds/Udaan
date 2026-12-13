import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  FileText,
  Inbox,
  Users,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { ActiveStatusBadge } from '@/components/StatusBadge';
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
import { fetchAdminDashboard } from '@/services/adminApi';
import { formatDateTime } from '@/utils/format';

export function AdminOverviewPage() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin', 'dashboard'],
    queryFn: fetchAdminDashboard,
  });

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

  const allotmentSegments = useMemo(
    () => [
      {
        key: 'applied',
        label: 'Applied',
        value: data?.stats.appliedCount ?? 0,
        color: 'var(--status-warning)',
      },
      {
        key: 'allotted',
        label: 'Allotted',
        value: data?.stats.allottedCount ?? 0,
        color: 'var(--status-success)',
      },
      {
        key: 'not-allotted',
        label: 'Not Allotted',
        value: data?.stats.notAllottedCount ?? 0,
        color: 'var(--status-danger)',
      },
    ],
    [data],
  );

  const ipoPipelineSegments = useMemo(
    () => [
      {
        key: 'pending-req',
        label: 'Pending Requests',
        value: data?.stats.pendingRequestsCount ?? 0,
        color: 'var(--status-warning)',
      },
      {
        key: 'approved-req',
        label: 'Approved Requests',
        value: data?.stats.approvedRequestsCount ?? 0,
        color: 'var(--status-success)',
      },
      {
        key: 'published-ipos',
        label: 'Published IPOs',
        value: data?.stats.publishedIposCount ?? 0,
        color: 'var(--accent-gold)',
      },
    ],
    [data],
  );

  return (
    <>
      <PageHeader
        title="Administrative Overview"
        meta={todayLabel}
        description="Real-time operational ledger across registered users, published IPO offerings, requests, applicants, and audit trails."
        breadcrumbs={[{ label: 'Admin' }, { label: 'Dashboard' }]}
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/requests">Review IPO Requests</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/admin/applications">Manage Applicants</Link>
            </Button>
          </>
        }
      />

      {isError ? (
        <div className="mb-6">
          <ErrorState
            message={error instanceof Error ? error.message : 'Could not load dashboard metrics.'}
            onRetry={() => void refetch()}
          />
        </div>
      ) : null}

      {/* Key Operational Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <StatCard
          label="Total Users"
          value={isLoading ? '—' : data?.stats.totalUsers ?? 0}
          sublabel={data ? `${data.stats.activeUsers} active` : undefined}
          icon={Users}
          tone="default"
        />
        <StatCard
          label="Published IPOs"
          value={isLoading ? '—' : data?.stats.publishedIposCount ?? 0}
          sublabel={data ? `${data.stats.totalIpos} total IPOs` : undefined}
          icon={Briefcase}
          tone="primary"
        />
        <StatCard
          label="Pending Requests"
          value={isLoading ? '—' : data?.stats.pendingRequestsCount ?? 0}
          sublabel={data ? `${data.stats.approvedRequestsCount} approved` : undefined}
          icon={Inbox}
          tone="warning"
        />
        <StatCard
          label="Total Applicants"
          value={isLoading ? '—' : data?.stats.totalApplicants ?? 0}
          icon={FileText}
          tone="default"
        />
        <StatCard
          label="Applied"
          value={isLoading ? '—' : data?.stats.appliedCount ?? 0}
          icon={Clock}
          tone="warning"
        />
        <StatCard
          label="Allotted"
          value={isLoading ? '—' : data?.stats.allottedCount ?? 0}
          icon={CheckCircle2}
          tone="success"
        />
        <StatCard
          label="Not Allotted"
          value={isLoading ? '—' : data?.stats.notAllottedCount ?? 0}
          icon={XCircle}
          tone="danger"
        />
      </div>

      {/* Executive Distribution Charts */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <StatusDistributionChart
          title="Applicant Allotment Distribution"
          subtitle="Live outcome balance across all active applicant entries"
          segments={allotmentSegments}
          emptyText="No active applicant entries recorded yet."
        />
        <StatusDistributionChart
          title="IPO Publication & Request Pipeline"
          subtitle="Active published offerings alongside user approval backlog"
          segments={ipoPipelineSegments}
          emptyText="Create and publish an IPO to initialize the pipeline."
        />
      </div>

      {/* Portfolio Breakdown & Audit Feed */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Applications by User</CardTitle>
              <CardDescription>Active applicant counts per registered user</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/users">View all users</Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {isLoading ? (
              <TableSkeleton rows={4} columns={6} />
            ) : !data || data.userBreakdown.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No applications recorded yet"
                description="Approve IPO requests and add applicants to see user-level portfolio breakdowns here."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Applied</TableHead>
                    <TableHead className="text-right">Allotted</TableHead>
                    <TableHead className="text-right">Not Allotted</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.userBreakdown.map((row) => (
                    <TableRow key={row.userId}>
                      <TableCell>
                        <div className="font-medium text-foreground">{row.name}</div>
                        <div className="text-xs text-muted-foreground">@{row.username}</div>
                      </TableCell>
                      <TableCell>
                        <ActiveStatusBadge isActive={row.isActive} />
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-foreground">
                        {row.total}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-[var(--status-warning-fg)]">
                        {row.applied}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-[var(--status-success-fg)]">
                        {row.allotted}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-[var(--status-danger-fg)]">
                        {row.notAllotted}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Activity</CardTitle>
              <CardDescription>Latest audited actions in the portal</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/audit-logs">Full log</Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {isLoading ? (
              <TableSkeleton rows={5} columns={2} />
            ) : !data || data.recentAuditLogs.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No activity logged yet"
                description="Administrative updates will appear here automatically."
              />
            ) : (
              <div className="divide-y divide-border">
                {data.recentAuditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-start justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-elevated/60"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-gold" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="default">{log.entityType}</Badge>
                          <span className="font-mono text-xs font-medium text-foreground">
                            {log.action}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          By @{log.admin?.username ?? 'system'}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                      {formatDateTime(log.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
