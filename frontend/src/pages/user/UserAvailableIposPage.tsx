import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, Eye, Search, Send } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { IpoStatusBadge, RequestStatusBadge } from '@/components/StatusBadge';
import { TableSkeleton } from '@/components/TableSkeleton';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/services/api';
import { createUserRequest, fetchUserAvailableIpos } from '@/services/userApi';
import type { AvailableIpoDto } from '@/types';
import { formatDate, formatIpoPrice } from '@/utils/format';

export function UserAvailableIposPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [confirmIpo, setConfirmIpo] = useState<AvailableIpoDto | null>(null);
  const [detailsIpo, setDetailsIpo] = useState<AvailableIpoDto | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['user', 'available-ipos'],
    queryFn: fetchUserAvailableIpos,
  });

  const requestMutation = useMutation({
    mutationFn: (ipoId: string) => createUserRequest(ipoId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['user', 'available-ipos'] });
      void queryClient.invalidateQueries({ queryKey: ['user', 'requests'] });
      void queryClient.invalidateQueries({ queryKey: ['user', 'dashboard'] });
      setConfirmIpo(null);
      toast.success(
        `Request submitted for ${res.request.ipo?.ipoName ?? 'IPO'}. Awaiting administrator approval.`,
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Unable to submit IPO request');
      setConfirmIpo(null);
    },
  });

  const filteredIpos = useMemo(() => {
    const items = data?.ipos ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (ipo) =>
        ipo.ipoName.toLowerCase().includes(q) || ipo.companyName.toLowerCase().includes(q),
    );
  }, [data, search]);

  return (
    <>
      <PageHeader
        title="Available IPOs"
        description="Browse published IPO offerings, inspect issue pricing, and request the administrator to manage applications on your behalf."
        breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'Available IPOs' }]}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/my-requests">My IPO Requests</Link>
          </Button>
        }
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search IPO or company name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="text-xs text-muted-foreground">
            Showing{' '}
            <span className="font-semibold tabular-nums text-foreground">{filteredIpos.length}</span>{' '}
            published IPO{filteredIpos.length === 1 ? '' : 's'}
          </div>
        </div>

        <CardContent className="p-0">
          {isError ? (
            <div className="p-4">
              <ErrorState
                message={error instanceof Error ? error.message : 'Unable to load published IPOs.'}
                onRetry={() => void refetch()}
              />
            </div>
          ) : isLoading ? (
            <TableSkeleton rows={4} columns={7} />
          ) : filteredIpos.length === 0 ? (
            <EmptyState
              icon={Briefcase}
              title="No published IPOs available"
              description="Only IPOs published by the administrator appear here. Check back when a new offering is published."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>IPO Name</TableHead>
                  <TableHead>Company Name</TableHead>
                  <TableHead className="text-right">IPO Price</TableHead>
                  <TableHead>Open Date</TableHead>
                  <TableHead>Close Date</TableHead>
                  <TableHead>IPO Status</TableHead>
                  <TableHead>Your Request</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredIpos.map((ipo) => (
                  <TableRow key={ipo.id}>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => setDetailsIpo(ipo)}
                        className="text-left font-medium text-foreground transition-colors hover:text-gold"
                      >
                        {ipo.ipoName}
                      </button>
                      {ipo.description ? (
                        <div className="max-w-xs truncate text-xs text-muted-foreground">
                          {ipo.description}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{ipo.companyName}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {typeof ipo.ipoPrice === 'number' && ipo.ipoPrice > 0 ? (
                        <span className="text-sm font-semibold text-gold">
                          {formatIpoPrice(ipo.ipoPrice)}
                        </span>
                      ) : (
                        <span className="text-xs italic text-muted-foreground">
                          Price not specified
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums text-muted-foreground">
                      {formatDate(ipo.openDate)}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums text-muted-foreground">
                      {formatDate(ipo.closeDate)}
                    </TableCell>
                    <TableCell>
                      <IpoStatusBadge status={ipo.status} />
                    </TableCell>
                    <TableCell>
                      {ipo.requestStatus ? (
                        <RequestStatusBadge status={ipo.requestStatus} />
                      ) : (
                        <span className="text-xs text-muted-foreground">Not requested</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          title="View IPO details"
                          onClick={() => setDetailsIpo(ipo)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span className="sr-only">Details</span>
                        </Button>
                        {ipo.requestStatus === 'APPROVED' ? (
                          <Button asChild size="sm" variant="outline">
                            <Link to={`/my-applications?ipoId=${ipo.id}`}>View Applications</Link>
                          </Button>
                        ) : ipo.requestStatus === 'PENDING' ? (
                          <Button type="button" size="sm" variant="outline" disabled>
                            Pending Approval
                          </Button>
                        ) : ipo.canRequest ? (
                          <Button type="button" size="sm" onClick={() => setConfirmIpo(ipo)}>
                            <Send className="h-3.5 w-3.5" />
                            {ipo.canReRequest ? 'Re-request' : 'Request to Apply'}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {ipo.requestStatus === 'REJECTED' ? 'Limit reached' : 'Closed'}
                          </span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Read-Only IPO Details Modal */}
      <Dialog open={Boolean(detailsIpo)} onOpenChange={(open) => !open && setDetailsIpo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{detailsIpo?.ipoName}</DialogTitle>
            <DialogDescription>IPO Details &middot; {detailsIpo?.companyName}</DialogDescription>
          </DialogHeader>
          {detailsIpo ? (
            <div className="space-y-4 text-sm">
              <div className="flex items-center justify-between rounded-md border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] px-4 py-3">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    IPO Price
                  </div>
                  <div className="mt-0.5 text-lg font-semibold tabular-nums text-gold">
                    {formatIpoPrice(detailsIpo.ipoPrice)}
                  </div>
                </div>
                <IpoStatusBadge status={detailsIpo.status} />
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-md border border-border bg-subtle/45 p-3.5 text-xs">
                <div>
                  <span className="text-muted-foreground">Company</span>
                  <div className="mt-0.5 font-medium text-foreground">{detailsIpo.companyName}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Your Request</span>
                  <div className="mt-0.5">
                    {detailsIpo.requestStatus ? (
                      <RequestStatusBadge status={detailsIpo.requestStatus} />
                    ) : (
                      <span className="text-muted-foreground">Not requested</span>
                    )}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Opening Date</span>
                  <div className="mt-0.5 font-medium tabular-nums text-foreground">
                    {formatDate(detailsIpo.openDate)}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Closing Date</span>
                  <div className="mt-0.5 font-medium tabular-nums text-foreground">
                    {formatDate(detailsIpo.closeDate)}
                  </div>
                </div>
                <div className="col-span-2">
                  <span className="text-muted-foreground">Listing Date</span>
                  <div className="mt-0.5 font-medium tabular-nums text-foreground">
                    {formatDate(detailsIpo.listingDate)}
                  </div>
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Issue Notes
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {detailsIpo.description || 'No additional issue notes provided.'}
                </p>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDetailsIpo(null)}>
              Close
            </Button>
            {detailsIpo?.canRequest ? (
              <Button
                type="button"
                onClick={() => {
                  const chosen = detailsIpo;
                  setDetailsIpo(null);
                  setConfirmIpo(chosen);
                }}
              >
                <Send className="h-3.5 w-3.5" />
                {detailsIpo.canReRequest ? 'Re-request' : 'Request to Apply'}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Request Confirmation Dialog */}
      <AlertDialog
        open={Boolean(confirmIpo)}
        onOpenChange={(open) => !open && setConfirmIpo(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm IPO Application Request</AlertDialogTitle>
            <AlertDialogDescription>
              Submit a request to the administrator to apply for{' '}
              <span className="font-semibold text-foreground">{confirmIpo?.ipoName}</span> (
              {confirmIpo?.companyName}) at{' '}
              <span className="font-semibold tabular-nums text-gold">
                {formatIpoPrice(confirmIpo?.ipoPrice)}
              </span>
              ? Once approved, the administrator can add applicant records under this IPO for your
              account.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={requestMutation.isPending}
              onClick={() => confirmIpo && requestMutation.mutate(confirmIpo.id)}
            >
              {requestMutation.isPending ? 'Submitting...' : 'Confirm Request'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
