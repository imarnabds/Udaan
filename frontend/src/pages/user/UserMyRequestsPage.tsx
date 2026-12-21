import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { PaginationControls } from '@/components/PaginationControls';
import { RequestStatusBadge } from '@/components/StatusBadge';
import { TableSkeleton } from '@/components/TableSkeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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
import { fetchUserRequests } from '@/services/userApi';
import type { IpoRequestStatus } from '@/types';
import { formatDateTime, formatIpoPrice } from '@/utils/format';

export function UserMyRequestsPage() {
  const [statusFilter, setStatusFilter] = useState<'ALL' | IpoRequestStatus>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['user', 'requests', { page, search, statusFilter }],
    queryFn: () =>
      fetchUserRequests({
        page,
        limit: 10,
        search: search.trim() || undefined,
        status: statusFilter,
      }),
  });

  return (
    <>
      <PageHeader
        title="My IPO Requests"
        description="Track approval status for your submitted IPO application requests."
        breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'My IPO Requests' }]}
        actions={
          <Button asChild size="sm">
            <Link to="/available-ipos">Browse Available IPOs</Link>
          </Button>
        }
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search IPO or company..."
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
              <SelectItem value="ALL">All Statuses</SelectItem>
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
                message={
                  error instanceof Error ? error.message : 'Unable to load your IPO requests.'
                }
                onRetry={() => void refetch()}
              />
            </div>
          ) : isLoading ? (
            <TableSkeleton rows={4} columns={5} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No IPO requests submitted yet"
              description="Visit Available IPOs to request an IPO application from the administrator."
              action={
                <Button asChild size="sm">
                  <Link to="/available-ipos">Browse Available IPOs</Link>
                </Button>
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>IPO Name</TableHead>
                    <TableHead>Company Name</TableHead>
                    <TableHead>Request Date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Decision Date</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((reqItem) => (
                    <TableRow key={reqItem.id}>
                      <TableCell className="font-medium text-foreground">
                        {reqItem.ipo?.ipoName ?? '—'}
                      </TableCell>
                      <TableCell>
                        <div className="text-muted-foreground">
                          {reqItem.ipo?.companyName ?? '—'}
                        </div>
                        <div className="mt-0.5 text-xs font-medium tabular-nums text-gold">
                          {formatIpoPrice(reqItem.ipo?.ipoPrice)}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-muted-foreground">
                        {formatDateTime(reqItem.requestedAt)}
                      </TableCell>
                      <TableCell>
                        <RequestStatusBadge status={reqItem.status} />
                        {reqItem.status === 'REJECTED' && reqItem.rejectionReason ? (
                          <div className="mt-1 text-xs text-[var(--status-danger-fg)]">
                            {reqItem.rejectionReason}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-muted-foreground">
                        {reqItem.reviewedAt ? formatDateTime(reqItem.reviewedAt) : '—'}
                      </TableCell>
                      <TableCell className="text-right">
                        {reqItem.status === 'APPROVED' ? (
                          <Button asChild size="sm" variant="outline">
                            <Link to={`/my-applications?ipoId=${reqItem.ipoId}`}>
                              My Applications ({reqItem.applicantCount ?? 0})
                            </Link>
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {reqItem.status === 'PENDING' ? 'Awaiting review' : 'Closed'}
                          </span>
                        )}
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
    </>
  );
}
