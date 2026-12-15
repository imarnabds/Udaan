import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History, Search } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { PaginationControls } from '@/components/PaginationControls';
import { TableSkeleton } from '@/components/TableSkeleton';
import { Badge } from '@/components/ui/badge';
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
import { fetchAdminAuditLogs } from '@/services/adminApi';
import type { AuditEntityType } from '@/types';
import { formatDateTime } from '@/utils/format';

function formatSummaryObject(obj: Record<string, unknown> | null): string {
  if (!obj) return '—';
  const entries = Object.entries(obj).map(([k, v]) => `${k}: ${String(v)}`);
  return entries.join(' · ');
}

export function AdminAuditLogsPage() {
  const [search, setSearch] = useState('');
  const [entityType, setEntityType] = useState<'ALL' | AuditEntityType>('ALL');
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin', 'audit-logs', { page, search, entityType }],
    queryFn: () =>
      fetchAdminAuditLogs({
        page,
        limit: 15,
        search: search.trim() || undefined,
        entityType,
      }),
  });

  return (
    <>
      <PageHeader
        title="Activity & Audit Logs"
        description="Immutable chronological ledger of administrative decisions and user events. Sensitive PAN/UPI values are never logged unmasked."
        breadcrumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Activity Logs' }]}
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search action, applicant, username..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>

          <Select
            value={entityType}
            onValueChange={(val: 'ALL' | AuditEntityType) => {
              setEntityType(val);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-52" aria-label="Filter by entity type">
              <SelectValue placeholder="All Entities" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Entities</SelectItem>
              <SelectItem value="APPLICATION">Applications</SelectItem>
              <SelectItem value="IPO_REQUEST">IPO Requests</SelectItem>
              <SelectItem value="IPO">IPOs</SelectItem>
              <SelectItem value="USER">Users</SelectItem>
              <SelectItem value="AUTH">Authentication</SelectItem>
              <SelectItem value="ALLOTMENT_CONSENT">Allotment Consents</SelectItem>
              <SelectItem value="ALLOTMENT_PROVIDER">Allotment Providers</SelectItem>
              <SelectItem value="ALLOTMENT_IMPORT">Report Imports</SelectItem>
              <SelectItem value="ALLOTMENT_CHECK">Allotment Checks</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <CardContent className="p-0">
          {isError ? (
            <div className="p-4">
              <ErrorState
                message={error instanceof Error ? error.message : 'Unable to load audit logs.'}
                onRetry={() => void refetch()}
              />
            </div>
          ) : isLoading ? (
            <TableSkeleton rows={6} columns={5} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={History}
              title="No audit events found"
              description="Administrative actions will be recorded here automatically."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Entity</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Previous Values</TableHead>
                    <TableHead>New Values</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                        <div className="flex items-center gap-2.5">
                          <span className="h-2 w-2 shrink-0 rounded-full bg-gold" />
                          <span>{formatDateTime(log.timestamp)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">
                        <div className="font-medium text-foreground">
                          {log.admin?.name ?? 'System'}
                        </div>
                        <div className="text-muted-foreground">
                          @{log.admin?.username ?? 'system'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="default">{log.entityType}</Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs font-medium text-foreground">
                        {log.action}
                      </TableCell>
                      <TableCell
                        className="max-w-xs truncate text-xs text-muted-foreground"
                        title={formatSummaryObject(log.previousValues)}
                      >
                        {formatSummaryObject(log.previousValues)}
                      </TableCell>
                      <TableCell
                        className="max-w-xs truncate text-xs text-foreground/85"
                        title={formatSummaryObject(log.newValues)}
                      >
                        {formatSummaryObject(log.newValues)}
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
