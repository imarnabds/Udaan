import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Play,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { AllotmentConsentsTab } from '@/components/allotment/AllotmentConsentsTab';
import { AllotmentImportTab } from '@/components/allotment/AllotmentImportTab';
import { AllotmentReviewAndRunsTab } from '@/components/allotment/AllotmentReviewAndRunsTab';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  fetchAdminAllotmentProviders,
  fetchAdminIpoFeasibility,
  fetchAdminIpos,
  triggerAllotmentRun,
  updateAdminIpoRegistrarConfig,
} from '@/services/adminApi';
import { ApiError } from '@/services/api';
import type { RegistrarCode } from '@/types';

type AllotmentTab = 'feasibility' | 'consents' | 'import' | 'records';

export function AdminAllotmentPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<AllotmentTab>('feasibility');
  const [selectedIpoId, setSelectedIpoId] = useState<string>('ALL');

  const [registrarCode, setRegistrarCode] = useState<RegistrarCode>('NONE');
  const [registrarReferenceId, setRegistrarReferenceId] = useState('');
  const [autoAllotmentCheckEnabled, setAutoAllotmentCheckEnabled] = useState(false);

  const iposQuery = useQuery({
    queryKey: ['admin', 'ipos', { allotmentLookup: true }],
    queryFn: () => fetchAdminIpos({ page: 1, limit: 100 }),
  });

  const providersQuery = useQuery({
    queryKey: ['admin', 'allotment', 'providers'],
    queryFn: fetchAdminAllotmentProviders,
  });

  const ipos = useMemo(() => iposQuery.data?.items ?? [], [iposQuery.data]);
  const selectedIpo = useMemo(
    () => ipos.find((i) => i.id === selectedIpoId) ?? null,
    [ipos, selectedIpoId],
  );

  // Sync default IPO selection when IPOs load cleanly
  const activeFeasibilityIpoId = selectedIpoId !== 'ALL' ? selectedIpoId : (ipos[0]?.id ?? '');

  useEffect(() => {
    const target = selectedIpo ?? ipos[0];
    if (target) {
      setRegistrarCode(target.registrarCode ?? 'NONE');
      setRegistrarReferenceId(target.registrarReferenceId ?? '');
      setAutoAllotmentCheckEnabled(Boolean(target.autoAllotmentCheckEnabled));
    }
  }, [selectedIpo, ipos]);

  const feasibilityQuery = useQuery({
    queryKey: ['admin', 'allotment', 'feasibility', activeFeasibilityIpoId],
    queryFn: () => fetchAdminIpoFeasibility(activeFeasibilityIpoId),
    enabled: Boolean(activeFeasibilityIpoId),
  });

  const updateRegistrarMutation = useMutation({
    mutationFn: () =>
      updateAdminIpoRegistrarConfig(activeFeasibilityIpoId, {
        registrarCode,
        registrarReferenceId: registrarReferenceId.trim(),
        autoAllotmentCheckEnabled,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'ipos'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'allotment'] });
      toast.success('IPO registrar and allotment provider settings saved.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Unable to save registrar config');
    },
  });

  const triggerRunMutation = useMutation({
    mutationFn: () =>
      triggerAllotmentRun({
        ipoId: activeFeasibilityIpoId || undefined,
        forceRetry: true,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'allotment'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'applications'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      const m = res.run.metrics;
      toast.success(
        `Sweep finished: ${m.executedProviderLookups} checked, ${m.allottedUpdates} allotted, ${m.notAllottedUpdates} not allotted, ${m.blockedNoConsent} awaiting consent.`,
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Verification run failed');
    },
  });

  const feasibility = feasibilityQuery.data?.feasibility;
  const readiness = feasibilityQuery.data?.readiness;
  const envInfo = providersQuery.data?.environment;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Allotment Verification"
        description="Manage dual-gate verification consent, registrar provider feasibility, official CSV/XLSX imports, and automated verification sweeps."
        breadcrumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Allotment Verification' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {envInfo ? (
              <>
                <Badge variant={envInfo.mockProviderEnabled ? 'primary' : 'default'}>
                  Mock Provider: {envInfo.mockProviderEnabled ? 'Local Dev Active' : 'Disabled'}
                </Badge>
                <Badge variant={envInfo.externalProvidersEnabled ? 'warning' : 'success'}>
                  External PAN Calls: {envInfo.externalProvidersEnabled ? 'Enabled' : 'Blocked'}
                </Badge>
              </>
            ) : null}
          </div>
        }
      />

      {/* Global Filter Bar & Tab Switcher */}
      <Card>
        <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1.5 sm:w-80">
            <Label htmlFor="allotment-ipo-filter">Workspace IPO Scope</Label>
            <Select value={selectedIpoId} onValueChange={setSelectedIpoId}>
              <SelectTrigger id="allotment-ipo-filter">
                <SelectValue placeholder="All IPOs" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">
                  All IPOs (Feasibility defaults to {ipos[0]?.ipoName ?? 'first IPO'})
                </SelectItem>
                {ipos.map((ipo) => (
                  <SelectItem key={ipo.id} value={ipo.id}>
                    {ipo.ipoName} ({ipo.status})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'feasibility', label: 'Registrar & Feasibility' },
                { id: 'consents', label: 'Dual-Gate Consents' },
                { id: 'import', label: 'Official CSV/XLSX Import' },
                { id: 'records', label: 'Verification Queue & Runs' },
              ] as const
            ).map((tab) => (
              <Button
                key={tab.id}
                type="button"
                size="sm"
                variant={activeTab === tab.id ? 'default' : 'outline'}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </Button>
            ))}
          </div>
        </div>
      </Card>

      {activeTab === 'feasibility' ? (
        <div className="space-y-4">
          {readiness ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Pending Applied"
                value={readiness.totalApplied}
                sublabel={`${readiness.decidedCount} already decided`}
                icon={ClipboardCheck}
                tone="warning"
              />
              <StatCard
                label="Dual-Consent Ready"
                value={readiness.dualConsentReady}
                sublabel="User + Admin verified"
                icon={ShieldCheck}
                tone="success"
              />
              <StatCard
                label="Awaiting User Auth"
                value={readiness.userGatePending}
                sublabel="Gate 1 pending"
                icon={ShieldAlert}
                tone="primary"
              />
              <StatCard
                label="Awaiting Admin PAN Proof"
                value={readiness.adminGatePending}
                sublabel={`${readiness.revokedCount} revoked`}
                icon={AlertTriangle}
                tone="default"
              />
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Registrar &amp; Provider Assignment</CardTitle>
                <CardDescription>
                  Select the official registrar or local mock provider for{' '}
                  {feasibility?.ipoName ?? 'this IPO'}. Real external PAN calls remain disabled
                  until authorized API credentials are configured.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {!activeFeasibilityIpoId ? (
                  <p className="text-sm text-muted-foreground">
                    Create an IPO first under IPO Management to configure registrar settings.
                  </p>
                ) : (
                  <>
                    {selectedIpoId === 'ALL' && ipos[0] ? (
                      <div className="rounded-md border border-[var(--status-warning)]/30 bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-fg)]">
                        Workspace scope is set to <strong>All IPOs</strong>. Provider settings below
                        apply specifically to <strong>{ipos[0].ipoName}</strong> — choose an IPO
                        above to configure a different offering.
                      </div>
                    ) : null}

                    <div className="space-y-1.5">
                      <Label>Registrar / Provider</Label>
                      <Select
                        value={registrarCode}
                        onValueChange={(v: RegistrarCode) => setRegistrarCode(v)}
                      >
                        <SelectTrigger aria-label="Registrar Provider">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(providersQuery.data?.providers ?? []).map((p) => (
                            <SelectItem key={p.code} value={p.code}>
                              {p.displayName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="registrar-ref-id">Registrar Scheme / Reference Code</Label>
                      <Input
                        id="registrar-ref-id"
                        placeholder="e.g. KFIN-ATOM-2026 or MOCK-001"
                        value={registrarReferenceId}
                        onChange={(e) => setRegistrarReferenceId(e.target.value)}
                      />
                    </div>

                    <label className="flex items-center gap-2 text-sm text-foreground">
                      <input
                        type="checkbox"
                        checked={autoAllotmentCheckEnabled}
                        onChange={(e) => setAutoAllotmentCheckEnabled(e.target.checked)}
                        className="h-4 w-4 rounded border-border accent-primary"
                      />
                      <span>Enable Automated Allotment Checking for eligible applications</span>
                    </label>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        type="button"
                        disabled={updateRegistrarMutation.isPending}
                        onClick={() => updateRegistrarMutation.mutate()}
                      >
                        {updateRegistrarMutation.isPending ? 'Saving...' : 'Save Provider Config'}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={triggerRunMutation.isPending}
                        onClick={() => triggerRunMutation.mutate()}
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>
                          {triggerRunMutation.isPending
                            ? 'Running Check...'
                            : 'Run Provider Check Now'}
                        </span>
                      </Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Provider Feasibility Assessment</CardTitle>
                <CardDescription>
                  Server-side readiness check before any encrypted PAN is ever accessed.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {feasibilityQuery.isError ? (
                  <ErrorState
                    message="Unable to assess provider feasibility."
                    onRetry={() => void feasibilityQuery.refetch()}
                  />
                ) : !feasibility ? (
                  <p className="text-sm text-muted-foreground">Select an IPO to inspect.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={feasibility.canExecuteAutomatedPanLookup ? 'success' : 'warning'}
                      >
                        {feasibility.canExecuteAutomatedPanLookup ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" /> Automated Check Ready
                          </>
                        ) : (
                          'Automated PAN Lookup Blocked / Fallback Mode'
                        )}
                      </Badge>
                      <Badge variant="default">Fallback: {feasibility.fallbackMechanism}</Badge>
                    </div>

                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {feasibility.descriptor.notes}
                    </p>

                    {feasibility.blockers.length > 0 ? (
                      <div className="space-y-2 rounded-md border border-border bg-subtle/45 p-3">
                        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Active Guardrails / Blockers
                        </div>
                        <ul className="space-y-1.5 text-xs text-foreground">
                          {feasibility.blockers.map((b) => (
                            <li key={b.code} className="flex items-start gap-2">
                              <span
                                className={cn(
                                  'mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--status-warning)]',
                                )}
                              />
                              <span>
                                <strong className="font-mono text-[11px]">{b.code}:</strong>{' '}
                                {b.message}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <div className="rounded-md border border-[var(--status-success)]/30 bg-[var(--status-success-bg)] p-3 text-xs text-[var(--status-success-fg)]">
                        All provider prerequisites satisfied. Only applications with active User
                        Gate + Admin PAN-Holder Gate consent will be verified.
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : activeTab === 'consents' ? (
        <AllotmentConsentsTab selectedIpoId={selectedIpoId} />
      ) : activeTab === 'import' ? (
        <AllotmentImportTab
          selectedIpoId={selectedIpoId}
          ipos={ipos}
          onBatchProcessed={() => setActiveTab('records')}
        />
      ) : (
        <AllotmentReviewAndRunsTab selectedIpoId={selectedIpoId} />
      )}
    </div>
  );
}
