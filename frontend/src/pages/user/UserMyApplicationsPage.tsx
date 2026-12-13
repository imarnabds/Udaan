import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff, FileText, Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { PaginationControls } from '@/components/PaginationControls';
import { ApplicationStatusBadge, IpoStatusBadge } from '@/components/StatusBadge';
import { TableSkeleton } from '@/components/TableSkeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/services/api';
import {
  fetchUserApplications,
  fetchUserApplicationSensitive,
  fetchUserIpos,
} from '@/services/userApi';
import type { ApplicationStatus } from '@/types';
import { formatDateTime, formatIpoPrice } from '@/utils/format';

export function UserMyApplicationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedIpoId, setSelectedIpoId] = useState<string>(
    () => searchParams.get('ipoId') ?? 'ALL',
  );
  const [statusFilter, setStatusFilter] = useState<'ALL' | ApplicationStatus>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [revealedMap, setRevealedMap] = useState<Record<string, { upiId: string }>>({});
  const [revealingId, setRevealingId] = useState<string | null>(null);

  const ipoIdParam = selectedIpoId !== 'ALL' ? selectedIpoId : undefined;

  const iposQuery = useQuery({
    queryKey: ['user', 'ipos'],
    queryFn: fetchUserIpos,
  });

  const applicationsQuery = useQuery({
    queryKey: ['user', 'applications', { page, search, ipoId: ipoIdParam, statusFilter }],
    queryFn: () =>
      fetchUserApplications({
        page,
        limit: 10,
        search: search.trim() || undefined,
        ipoId: ipoIdParam,
        status: statusFilter,
      }),
  });

  const selectedIpo = useMemo(
    () => iposQuery.data?.ipos.find((ipo) => ipo.id === selectedIpoId),
    [iposQuery.data, selectedIpoId],
  );

  useEffect(() => {
    if (
      iposQuery.isSuccess &&
      selectedIpoId !== 'ALL' &&
      !iposQuery.data.ipos.some((ipo) => ipo.id === selectedIpoId)
    ) {
      setSelectedIpoId('ALL');
      setPage(1);
    }
  }, [iposQuery.isSuccess, iposQuery.data, selectedIpoId]);

  const handleSelectIpo = (val: string) => {
    setSelectedIpoId(val);
    setPage(1);
    if (val === 'ALL') {
      searchParams.delete('ipoId');
    } else {
      searchParams.set('ipoId', val);
    }
    setSearchParams(searchParams, { replace: true });
  };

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

  return (
    <>
      <PageHeader
        title="My Applications"
        description="Read-only ledger of applicant account holders entered by your administrator for your approved IPOs."
        breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'My Applications' }]}
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 md:flex-row md:items-end md:justify-between">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:flex md:flex-1 md:items-end md:gap-3">
            <div className="space-y-1.5 sm:min-w-[240px]">
              <Label htmlFor="my-apps-ipo-select">Select IPO</Label>
              <Select value={selectedIpoId} onValueChange={handleSelectIpo}>
                <SelectTrigger id="my-apps-ipo-select" aria-label="Select IPO">
                  <SelectValue placeholder="All My IPOs" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All My IPOs</SelectItem>
                  {(iposQuery.data?.ipos ?? []).map((ipo) => (
                    <SelectItem key={ipo.id} value={ipo.id}>
                      {ipo.ipoName} ({ipo.applicantCount ?? 0})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 sm:w-44">
              <Label htmlFor="my-apps-status-filter">Status</Label>
              <Select
                value={statusFilter}
                onValueChange={(val: 'ALL' | ApplicationStatus) => {
                  setStatusFilter(val);
                  setPage(1);
                }}
              >
                <SelectTrigger id="my-apps-status-filter" aria-label="Filter by status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Statuses</SelectItem>
                  <SelectItem value="APPLIED">Applied</SelectItem>
                  <SelectItem value="ALLOTTED">Allotted</SelectItem>
                  <SelectItem value="NOT_ALLOTTED">Not Allotted</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 sm:w-64">
              <Label htmlFor="my-apps-search">Search Applicant</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="my-apps-search"
                  placeholder="Applicant name..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="pl-9"
                />
              </div>
            </div>
          </div>

          {selectedIpo ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-subtle/45 px-3 py-1.5 text-xs">
              <span className="font-medium text-foreground">{selectedIpo.companyName}</span>
              <span className="text-border-strong">&middot;</span>
              <span className="font-semibold tabular-nums text-gold">
                {formatIpoPrice(selectedIpo.ipoPrice)}
              </span>
              <IpoStatusBadge status={selectedIpo.status} />
            </div>
          ) : null}
        </div>

        <CardContent className="p-0">
          {applicationsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                message={
                  applicationsQuery.error instanceof Error
                    ? applicationsQuery.error.message
                    : 'Unable to load your applications.'
                }
                onRetry={() => void applicationsQuery.refetch()}
              />
            </div>
          ) : applicationsQuery.isLoading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : !applicationsQuery.data || applicationsQuery.data.items.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No applicant records found"
              description={
                selectedIpo
                  ? `No active applicant records have been entered under ${selectedIpo.ipoName} yet.`
                  : 'Once your IPO request is approved and your administrator enters applicant details, they will appear here.'
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Applicant</TableHead>
                    {selectedIpoId === 'ALL' ? <TableHead>IPO</TableHead> : null}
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
                        {selectedIpoId === 'ALL' ? (
                          <TableCell>
                            <div className="text-sm text-foreground">{app.ipo?.ipoName ?? '—'}</div>
                            <div className="text-xs text-muted-foreground">
                              {app.ipo?.companyName ?? ''} &middot;{' '}
                              <span className="font-medium tabular-nums text-gold">
                                {formatIpoPrice(app.ipo?.ipoPrice)}
                              </span>
                            </div>
                          </TableCell>
                        ) : null}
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
                            variant="outline"
                            size="sm"
                            disabled={revealingId === app.id}
                            onClick={() => void toggleReveal(app.id)}
                          >
                            {revealed ? (
                              <>
                                <EyeOff className="h-3.5 w-3.5 text-gold" />
                                <span>Hide</span>
                              </>
                            ) : (
                              <>
                                <Eye className="h-3.5 w-3.5" />
                                <span>Reveal</span>
                              </>
                            )}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <PaginationControls
                pagination={applicationsQuery.data.pagination}
                onPageChange={setPage}
              />
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}
