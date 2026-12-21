import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, X } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PaginationControls } from '@/components/PaginationControls';
import { TableSkeleton } from '@/components/TableSkeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import {
  fetchAllotmentRuns,
  fetchVerificationRecords,
  resolveVerificationRecord,
} from '@/services/adminApi';
import { ApiError } from '@/services/api';
import type { VerificationReviewState } from '@/types';
import { formatDateTime } from '@/utils/format';

interface AllotmentReviewAndRunsTabProps {
  selectedIpoId: string;
}

export function AllotmentReviewAndRunsTab({ selectedIpoId }: AllotmentReviewAndRunsTabProps) {
  const queryClient = useQueryClient();
  const [reviewState, setReviewState] = useState<'ALL' | VerificationReviewState>('PENDING_REVIEW');
  const [recordPage, setRecordPage] = useState(1);
  const [runPage, setRunPage] = useState(1);

  const ipoIdParam = selectedIpoId !== 'ALL' ? selectedIpoId : undefined;

  const recordsQuery = useQuery({
    queryKey: [
      'admin',
      'allotment',
      'records',
      { page: recordPage, ipoId: ipoIdParam, reviewState },
    ],
    queryFn: () =>
      fetchVerificationRecords({
        page: recordPage,
        limit: 12,
        ipoId: ipoIdParam,
        reviewState,
      }),
  });

  const runsQuery = useQuery({
    queryKey: ['admin', 'allotment', 'runs', { page: runPage, ipoId: ipoIdParam }],
    queryFn: () =>
      fetchAllotmentRuns({
        page: runPage,
        limit: 8,
        ipoId: ipoIdParam,
      }),
  });

  const resolveMutation = useMutation({
    mutationFn: ({
      recordId,
      action,
      targetStatus,
    }: {
      recordId: string;
      action: 'APPROVE_AND_APPLY' | 'DISMISS';
      targetStatus?: 'ALLOTTED' | 'NOT_ALLOTTED';
    }) => resolveVerificationRecord(recordId, { action, targetStatus }),
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'allotment'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'applications'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      toast.success(
        vars.action === 'DISMISS'
          ? 'Verification record dismissed.'
          : `Application updated to ${vars.targetStatus === 'ALLOTTED' ? 'Allotted' : 'Not Allotted'}.`,
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Unable to resolve verification record');
    },
  });

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Verification Outcomes &amp; Admin Review Queue
            </h3>
            <p className="text-xs text-muted-foreground">
              Ambiguous, fallback Name/UPI matches, and failed lookups retain Applied status until
              verified or confirmed here.
            </p>
          </div>
          <Select
            value={reviewState}
            onValueChange={(v: 'ALL' | VerificationReviewState) => {
              setReviewState(v);
              setRecordPage(1);
            }}
          >
            <SelectTrigger className="w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All States</SelectItem>
              <SelectItem value="PENDING_REVIEW">Pending Review</SelectItem>
              <SelectItem value="RETRY_SCHEDULED">Retry Scheduled</SelectItem>
              <SelectItem value="AUTO_APPLIED">Auto Applied</SelectItem>
              <SelectItem value="APPROVED_AND_APPLIED">Approved &amp; Applied</SelectItem>
              <SelectItem value="DISMISSED">Dismissed</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <CardContent className="p-0">
          {recordsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                message={
                  recordsQuery.error instanceof Error
                    ? recordsQuery.error.message
                    : 'Unable to load verification records.'
                }
                onRetry={() => void recordsQuery.refetch()}
              />
            </div>
          ) : recordsQuery.isLoading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : !recordsQuery.data || recordsQuery.data.items.length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No verification records in this view"
              description="Run a provider check or import a CSV/XLSX report to inspect matched outcomes."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Applicant &amp; PAN</TableHead>
                    <TableHead>Source / Match</TableHead>
                    <TableHead>Reported Outcome</TableHead>
                    <TableHead>Review State</TableHead>
                    <TableHead>Remarks</TableHead>
                    <TableHead className="text-right">Resolve</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recordsQuery.data.items.map((rec) => {
                    const canResolve =
                      rec.reviewState === 'PENDING_REVIEW' || rec.reviewState === 'RETRY_SCHEDULED';
                    return (
                      <TableRow key={rec.id}>
                        <TableCell>
                          <div className="font-medium text-foreground">
                            {rec.applicantNameSnapshot || '—'}
                          </div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {rec.panMasked} · {rec.ipo?.ipoName ?? ''}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="text-xs font-medium text-foreground">
                            {rec.sourceType}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {rec.matchType} ({Math.round(rec.confidence * 100)}%)
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              rec.reportedOutcome === 'ALLOTTED'
                                ? 'success'
                                : rec.reportedOutcome === 'NOT_ALLOTTED'
                                  ? 'danger'
                                  : 'warning'
                            }
                          >
                            {rec.reportedOutcome}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              rec.reviewState === 'AUTO_APPLIED' ||
                              rec.reviewState === 'APPROVED_AND_APPLIED'
                                ? 'success'
                                : rec.reviewState === 'PENDING_REVIEW'
                                  ? 'warning'
                                  : 'default'
                            }
                          >
                            {rec.reviewState}
                          </Badge>
                        </TableCell>
                        <TableCell className="max-w-[260px] text-xs text-muted-foreground">
                          {rec.remarks || '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          {canResolve ? (
                            <div className="flex flex-wrap justify-end gap-1">
                              {rec.applicationId ? (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={resolveMutation.isPending}
                                    onClick={() =>
                                      resolveMutation.mutate({
                                        recordId: rec.id,
                                        action: 'APPROVE_AND_APPLY',
                                        targetStatus: 'ALLOTTED',
                                      })
                                    }
                                  >
                                    <Check className="h-3 w-3 text-[var(--status-success)]" />
                                    <span>Allotted</span>
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={resolveMutation.isPending}
                                    onClick={() =>
                                      resolveMutation.mutate({
                                        recordId: rec.id,
                                        action: 'APPROVE_AND_APPLY',
                                        targetStatus: 'NOT_ALLOTTED',
                                      })
                                    }
                                  >
                                    <span>Not Allotted</span>
                                  </Button>
                                </>
                              ) : null}
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={resolveMutation.isPending}
                                onClick={() =>
                                  resolveMutation.mutate({
                                    recordId: rec.id,
                                    action: 'DISMISS',
                                  })
                                }
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              {rec.appliedStatus ?? 'Closed'}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <PaginationControls
                pagination={recordsQuery.data.pagination}
                onPageChange={setRecordPage}
              />
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Scheduler &amp; Manual Sweep History</CardTitle>
          {runsQuery.data?.scheduler ? (
            <Badge variant={runsQuery.data.scheduler.timerActive ? 'success' : 'default'}>
              Scheduler Timer:{' '}
              {runsQuery.data.scheduler.timerActive
                ? `Active (${Math.round(runsQuery.data.scheduler.intervalMs / 1000)}s)`
                : 'Manual / Disabled'}
            </Badge>
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          {runsQuery.isLoading ? (
            <TableSkeleton rows={4} columns={5} />
          ) : !runsQuery.data || runsQuery.data.items.length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No automated sweep runs recorded"
              description="Use Run Verification Check Now under Registrar & Feasibility to run guarded checks."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Trigger</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Evaluated / Lookups</TableHead>
                    <TableHead>Updates (Allotted / Not)</TableHead>
                    <TableHead>Blocks &amp; Retries</TableHead>
                    <TableHead>Finished</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runsQuery.data.items.map((run) => (
                    <TableRow key={run.id}>
                      <TableCell className="text-xs font-medium text-foreground">
                        {run.trigger}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            run.status === 'COMPLETED'
                              ? 'success'
                              : run.status === 'SKIPPED_LOCKED'
                                ? 'warning'
                                : 'danger'
                          }
                        >
                          {run.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-muted-foreground">
                        {run.metrics.applicationsEvaluated} / {run.metrics.executedProviderLookups}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-foreground">
                        {run.metrics.allottedUpdates} / {run.metrics.notAllottedUpdates}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        No-Consent: {run.metrics.blockedNoConsent} · Feasibility:{' '}
                        {run.metrics.blockedFeasibility} · Retry:{' '}
                        {run.metrics.retainedAppliedForRetry}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-muted-foreground">
                        {formatDateTime(run.finishedAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <PaginationControls
                pagination={runsQuery.data.pagination}
                onPageChange={setRunPage}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
