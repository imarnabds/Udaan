import { useEffect, useMemo, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpDown, Eye, EyeOff, FileText, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { PaginationControls } from '@/components/PaginationControls';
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
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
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
import { cn } from '@/lib/utils';
import {
  createAdminApplication,
  deleteAdminApplication,
  fetchAdminApplicationSensitive,
  fetchAdminApplications,
  fetchAdminUserApprovedIpos,
  fetchAdminUsers,
  updateAdminApplication,
} from '@/services/adminApi';
import { ApiError } from '@/services/api';
import type { AdminApplicationDto, ApplicationStatus } from '@/types';
import { formatDateTime, formatIpoPrice } from '@/utils/format';

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const UPI_REGEX =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9._-]{0,254}[a-zA-Z0-9])?@[a-zA-Z0-9](?:[a-zA-Z0-9.-]{0,62}[a-zA-Z0-9])?$/;

const createApplicantSchema = z.object({
  applicantName: z.string().trim().min(1, 'Applicant full name is required').max(120),
  upiId: z
    .string()
    .trim()
    .min(1, 'UPI ID is required')
    .regex(UPI_REGEX, 'Enter a valid UPI ID (e.g. x@okaxis)')
    .refine((v) => !v.includes('..'), 'UPI ID cannot contain consecutive dots'),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .regex(PAN_REGEX, 'PAN must follow the valid 10-character format (e.g. ABCDE1234F)'),
  status: z.enum(['APPLIED', 'ALLOTTED', 'NOT_ALLOTTED']),
});

const editApplicantSchema = z.object({
  applicantName: z.string().trim().min(1, 'Applicant full name is required').max(120),
  upiId: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || (UPI_REGEX.test(v) && !v.includes('..')),
      'Enter a valid UPI ID (e.g. x@okaxis)',
    ),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || PAN_REGEX.test(v), 'PAN must match format ABCDE1234F'),
  status: z.enum(['APPLIED', 'ALLOTTED', 'NOT_ALLOTTED']),
});

const STATUS_BUTTONS: Array<{
  value: ApplicationStatus;
  label: string;
  activeClass: string;
}> = [
  {
    value: 'APPLIED',
    label: 'Applied',
    activeClass:
      'border-[var(--status-warning)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] font-semibold shadow-sm',
  },
  {
    value: 'ALLOTTED',
    label: 'Allotted',
    activeClass:
      'border-[var(--status-success)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)] font-semibold shadow-sm',
  },
  {
    value: 'NOT_ALLOTTED',
    label: 'Not Allotted',
    activeClass:
      'border-[var(--status-danger)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] font-semibold shadow-sm',
  },
];

