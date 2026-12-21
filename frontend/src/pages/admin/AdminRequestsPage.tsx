import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, Inbox, Search, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { PaginationControls } from '@/components/PaginationControls';
import { ActiveStatusBadge, IpoStatusBadge, RequestStatusBadge } from '@/components/StatusBadge';
import { TableSkeleton } from '@/components/TableSkeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { approveAdminRequest, fetchAdminRequests, rejectAdminRequest } from '@/services/adminApi';
import { ApiError } from '@/services/api';
import type { IpoRequestDto, IpoRequestStatus } from '@/types';
import { formatDate, formatDateTime, formatIpoPrice } from '@/utils/format';

export function AdminRequestsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<'ALL' | IpoRequestStatus>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [reviewingReq, setReviewingReq] = useState<IpoRequestDto | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin', 'requests', { page, search, statusFilter }],
    queryFn: () =>
      fetchAdminRequests({
        page,
        limit: 10,
        search: search.trim() || undefined,
        status: statusFilter,
      }),
  });

  const invalidateRequests = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'requests'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'approved-ipos'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
  };

  const approveMutation = useMutation({
    mutationFn: (requestId: string) => approveAdminRequest(requestId),
    onSuccess: (res) => {
      invalidateRequests();
      setReviewingReq(null);
      toast.success(
        `Approved request for ${res.request.user?.name ?? 'user'} (${res.request.ipo?.ipoName ?? 'IPO'})`,
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to approve request');
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => rejectAdminRequest(id, reason),
    onSuccess: (res) => {
      invalidateRequests();
      setReviewingReq(null);
      setRejectionReason('');
      toast.success(
        `Rejected request for ${res.request.user?.name ?? 'user'} (${res.request.ipo?.ipoName ?? 'IPO'})`,
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to reject request');
    },
  });

  const openReviewModal = (reqItem: IpoRequestDto) => {
    setReviewingReq(reqItem);
    setRejectionReason(reqItem.rejectionReason ?? '');
  };

  return (
    <>
      <PageHeader
        title="IPO Requests"
        description="Review investor requests for published IPOs and approve eligible accounts prior to applicant entry."
        breadcrumbs={[{ label: 'Admin', href: '/admin' }, { label: 'IPO Requests' }]}
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search user or IPO name..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>

          <Select
            value={statusFilter}
            onValueChange={(val: 'ALL' | IpoRequestStatus) => {
              setStatusFilter(val);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-44" aria-label="Filter requests by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Requests</SelectItem>
              <SelectItem value="PENDING">Pending</SelectItem>
              <SelectItem value="APPROVED">Approved</SelectItem>
              <SelectItem value="REJECTED">Rejected</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <CardContent className="p-0">
          {isError ? (
            <div className="p-4">
              <ErrorState
                message={error instanceof Error ? error.message : 'Unable to load IPO requests.'}
                onRetry={() => void refetch()}
              />
            </div>
          ) : isLoading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="No IPO requests found"
              description="Requests submitted by users from Available IPOs will appear here for approval."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User Name</TableHead>
                    <TableHead>IPO Name</TableHead>
                    <TableHead>Request Date</TableHead>
                    <TableHead>Request Status</TableHead>
                    <TableHead className="text-right">Applicants</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((reqItem) => (
                    <TableRow key={reqItem.id}>
                      <TableCell>
                        <div className="font-medium text-foreground">
                          {reqItem.user?.name ?? '—'}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          @{reqItem.user?.username ?? 'unknown'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-foreground">
                          {reqItem.ipo?.ipoName ?? '—'}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {reqItem.ipo?.companyName ?? ''} &middot;{' '}
                          <span className="font-medium tabular-nums text-foreground/85">
                            {formatIpoPrice(reqItem.ipo?.ipoPrice)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-muted-foreground">
                        {formatDateTime(reqItem.requestedAt)}
                      </TableCell>
                      <TableCell>
                        <RequestStatusBadge status={reqItem.status} />
                        {reqItem.status === 'REJECTED' && reqItem.rejectionReason ? (
                          <div className="mt-1 max-w-xs truncate text-xs text-[var(--status-danger-fg)]">
                            {reqItem.rejectionReason}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-foreground">
                        {reqItem.applicantCount ?? 0}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openReviewModal(reqItem)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>{reqItem.status === 'PENDING' ? 'Review' : 'Details'}</span>
                          </Button>
                          {reqItem.status === 'APPROVED' ? (
                            <Button asChild size="sm" variant="ghost">
                              <Link
                                to={`/admin/applications?userId=${reqItem.userId}&ipoId=${reqItem.ipoId}`}
                              >
                                Applicants
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <PaginationControls pagination={data.pagination} onPageChange={setPage} />
            </>
          )}
        </CardContent>
      </Card>

      {/* Review Request Dialog */}
      <Dialog
        open={Boolean(reviewingReq)}
        onOpenChange={(open) => {
          if (!open) {
            setReviewingReq(null);
            setRejectionReason('');
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Review IPO Request</DialogTitle>
            <DialogDescription>
              Approve to unlock applicant entries for this investor and IPO, or reject with an
              optional explanation.
            </DialogDescription>
          </DialogHeader>

          {reviewingReq ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <RequestStatusBadge status={reviewingReq.status} />
                <span className="text-xs tabular-nums text-muted-foreground">
                  Requested {formatDateTime(reviewingReq.requestedAt)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-border bg-subtle/45 p-3.5 text-xs">
                  <div className="font-semibold uppercase tracking-wider text-muted-foreground">
                    Requesting User
                  </div>
                  <div className="mt-1 text-sm font-semibold text-foreground">
                    {reviewingReq.user?.name}
                  </div>
                  <div className="text-muted-foreground">@{reviewingReq.user?.username}</div>
                  <div className="mt-1 text-muted-foreground">
                    {reviewingReq.user?.email ?? 'No email'}
                  </div>
                  <div className="mt-2">
                    <ActiveStatusBadge isActive={Boolean(reviewingReq.user?.isActive)} />
                  </div>
                </div>

                <div className="rounded-md border border-border bg-subtle/45 p-3.5 text-xs">
                  <div className="font-semibold uppercase tracking-wider text-muted-foreground">
                    Selected IPO
                  </div>
                  <div className="mt-1 text-sm font-semibold text-foreground">
                    {reviewingReq.ipo?.ipoName}
                  </div>
                  <div className="text-muted-foreground">{reviewingReq.ipo?.companyName}</div>
                  <div className="mt-1 font-semibold tabular-nums text-gold">
                    IPO Price: {formatIpoPrice(reviewingReq.ipo?.ipoPrice)}
                  </div>
                  <div className="mt-1 tabular-nums text-muted-foreground">
                    {formatDate(reviewingReq.ipo?.openDate)} &ndash;{' '}
                    {formatDate(reviewingReq.ipo?.closeDate)}
                  </div>
                  <div className="mt-2">
                    {reviewingReq.ipo ? <IpoStatusBadge status={reviewingReq.ipo.status} /> : null}
                  </div>
                </div>
              </div>

              {reviewingReq.status === 'PENDING' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="rejection-reason">
                    Rejection Reason (Optional, if rejecting)
                  </Label>
                  <textarea
                    id="rejection-reason"
                    rows={2}
                    placeholder="Provide a reason if rejecting this request..."
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/65 transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/35"
                  />
                </div>
              ) : (
                <div className="rounded-md border border-border bg-subtle/35 p-3.5 text-xs text-muted-foreground">
                  <div>
                    <span className="font-medium text-foreground">Reviewed by:</span>{' '}
                    {reviewingReq.reviewer
                      ? `${reviewingReq.reviewer.name} (@${reviewingReq.reviewer.username})`
                      : '—'}
                  </div>
                  <div className="mt-1">
                    <span className="font-medium text-foreground">Decision date:</span>{' '}
                    <span className="tabular-nums">{formatDateTime(reviewingReq.reviewedAt)}</span>
                  </div>
                  {reviewingReq.rejectionReason ? (
                    <div className="mt-1 text-[var(--status-danger-fg)]">
                      <span className="font-medium">Rejection reason:</span>{' '}
                      {reviewingReq.rejectionReason}
                    </div>
                  ) : null}
                </div>
              )}

              <DialogFooter className="gap-2">
                <Button type="button" variant="outline" onClick={() => setReviewingReq(null)}>
                  Close
                </Button>
                {reviewingReq.status === 'PENDING' ? (
                  <>
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={rejectMutation.isPending || approveMutation.isPending}
                      onClick={() =>
                        rejectMutation.mutate({
                          id: reviewingReq.id,
                          reason: rejectionReason.trim(),
                        })
                      }
                    >
                      <XCircle className="h-4 w-4" />
                      {rejectMutation.isPending ? 'Rejecting...' : 'Reject Request'}
                    </Button>
                    <Button
                      type="button"
                      className="bg-[var(--status-success)] text-white hover:opacity-90"
                      disabled={approveMutation.isPending || rejectMutation.isPending}
                      onClick={() => approveMutation.mutate(reviewingReq.id)}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {approveMutation.isPending ? 'Approving...' : 'Approve Request'}
                    </Button>
                  </>
                ) : null}
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
