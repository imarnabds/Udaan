import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Search, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PaginationControls } from '@/components/PaginationControls';
import { ApplicationStatusBadge } from '@/components/StatusBadge';
import { TableSkeleton } from '@/components/TableSkeleton';
import { Badge } from '@/components/ui/badge';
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
import {
  bulkVerifyAdminAllotmentConsent,
  fetchAdminAllotmentConsents,
  verifyAdminAllotmentConsent,
} from '@/services/adminApi';
import { ApiError } from '@/services/api';
import type {
  AdminAllotmentConsentDto,
  AdminConsentStatus,
  ConsentProofSource,
  UserConsentStatus,
} from '@/types';
import { formatDateTime } from '@/utils/format';

interface AllotmentConsentsTabProps {
  selectedIpoId: string;
}

export function AllotmentConsentsTab({ selectedIpoId }: AllotmentConsentsTabProps) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [userGateFilter, setUserGateFilter] = useState<'ALL' | UserConsentStatus>('ALL');
  const [adminGateFilter, setAdminGateFilter] = useState<'ALL' | AdminConsentStatus>('ALL');
  const [dualFilter, setDualFilter] = useState<'all' | 'true' | 'false'>('all');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [dialogTarget, setDialogTarget] = useState<{
    mode: 'SINGLE' | 'BULK';
    application?: AdminAllotmentConsentDto;
    action: 'VERIFIED' | 'REVOKED';
  } | null>(null);
  const [consentSource, setConsentSource] =
    useState<Exclude<ConsentProofSource, 'NOT_COLLECTED'>>('DIGITAL_AUTHORIZATION');
  const [proofReference, setProofReference] = useState('');
  const [revocationReason, setRevocationReason] = useState('');

  const ipoIdParam = selectedIpoId !== 'ALL' ? selectedIpoId : undefined;

  const consentsQuery = useQuery({
    queryKey: [
      'admin',
      'allotment',
      'consents',
      { page, search, ipoId: ipoIdParam, userGateFilter, adminGateFilter, dualFilter },
    ],
    queryFn: () =>
      fetchAdminAllotmentConsents({
        page,
        limit: 12,
        search: search.trim() || undefined,
        ipoId: ipoIdParam,
        userGateStatus: userGateFilter,
        adminGateStatus: adminGateFilter,
        dualAuthorized: dualFilter,
      }),
  });

  const singleMutation = useMutation({
    mutationFn: (payload: {
      applicationId: string;
      status: 'VERIFIED' | 'REVOKED';
      consentSource?: ConsentProofSource;
      proofReference?: string;
      revocationReason?: string;
    }) => verifyAdminAllotmentConsent(payload.applicationId, payload),
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'allotment'] });
      toast.success(
        vars.status === 'VERIFIED'
          ? 'PAN-holder consent verification recorded.'
          : 'PAN-holder consent revoked.',
      );
      setDialogTarget(null);
      setProofReference('');
      setRevocationReason('');
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Unable to update consent verification');
    },
  });

  const bulkMutation = useMutation({
    mutationFn: (payload: {
      applicationIds: string[];
      status: 'VERIFIED' | 'REVOKED';
      consentSource?: ConsentProofSource;
      proofReference?: string;
      revocationReason?: string;
    }) => bulkVerifyAdminAllotmentConsent(payload),
    onSuccess: (res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'allotment'] });
      setSelectedIds([]);
      setDialogTarget(null);
      setProofReference('');
      setRevocationReason('');
      toast.success(
        `${vars.status === 'VERIFIED' ? 'Verified' : 'Revoked'} consent for ${res.updatedCount} applicant(s).`,
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Bulk consent update failed');
    },
  });

  const toggleSelect = (appId: string) => {
    setSelectedIds((prev) =>
      prev.includes(appId) ? prev.filter((id) => id !== appId) : [...prev, appId],
    );
  };

  const handleSubmitDialog = () => {
    if (!dialogTarget) return;
    const payload =
      dialogTarget.action === 'VERIFIED'
        ? {
            status: 'VERIFIED' as const,
            consentSource,
            proofReference: proofReference.trim(),
          }
        : {
            status: 'REVOKED' as const,
            revocationReason: revocationReason.trim(),
          };

    if (dialogTarget.mode === 'SINGLE' && dialogTarget.application) {
      singleMutation.mutate({
        applicationId: dialogTarget.application.applicationId,
        ...payload,
      });
    } else if (dialogTarget.mode === 'BULK' && selectedIds.length > 0) {
      bulkMutation.mutate({
        applicationIds: selectedIds,
        ...payload,
      });
    }
  };

  return (
    <>
      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-1 lg:flex-wrap lg:items-end">
            <div className="space-y-1.5 sm:w-56">
              <Label htmlFor="consent-search">Search Applicant</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="consent-search"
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

            <div className="space-y-1.5 sm:w-40">
              <Label>User Gate (Gate 1)</Label>
              <Select
                value={userGateFilter}
                onValueChange={(v: 'ALL' | UserConsentStatus) => {
                  setUserGateFilter(v);
                  setPage(1);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All</SelectItem>
                  <SelectItem value="GRANTED">Granted</SelectItem>
                  <SelectItem value="PENDING">Pending</SelectItem>
                  <SelectItem value="REVOKED">Revoked</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 sm:w-44">
              <Label>Admin PAN Gate (Gate 2)</Label>
              <Select
                value={adminGateFilter}
                onValueChange={(v: 'ALL' | AdminConsentStatus) => {
                  setAdminGateFilter(v);
                  setPage(1);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All</SelectItem>
                  <SelectItem value="VERIFIED">Verified</SelectItem>
                  <SelectItem value="PENDING">Pending</SelectItem>
                  <SelectItem value="REVOKED">Revoked</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 sm:w-40">
              <Label>Dual Readiness</Label>
              <Select
                value={dualFilter}
                onValueChange={(v: 'all' | 'true' | 'false') => {
                  setDualFilter(v);
                  setPage(1);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="true">Dual Ready Only</SelectItem>
                  <SelectItem value="false">Not Ready</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {selectedIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setConsentSource('DIGITAL_AUTHORIZATION');
                  setProofReference('');
                  setDialogTarget({ mode: 'BULK', action: 'VERIFIED' });
                }}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Verify Selected ({selectedIds.length})</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setRevocationReason('');
                  setDialogTarget({ mode: 'BULK', action: 'REVOKED' });
                }}
              >
                <ShieldX className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                <span>Revoke Selected</span>
              </Button>
            </div>
          ) : null}
        </div>

        <CardContent className="p-0">
          {consentsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                message={
                  consentsQuery.error instanceof Error
                    ? consentsQuery.error.message
                    : 'Unable to load consent records.'
                }
                onRetry={() => void consentsQuery.refetch()}
              />
            </div>
          ) : consentsQuery.isLoading ? (
            <TableSkeleton rows={6} columns={7} />
          ) : !consentsQuery.data || consentsQuery.data.items.length === 0 ? (
            <EmptyState
              icon={ShieldAlert}
              title="No applicant consent records found"
              description="Add applicant records under Applicant Management to track dual-gate verification consent."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">Pick</TableHead>
                    <TableHead>Applicant &amp; PAN</TableHead>
                    <TableHead>User &amp; IPO</TableHead>
                    <TableHead>App Status</TableHead>
                    <TableHead>Gate 1: User Auth</TableHead>
                    <TableHead>Gate 2: PAN Holder</TableHead>
                    <TableHead>Dual Consent</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {consentsQuery.data.items.map((item) => {
                    const checked = selectedIds.includes(item.applicationId);
                    return (
                      <TableRow key={item.applicationId}>
                        <TableCell>
                          <input
                            type="checkbox"
                            aria-label={`Select ${item.applicantName}`}
                            checked={checked}
                            onChange={() => toggleSelect(item.applicationId)}
                            className="h-4 w-4 rounded border-border accent-primary"
                          />
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-foreground">{item.applicantName}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {item.panMasked}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="text-sm text-foreground">{item.user?.name ?? '—'}</div>
                          <div className="text-xs text-muted-foreground">
                            {item.ipo?.ipoName ?? '—'}
                          </div>
                        </TableCell>
                        <TableCell>
                          <ApplicationStatusBadge status={item.applicationStatus} />
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              item.userGate.status === 'GRANTED'
                                ? 'success'
                                : item.userGate.status === 'REVOKED'
                                  ? 'danger'
                                  : 'default'
                            }
                          >
                            {item.userGate.status}
                          </Badge>
                          {item.userGate.updatedAt ? (
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                              {formatDateTime(item.userGate.updatedAt)}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              item.adminGate.status === 'VERIFIED'
                                ? 'success'
                                : item.adminGate.status === 'REVOKED'
                                  ? 'danger'
                                  : 'warning'
                            }
                          >
                            {item.adminGate.status}
                          </Badge>
                          {item.adminGate.proofReference ? (
                            <div className="mt-0.5 max-w-[180px] truncate text-[11px] text-muted-foreground">
                              {item.adminGate.consentSource}: {item.adminGate.proofReference}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          {item.isDualConsentAuthorized ? (
                            <Badge variant="success">
                              <CheckCircle2 className="h-3 w-3" />
                              Ready
                            </Badge>
                          ) : (
                            <Badge variant="default">Locked</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                const existingSource = item.adminGate.consentSource;
                                setConsentSource(
                                  existingSource && existingSource !== 'NOT_COLLECTED'
                                    ? existingSource
                                    : 'DIGITAL_AUTHORIZATION',
                                );
                                setProofReference(item.adminGate.proofReference || '');
                                setDialogTarget({
                                  mode: 'SINGLE',
                                  application: item,
                                  action: 'VERIFIED',
                                });
                              }}
                            >
                              Verify
                            </Button>
                            {item.adminGate.status === 'VERIFIED' ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setRevocationReason('');
                                  setDialogTarget({
                                    mode: 'SINGLE',
                                    application: item,
                                    action: 'REVOKED',
                                  });
                                }}
                              >
                                Revoke
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <PaginationControls
                pagination={consentsQuery.data.pagination}
                onPageChange={setPage}
              />
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(dialogTarget)} onOpenChange={(open) => !open && setDialogTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialogTarget?.action === 'VERIFIED'
                ? 'Verify PAN-Holder Authorization (Gate 2)'
                : 'Revoke PAN-Holder Consent'}
            </DialogTitle>
            <DialogDescription>
              {dialogTarget?.mode === 'SINGLE' && dialogTarget.application
                ? `Applicant: ${dialogTarget.application.applicantName} (${dialogTarget.application.panMasked})`
                : `Selected applicants: ${selectedIds.length}`}
            </DialogDescription>
          </DialogHeader>

          {dialogTarget?.action === 'VERIFIED' ? (
            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label>Consent Source</Label>
                <Select
                  value={consentSource}
                  onValueChange={(v: Exclude<ConsentProofSource, 'NOT_COLLECTED'>) =>
                    setConsentSource(v)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DIGITAL_AUTHORIZATION">Digital Authorization</SelectItem>
                    <SelectItem value="WRITTEN">Written Consent Form</SelectItem>
                    <SelectItem value="VERBAL_RECORDED">Verbal Recorded Confirmation</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="consent-proof-ref">Proof / Document Reference</Label>
                <Input
                  id="consent-proof-ref"
                  placeholder="e.g. Consent-Email-Ref-2026-01 (do not enter PAN)"
                  value={proofReference}
                  onChange={(e) => setProofReference(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-1.5 py-2">
              <Label htmlFor="consent-revoke-reason">Revocation Reason</Label>
              <Input
                id="consent-revoke-reason"
                placeholder="Reason for revoking verification consent..."
                value={revocationReason}
                onChange={(e) => setRevocationReason(e.target.value)}
              />
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={singleMutation.isPending || bulkMutation.isPending}
              onClick={handleSubmitDialog}
            >
              {dialogTarget?.action === 'VERIFIED' ? 'Confirm Verification' : 'Confirm Revocation'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