export function AdminApplicationsPage() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [selectedUserId, setSelectedUserId] = useState<string>(
    () => searchParams.get('userId') ?? 'ALL',
  );
  const [selectedIpoId, setSelectedIpoId] = useState<string>(
    () => searchParams.get('ipoId') ?? 'ALL',
  );
  const [statusFilter, setStatusFilter] = useState<'ALL' | ApplicationStatus>('ALL');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'updatedAt' | 'createdAt' | 'applicantName' | 'status'>(
    'updatedAt',
  );
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [addOpen, setAddOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [editingApp, setEditingApp] = useState<AdminApplicationDto | null>(null);
  const [editingSensitive, setEditingSensitive] = useState<{ pan: string; upiId: string } | null>(
    null,
  );
  const [editRevealing, setEditRevealing] = useState(false);
  const editingAppIdRef = useRef<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminApplicationDto | null>(null);

  const [recentlyAddedId, setRecentlyAddedId] = useState<string | null>(null);
  const [revealedMap, setRevealedMap] = useState<Record<string, { pan: string; upiId: string }>>(
    {},
  );
  const [revealingId, setRevealingId] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', 'active-options'],
    queryFn: () => fetchAdminUsers({ page: 1, limit: 100, status: 'active' }),
  });

  const approvedIposQuery = useQuery({
    queryKey: ['admin', 'approved-ipos', selectedUserId],
    queryFn: () => fetchAdminUserApprovedIpos(selectedUserId),
    enabled: selectedUserId !== 'ALL',
  });

  useEffect(() => {
    if (
      selectedUserId !== 'ALL' &&
      approvedIposQuery.isSuccess &&
      selectedIpoId !== 'ALL' &&
      !approvedIposQuery.data.ipos.some((ipo) => ipo.id === selectedIpoId)
    ) {
      setSelectedIpoId('ALL');
    }
  }, [selectedUserId, approvedIposQuery.isSuccess, approvedIposQuery.data, selectedIpoId]);

  const applicationsQuery = useQuery({
    queryKey: [
      'admin',
      'applications',
      { page, search, selectedUserId, selectedIpoId, statusFilter, sortBy, sortOrder },
    ],
    queryFn: () =>
      fetchAdminApplications({
        page,
        limit: 10,
        search: search.trim() || undefined,
        userId: selectedUserId !== 'ALL' ? selectedUserId : undefined,
        ipoId: selectedIpoId !== 'ALL' ? selectedIpoId : undefined,
        status: statusFilter,
        sortBy,
        sortOrder,
      }),
  });

  const selectedUser = useMemo(
    () => usersQuery.data?.items.find((u) => u.id === selectedUserId) ?? null,
    [usersQuery.data, selectedUserId],
  );

  const selectedIpo = useMemo(
    () => approvedIposQuery.data?.ipos.find((ipo) => ipo.id === selectedIpoId) ?? null,
    [approvedIposQuery.data, selectedIpoId],
  );

  const canAddApplicant = Boolean(selectedUser && selectedIpo);

  const userFilterOptions: ComboboxOption[] = useMemo(() => {
    const items = usersQuery.data?.items ?? [];
    return [
      { value: 'ALL', label: 'All Active Users' },
      ...items.map((u) => ({
        value: u.id,
        label: u.name,
        subtitle: `@${u.username}`,
      })),
    ];
  }, [usersQuery.data]);

  const ipoFilterOptions: ComboboxOption[] = useMemo(() => {
    const items = approvedIposQuery.data?.ipos ?? [];
    return [
      { value: 'ALL', label: 'All Approved IPOs' },
      ...items.map((ipo) => ({
        value: ipo.id,
        label: ipo.ipoName,
        subtitle: `${ipo.companyName} · ${ipo.applicantCount ?? 0} applicants`,
      })),
    ];
  }, [approvedIposQuery.data]);

  const invalidateApplications = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'applications'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'approved-ipos'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'requests'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'ipos'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
  };

  const createForm = useForm<z.infer<typeof createApplicantSchema>>({
    resolver: zodResolver(createApplicantSchema),
    defaultValues: {
      applicantName: '',
      upiId: '',
      pan: '',
      status: 'APPLIED',
    },
  });

  const editForm = useForm<z.infer<typeof editApplicantSchema>>({
    resolver: zodResolver(editApplicantSchema),
  });

  const createMutation = useMutation({
    mutationFn: createAdminApplication,
    onSuccess: (res) => {
      invalidateApplications();
      setRecentlyAddedId(res.application.id);
      window.setTimeout(() => setRecentlyAddedId(null), 2400);
      setCreateError(null);
      setAddOpen(false);
      createForm.reset({
        applicantName: '',
        upiId: '',
        pan: '',
        status: 'APPLIED',
      });
      toast.success(`Added applicant ${res.application.applicantName}`);
    },
    onError: (err) => {
      const message = err instanceof ApiError ? err.message : 'Failed to create applicant';
      setCreateError(message);
      toast.error(message);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      values,
    }: {
      id: string;
      values: {
        applicantName?: string;
        pan?: string;
        upiId?: string;
        status?: ApplicationStatus;
      };
    }) => updateAdminApplication(id, values),
    onSuccess: (res) => {
      invalidateApplications();
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[res.application.id];
        return next;
      });
      setEditError(null);
      setEditingApp(null);
      toast.success(`Updated ${res.application.applicantName}`);
    },
    onError: (err) => {
      const message = err instanceof ApiError ? err.message : 'Failed to update applicant';
      setEditError(message);
      toast.error(message);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAdminApplication(id),
    onSuccess: (res) => {
      invalidateApplications();
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[res.id];
        return next;
      });
      setDeleteTarget(null);
      toast.success('Applicant record soft-deleted');
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to delete applicant');
    },
  });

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
      const data = await fetchAdminApplicationSensitive(appId);
      setRevealedMap((prev) => ({
        ...prev,
        [appId]: { pan: data.pan, upiId: data.upiId },
      }));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to reveal sensitive details');
    } finally {
      setRevealingId(null);
    }
  };

  const openAddDialog = () => {
    if (!selectedUser || !selectedIpo) {
      toast.error('Select a user and an approved IPO first.');
      return;
    }
    setCreateError(null);
    createForm.reset({
      applicantName: '',
      upiId: '',
      pan: '',
      status: 'APPLIED',
    });
    setAddOpen(true);
  };

  const openEditDialog = (app: AdminApplicationDto) => {
    setEditError(null);
    editingAppIdRef.current = app.id;
    setEditingApp(app);
    // Reuse already-revealed values without triggering an extra sensitive-reveal audit event
    setEditingSensitive(revealedMap[app.id] ?? null);
    editForm.reset({
      applicantName: app.applicantName,
      upiId: '',
      pan: '',
      status: app.status,
    });
  };

  const revealInEditDialog = async () => {
    if (!editingApp) return;
    const targetId = editingApp.id;
    setEditRevealing(true);
    try {
      const res = await fetchAdminApplicationSensitive(targetId);
      if (editingAppIdRef.current === targetId) {
        setEditingSensitive({ pan: res.pan, upiId: res.upiId });
        setRevealedMap((prev) => ({
          ...prev,
          [targetId]: { pan: res.pan, upiId: res.upiId },
        }));
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to reveal sensitive details');
    } finally {
      if (editingAppIdRef.current === targetId) {
        setEditRevealing(false);
      }
    }
  };

  const showUserColumn = selectedUserId === 'ALL';
  const showIpoColumn = selectedIpoId === 'ALL';

  return (
    <>
      <PageHeader
        title="Applicant Management"
        description="Select a verified investor and an approved IPO to manage encrypted applicant holders and real-time allotment outcomes."
        breadcrumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Applicant Management' }]}
        actions={
          <Button
            type="button"
            size="sm"
            onClick={openAddDialog}
            disabled={!canAddApplicant}
            title={
              canAddApplicant
                ? `Add applicant for ${selectedUser?.name} under ${selectedIpo?.ipoName}`
                : 'Select a User and an Approved IPO first'
            }
          >
            <Plus className="h-4 w-4" />
            Add Applicant
          </Button>
        }
      />

      {/* Step 1 & Step 2 Selection Panel */}
      <Card className="mb-5">
        <CardContent className="p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="space-y-1.5 md:col-span-4">
              <Label>Step 1: Select User</Label>
              <Combobox
                options={userFilterOptions}
                value={selectedUserId}
                onChange={(val) => {
                  setSelectedUserId(val);
                  setSelectedIpoId('ALL');
                  setPage(1);
                }}
                placeholder="Select active user..."
                searchPlaceholder="Search user name or @username..."
                aria-label="Step 1 Select User"
              />
            </div>

            <div className="space-y-1.5 md:col-span-4">
              <Label>Step 2: Select Approved IPO</Label>
              <Combobox
                options={ipoFilterOptions}
                value={selectedIpoId}
                onChange={(val) => {
                  setSelectedIpoId(val);
                  setPage(1);
                }}
                disabled={selectedUserId === 'ALL'}
                placeholder={
                  selectedUserId === 'ALL' ? 'Select a user first...' : 'Select approved IPO...'
                }
                searchPlaceholder="Search approved IPOs..."
                emptyText="No approved IPO requests for this user."
                aria-label="Step 2 Select IPO"
              />
            </div>

            <div className="space-y-1.5 md:col-span-4">
              <Label>Status Filter</Label>
              <Select
                value={statusFilter}
                onValueChange={(val: 'ALL' | ApplicationStatus) => {
                  setStatusFilter(val);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Filter by application status">
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Statuses</SelectItem>
                  <SelectItem value="APPLIED">Applied</SelectItem>
                  <SelectItem value="ALLOTTED">Allotted</SelectItem>
                  <SelectItem value="NOT_ALLOTTED">Not Allotted</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="mt-4 flex flex-col justify-between gap-2 border-t border-border pt-3.5 text-xs sm:flex-row sm:items-center">
            {canAddApplicant ? (
              <div className="flex flex-wrap items-center gap-2 text-foreground">
                <span className="h-2 w-2 rounded-full bg-gold" />
                <span>Active context:</span>
                <span className="font-semibold">
                  {selectedUser?.name} (@{selectedUser?.username})
                </span>
                <span className="text-gold">&rarr;</span>
                <span className="font-semibold">{selectedIpo?.ipoName}</span>
                <span className="rounded border border-border bg-subtle px-2 py-0.5 font-medium tabular-nums text-gold">
                  {formatIpoPrice(selectedIpo?.ipoPrice)}
                </span>
              </div>
            ) : selectedUserId !== 'ALL' &&
              approvedIposQuery.isSuccess &&
              approvedIposQuery.data.ipos.length === 0 ? (
              <div className="text-[var(--status-warning-fg)]">
                {selectedUser?.name} has no approved IPO requests yet.{' '}
                <Link to="/admin/requests" className="font-semibold underline">
                  Review IPO Requests
                </Link>{' '}
                to approve one before adding applicants.
              </div>
            ) : (
              <div className="text-muted-foreground">
                Select both a <span className="font-medium text-foreground">User</span> (Step 1) and
                an <span className="font-medium text-foreground">Approved IPO</span> (Step 2) to add
                new applicant records.
              </div>
            )}
            {canAddApplicant ? (
              <Button type="button" size="sm" variant="outline" onClick={openAddDialog}>
                <Plus className="h-3.5 w-3.5" />
                Add Applicant to {selectedUser?.name}
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Step 3 Applicant Table */}
      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search applicant name..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>

          <div className="flex items-center gap-2">
            <Select
              value={sortBy}
              onValueChange={(val: 'updatedAt' | 'createdAt' | 'applicantName' | 'status') =>
                setSortBy(val)
              }
            >
              <SelectTrigger className="w-44" aria-label="Sort by field">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="updatedAt">Sort: Last Updated</SelectItem>
                <SelectItem value="createdAt">Sort: Created Date</SelectItem>
                <SelectItem value="applicantName">Sort: Applicant Name</SelectItem>
                <SelectItem value="status">Sort: Status</SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              title="Toggle sort direction"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              {sortOrder === 'desc' ? 'Desc' : 'Asc'}
            </Button>
          </div>
        </div>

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
            <TableSkeleton rows={5} columns={6} />
          ) : !applicationsQuery.data || applicationsQuery.data.items.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No matching applicant records"
              description={
                canAddApplicant
                  ? `No active applicants found for ${selectedUser?.name} under ${selectedIpo?.ipoName}. Click Add Applicant to enter one.`
                  : 'Select a user and approved IPO above to add applicants, or adjust your filter criteria.'
              }
              action={
                canAddApplicant ? (
                  <Button type="button" size="sm" onClick={openAddDialog}>
                    <Plus className="h-4 w-4" />
                    Add Applicant
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Applicant Name</TableHead>
                    {showUserColumn ? <TableHead>User</TableHead> : null}
                    {showIpoColumn ? <TableHead>IPO</TableHead> : null}
                    <TableHead>PAN</TableHead>
                    <TableHead>UPI ID</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Last Updated</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {applicationsQuery.data.items.map((app) => {
                    const revealed = revealedMap[app.id];
                    return (
                      <TableRow key={app.id} data-highlight={app.id === recentlyAddedId}>
                        <TableCell className="font-medium text-foreground">
                          {app.applicantName}
                        </TableCell>
                        {showUserColumn ? (
                          <TableCell>
                            <div className="text-sm text-foreground">{app.user?.name ?? '—'}</div>
                            <div className="text-xs text-muted-foreground">
                              @{app.user?.username ?? 'unknown'}
                            </div>
                          </TableCell>
                        ) : null}
                        {showIpoColumn ? (
                          <TableCell>
                            <div className="text-sm text-foreground">{app.ipo?.ipoName ?? '—'}</div>
                            <div className="text-xs text-muted-foreground">
                              {app.ipo?.companyName ?? ''} &middot;{' '}
                              <span className="tabular-nums">
                                {formatIpoPrice(app.ipo?.ipoPrice)}
                              </span>
                            </div>
                          </TableCell>
                        ) : null}
                        <TableCell className="font-mono text-xs text-foreground">
                          {revealed ? revealed.pan : app.panMasked}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-foreground">
                          {revealed ? revealed.upiId : app.upiMasked}
                        </TableCell>
                        <TableCell>
                          <div
                            className="inline-flex flex-wrap items-center gap-1"
                            role="group"
                            aria-label={`Status options for ${app.applicantName}`}
                          >
                            {STATUS_BUTTONS.map((btn) => {
                              const isCurrent = app.status === btn.value;
                              return (
                                <button
                                  key={btn.value}
                                  type="button"
                                  disabled={updateMutation.isPending}
                                  aria-pressed={isCurrent}
                                  onClick={() => {
                                    if (!isCurrent) {
                                      updateMutation.mutate({
                                        id: app.id,
                                        values: { status: btn.value },
                                      });
                                    }
                                  }}
                                  className={cn(
                                    'rounded border px-2.5 py-1 text-xs transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50',
                                    isCurrent
                                      ? btn.activeClass
                                      : 'border-border bg-surface text-muted-foreground hover:border-border-strong hover:bg-elevated hover:text-foreground',
                                  )}
                                >
                                  {btn.label}
                                </button>
                              );
                            })}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs tabular-nums text-muted-foreground">
                          {formatDateTime(app.updatedAt)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={revealingId === app.id}
                              onClick={() => void toggleReveal(app.id)}
                              title={revealed ? 'Hide PAN & UPI' : 'Reveal PAN & UPI'}
                            >
                              {revealed ? (
                                <EyeOff className="h-3.5 w-3.5 text-gold" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                              <span className="sr-only">{revealed ? 'Hide' : 'Reveal'}</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => openEditDialog(app)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span className="sr-only sm:not-sr-only">Edit</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]"
                              onClick={() => setDeleteTarget(app)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span className="sr-only sm:not-sr-only">Delete</span>
                            </Button>
                          </div>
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

      {/* Step 4: Add Applicant Dialog */}
      <Dialog
        open={addOpen}
        onOpenChange={(open) => {
          setAddOpen(open);
          if (!open) setCreateError(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Applicant</DialogTitle>
            <DialogDescription>
              Enter the actual account-holder details. PAN and UPI ID are encrypted using
              AES-256-GCM before storage in MongoDB.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-3 rounded-md border border-border bg-subtle/45 p-3.5 text-xs sm:grid-cols-2">
            <div>
              <span className="uppercase tracking-wider text-muted-foreground">Selected User</span>
              <div className="mt-0.5 font-semibold text-foreground">
                {selectedUser?.name} (@{selectedUser?.username})
              </div>
            </div>
            <div>
              <span className="uppercase tracking-wider text-muted-foreground">Selected IPO</span>
              <div className="mt-0.5 font-semibold text-foreground">{selectedIpo?.ipoName}</div>
              <div className="mt-0.5 tabular-nums text-gold">
                {formatIpoPrice(selectedIpo?.ipoPrice)}
              </div>
            </div>
          </div>

          <form
            onSubmit={createForm.handleSubmit((vals) => {
              if (!selectedUser || !selectedIpo || createMutation.isPending) return;
              setCreateError(null);
              createMutation.mutate({
                userId: selectedUser.id,
                ipoId: selectedIpo.id,
                applicantName: vals.applicantName,
                upiId: vals.upiId,
                pan: vals.pan,
                status: vals.status,
              });
            })}
            className="space-y-4"
          >
            {createError ? (
              <div
                role="alert"
                className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]"
              >
                {createError}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="add-applicant-name">Applicant Full Name</Label>
              <Input
                id="add-applicant-name"
                placeholder="e.g. X or Rahul Sharma"
                {...createForm.register('applicantName')}
              />
              {createForm.formState.errors.applicantName ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {createForm.formState.errors.applicantName.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="add-upi">UPI ID</Label>
              <Input
                id="add-upi"
                placeholder="e.g. x@okaxis"
                className="font-mono"
                {...createForm.register('upiId')}
              />
              {createForm.formState.errors.upiId ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {createForm.formState.errors.upiId.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="add-pan">PAN Number</Label>
              <Input
                id="add-pan"
                placeholder="e.g. ABCDE1234F"
                className="font-mono uppercase"
                maxLength={10}
                {...createForm.register('pan')}
              />
              {createForm.formState.errors.pan ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {createForm.formState.errors.pan.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label>Application Status</Label>
              <Controller
                control={createForm.control}
                name="status"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger aria-label="Application Status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="APPLIED">Applied</SelectItem>
                      <SelectItem value="ALLOTTED">Allotted</SelectItem>
                      <SelectItem value="NOT_ALLOTTED">Not Allotted</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Saving...' : 'Save Applicant'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Step 5: Edit Applicant Dialog */}
      <Dialog
        open={Boolean(editingApp)}
        onOpenChange={(open) => {
          if (!open) {
            editingAppIdRef.current = null;
            setEditingApp(null);
            setEditingSensitive(null);
            setEditRevealing(false);
            setEditError(null);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Applicant</DialogTitle>
            <DialogDescription>
              Inspect current PAN and UPI ID or enter replacement values below.
            </DialogDescription>
          </DialogHeader>

          {editingApp ? (
            <div className="grid grid-cols-1 gap-3 rounded-md border border-border bg-subtle/45 p-3.5 text-xs sm:grid-cols-2">
              <div>
                <span className="uppercase tracking-wider text-muted-foreground">User</span>
                <div className="mt-0.5 font-semibold text-foreground">
                  {editingApp.user?.name ?? 'User'} (@{editingApp.user?.username ?? ''})
                </div>
              </div>
              <div>
                <span className="uppercase tracking-wider text-muted-foreground">IPO</span>
                <div className="mt-0.5 font-semibold text-foreground">
                  {editingApp.ipo?.ipoName ?? 'IPO'}
                </div>
                <div className="mt-0.5 tabular-nums text-gold">
                  {formatIpoPrice(editingApp.ipo?.ipoPrice)}
                </div>
              </div>
              <div>
                <span className="uppercase tracking-wider text-muted-foreground">
                  Current PAN (Admin Only)
                </span>
                <div className="mt-0.5 font-mono font-semibold text-foreground">
                  {editingSensitive?.pan ?? editingApp.panMasked}
                </div>
              </div>
              <div>
                <span className="uppercase tracking-wider text-muted-foreground">
                  Current UPI ID
                </span>
                <div className="mt-0.5 font-mono font-semibold text-foreground">
                  {editingSensitive?.upiId ?? editingApp.upiMasked}
                </div>
              </div>
              {!editingSensitive ? (
                <div className="sm:col-span-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={editRevealing}
                    onClick={() => void revealInEditDialog()}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>{editRevealing ? 'Revealing...' : 'Reveal Current PAN & UPI'}</span>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          <form
            onSubmit={editForm.handleSubmit((vals) => {
              if (!editingApp || updateMutation.isPending) return;
              setEditError(null);
              updateMutation.mutate({
                id: editingApp.id,
                values: {
                  applicantName: vals.applicantName,
                  status: vals.status,
                  ...(vals.pan ? { pan: vals.pan } : {}),
                  ...(vals.upiId ? { upiId: vals.upiId } : {}),
                },
              });
            })}
            className="space-y-4"
          >
            {editError ? (
              <div
                role="alert"
                className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]"
              >
                {editError}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="edit-applicant-name">Applicant Full Name</Label>
              <Input id="edit-applicant-name" {...editForm.register('applicantName')} />
              {editForm.formState.errors.applicantName ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {editForm.formState.errors.applicantName.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-upi">UPI ID (Optional Replacement)</Label>
              <Input
                id="edit-upi"
                placeholder={`Current: ${editingApp?.upiMasked ?? ''} (leave blank to keep)`}
                className="font-mono"
                {...editForm.register('upiId')}
              />
              {editForm.formState.errors.upiId ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {editForm.formState.errors.upiId.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-pan">PAN Number (Optional Replacement)</Label>
              <Input
                id="edit-pan"
                placeholder={`Current: ${editingApp?.panMasked ?? ''} (leave blank to keep)`}
                className="font-mono uppercase"
                maxLength={10}
                {...editForm.register('pan')}
              />
              {editForm.formState.errors.pan ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {editForm.formState.errors.pan.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label>Application Status</Label>
              <Controller
                control={editForm.control}
                name="status"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger aria-label="Edit Application Status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="APPLIED">Applied</SelectItem>
                      <SelectItem value="ALLOTTED">Allotted</SelectItem>
                      <SelectItem value="NOT_ALLOTTED">Not Allotted</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditingApp(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? 'Saving...' : 'Update Applicant'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Step 6: Soft-Delete Confirmation Dialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Soft-Delete Applicant Record?</AlertDialogTitle>
            <AlertDialogDescription>
              This will mark{' '}
              <span className="font-semibold text-foreground">{deleteTarget?.applicantName}</span>{' '}
              as deleted and remove it from active user and admin views. Historical audit logs are
              preserved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-[var(--status-danger)] text-white hover:opacity-90"
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            >
              Confirm Soft Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
