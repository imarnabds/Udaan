import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, Eye, Globe, GlobeLock, Pencil, Plus, Power, Search } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { PaginationControls } from '@/components/PaginationControls';
import {
  ActiveStatusBadge,
  IpoStatusBadge,
  PublicationStatusBadge,
} from '@/components/StatusBadge';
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
import {
  createAdminIpo,
  fetchAdminIpos,
  publishAdminIpo,
  updateAdminIpo,
} from '@/services/adminApi';
import { ApiError } from '@/services/api';
import type { IpoDto, IpoStatus, PublicationStatus } from '@/types';
import { formatDate, formatIpoPrice, toDateInputValue } from '@/utils/format';

const ipoFormSchema = z
  .object({
    ipoName: z.string().trim().min(2, 'IPO name is required').max(140),
    companyName: z.string().trim().min(2, 'Company name is required').max(140),
    ipoPrice: z
      .string()
      .trim()
      .min(1, 'IPO Price is required')
      .refine((val) => {
        const parsed = Number(val);
        return Number.isFinite(parsed) && parsed > 0;
      }, 'IPO Price must be a positive numeric value'),
    openDate: z.string().min(1, 'Opening date is required'),
    closeDate: z.string().min(1, 'Closing date is required'),
    listingDate: z.string().optional(),
    status: z.enum(['UPCOMING', 'OPEN', 'CLOSED', 'LISTED']),
    publicationStatus: z.enum(['DRAFT', 'PUBLISHED']),
    description: z.string().max(1000).optional(),
    isActive: z.boolean().default(true),
  })
  .refine((data) => new Date(data.closeDate) >= new Date(data.openDate), {
    message: 'Closing date must be on or after opening date',
    path: ['closeDate'],
  })
  .refine(
    (data) => !data.listingDate || new Date(data.listingDate) >= new Date(data.closeDate),
    {
      message: 'Listing date must be on or after closing date',
      path: ['listingDate'],
    },
  );

type IpoFormValues = z.infer<typeof ipoFormSchema>;

export function AdminIposPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | IpoStatus>('ALL');
  const [publicationFilter, setPublicationFilter] = useState<'ALL' | PublicationStatus>('ALL');
  const [activeFilter, setActiveFilter] = useState<'all' | 'true' | 'false'>('all');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingIpo, setEditingIpo] = useState<IpoDto | null>(null);
  const [viewingIpo, setViewingIpo] = useState<IpoDto | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin', 'ipos', { page, search, statusFilter, publicationFilter, activeFilter }],
    queryFn: () =>
      fetchAdminIpos({
        page,
        limit: 10,
        search: search.trim() || undefined,
        status: statusFilter,
        publicationStatus: publicationFilter,
        active: activeFilter,
      }),
  });

  const form = useForm<IpoFormValues>({
    resolver: zodResolver(ipoFormSchema),
    defaultValues: {
      ipoName: '',
      companyName: '',
      ipoPrice: '',
      openDate: '',
      closeDate: '',
      listingDate: '',
      status: 'UPCOMING',
      publicationStatus: 'DRAFT',
      description: '',
      isActive: true,
    },
  });

  const invalidateIpos = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'ipos'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
  };

  const createMutation = useMutation({
    mutationFn: (values: IpoFormValues) =>
      createAdminIpo({
        ipoName: values.ipoName,
        companyName: values.companyName,
        ipoPrice: Number(values.ipoPrice),
        openDate: values.openDate,
        closeDate: values.closeDate,
        listingDate: values.listingDate ? values.listingDate : null,
        status: values.status,
        publicationStatus: values.publicationStatus,
        description: values.description ?? '',
        isActive: values.isActive,
      }),
    onSuccess: (res) => {
      invalidateIpos();
      setFormOpen(false);
      toast.success(
        `IPO "${res.ipo.ipoName}" created as ${res.ipo.publicationStatus === 'PUBLISHED' ? 'Published' : 'Draft'}`,
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to create IPO');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: IpoFormValues }) =>
      updateAdminIpo(id, {
        ipoName: values.ipoName,
        companyName: values.companyName,
        ipoPrice: Number(values.ipoPrice),
        openDate: values.openDate,
        closeDate: values.closeDate,
        listingDate: values.listingDate ? values.listingDate : null,
        status: values.status,
        publicationStatus: values.publicationStatus,
        description: values.description ?? '',
        isActive: values.isActive,
      }),
    onSuccess: (res) => {
      invalidateIpos();
      setFormOpen(false);
      setEditingIpo(null);
      toast.success(`IPO "${res.ipo.ipoName}" updated`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to update IPO');
    },
  });

  const publishMutation = useMutation({
    mutationFn: ({ ipo, target }: { ipo: IpoDto; target: PublicationStatus }) =>
      publishAdminIpo(ipo.id, target),
    onSuccess: (res) => {
      invalidateIpos();
      toast.success(
        res.ipo.publicationStatus === 'PUBLISHED'
          ? `Published "${res.ipo.ipoName}" to Available IPOs`
          : `Unpublished "${res.ipo.ipoName}" back to Draft`,
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to update publication status');
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (ipo: IpoDto) => updateAdminIpo(ipo.id, { isActive: !ipo.isActive }),
    onSuccess: (res) => {
      invalidateIpos();
      toast.success(
        `IPO "${res.ipo.ipoName}" ${res.ipo.isActive ? 'activated' : 'deactivated'}`,
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to update IPO active state');
    },
  });

  const openCreateModal = () => {
    setEditingIpo(null);
    form.reset({
      ipoName: '',
      companyName: '',
      ipoPrice: '',
      openDate: '',
      closeDate: '',
      listingDate: '',
      status: 'UPCOMING',
      publicationStatus: 'DRAFT',
      description: '',
      isActive: true,
    });
    setFormOpen(true);
  };

  const openEditModal = (ipo: IpoDto) => {
    setEditingIpo(ipo);
    form.reset({
      ipoName: ipo.ipoName,
      companyName: ipo.companyName,
      ipoPrice: typeof ipo.ipoPrice === 'number' ? String(ipo.ipoPrice) : '',
      openDate: toDateInputValue(ipo.openDate),
      closeDate: toDateInputValue(ipo.closeDate),
      listingDate: toDateInputValue(ipo.listingDate),
      status: ipo.status,
      publicationStatus: ipo.publicationStatus,
      description: ipo.description ?? '',
      isActive: ipo.isActive,
    });
    setFormOpen(true);
  };

  return (
    <>
      <PageHeader
        title="IPO Management"
        description="Create, configure, publish, or unpublish IPO offerings. Only published active IPOs appear to users."
        breadcrumbs={[{ label: 'Admin', href: '/admin' }, { label: 'IPO Management' }]}
        actions={
          <Button type="button" size="sm" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Create IPO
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
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={publicationFilter}
              onValueChange={(val: 'ALL' | PublicationStatus) => {
                setPublicationFilter(val);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-40" aria-label="Filter by publication status">
                <SelectValue placeholder="Publication" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Publications</SelectItem>
                <SelectItem value="PUBLISHED">Published Only</SelectItem>
                <SelectItem value="DRAFT">Draft Only</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={statusFilter}
              onValueChange={(val: 'ALL' | IpoStatus) => {
                setStatusFilter(val);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-36" aria-label="Filter by IPO status">
                <SelectValue placeholder="IPO status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                <SelectItem value="UPCOMING">Upcoming</SelectItem>
                <SelectItem value="OPEN">Open</SelectItem>
                <SelectItem value="CLOSED">Closed</SelectItem>
                <SelectItem value="LISTED">Listed</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={activeFilter}
              onValueChange={(val: 'all' | 'true' | 'false') => {
                setActiveFilter(val);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-36" aria-label="Filter by active state">
                <SelectValue placeholder="Active flag" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Active Flags</SelectItem>
                <SelectItem value="true">Active Only</SelectItem>
                <SelectItem value="false">Inactive Only</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <CardContent className="p-0">
          {isError ? (
            <div className="p-4">
              <ErrorState
                message={error instanceof Error ? error.message : 'Unable to load IPO records.'}
                onRetry={() => void refetch()}
              />
            </div>
          ) : isLoading ? (
            <TableSkeleton rows={5} columns={8} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={Briefcase}
              title="No IPO records found"
              description="Create and publish an IPO record so users can request applications."
              action={
                <Button type="button" size="sm" onClick={openCreateModal}>
                  <Plus className="h-4 w-4" />
                  Create IPO
                </Button>
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>IPO Name</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead className="text-right">IPO Price</TableHead>
                    <TableHead>Open Date</TableHead>
                    <TableHead>Close Date</TableHead>
                    <TableHead>IPO Status</TableHead>
                    <TableHead>Publication</TableHead>
                    <TableHead>Availability</TableHead>
                    <TableHead className="text-right">Requests</TableHead>
                    <TableHead className="text-right">Applicants</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((ipo) => (
                    <TableRow key={ipo.id}>
                      <TableCell className="font-medium text-foreground">{ipo.ipoName}</TableCell>
                      <TableCell className="text-muted-foreground">{ipo.companyName}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {typeof ipo.ipoPrice === 'number' && ipo.ipoPrice > 0 ? (
                          <span className="text-foreground">{formatIpoPrice(ipo.ipoPrice)}</span>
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
                        <PublicationStatusBadge status={ipo.publicationStatus} />
                      </TableCell>
                      <TableCell>
                        <ActiveStatusBadge isActive={ipo.isActive} />
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-foreground">
                        {ipo.requestCount ?? 0}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-foreground">
                        {ipo.applicantCount ?? 0}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={publishMutation.isPending}
                            onClick={() =>
                              publishMutation.mutate({
                                ipo,
                                target:
                                  ipo.publicationStatus === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED',
                              })
                            }
                            className={
                              ipo.publicationStatus === 'PUBLISHED'
                                ? 'text-muted-foreground'
                                : 'border-[var(--accent-gold-border)] text-gold hover:bg-[var(--accent-gold-soft)]'
                            }
                          >
                            {ipo.publicationStatus === 'PUBLISHED' ? (
                              <>
                                <GlobeLock className="h-3.5 w-3.5" />
                                <span>Unpublish</span>
                              </>
                            ) : (
                              <>
                                <Globe className="h-3.5 w-3.5" />
                                <span>Publish</span>
                              </>
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setViewingIpo(ipo)}
                            title="View details"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span className="sr-only">View</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditModal(ipo)}
                            title="Edit IPO"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span className="sr-only">Edit</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            title={ipo.isActive ? 'Deactivate IPO' : 'Activate IPO'}
                            className={
                              ipo.isActive
                                ? 'text-[var(--status-warning-fg)] hover:bg-[var(--status-warning-bg)]'
                                : 'text-[var(--status-success-fg)] hover:bg-[var(--status-success-bg)]'
                            }
                            onClick={() => toggleActiveMutation.mutate(ipo)}
                          >
                            <Power className="h-3.5 w-3.5" />
                            <span className="sr-only">
                              {ipo.isActive ? 'Deactivate' : 'Activate'}
                            </span>
                          </Button>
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

      {/* Create / Edit IPO Dialog */}
      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditingIpo(null);
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingIpo ? 'Edit IPO Record' : 'Create IPO Record'}</DialogTitle>
            <DialogDescription>
              Draft IPOs stay hidden from regular users until published. Unpublishing preserves
              existing requests and application history.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={form.handleSubmit((values) => {
              if (editingIpo) {
                updateMutation.mutate({ id: editingIpo.id, values });
              } else {
                createMutation.mutate(values);
              }
            })}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ipo-name">IPO Name</Label>
                <Input
                  id="ipo-name"
                  placeholder="e.g. Atomberg IPO"
                  {...form.register('ipoName')}
                />
                {form.formState.errors.ipoName ? (
                  <p className="text-xs text-[var(--status-danger)]">
                    {form.formState.errors.ipoName.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ipo-company">Company Name</Label>
                <Input
                  id="ipo-company"
                  placeholder="e.g. Atomberg Technologies"
                  {...form.register('companyName')}
                />
                {form.formState.errors.companyName ? (
                  <p className="text-xs text-[var(--status-danger)]">
                    {form.formState.errors.companyName.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ipo-price">IPO Price</Label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-gold">
                  ₹
                </span>
                <Input
                  id="ipo-price"
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="e.g. 450"
                  className="pl-7 tabular-nums"
                  {...form.register('ipoPrice')}
                />
              </div>
              {form.formState.errors.ipoPrice ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {form.formState.errors.ipoPrice.message}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="ipo-open-date">Opening Date</Label>
                <Input id="ipo-open-date" type="date" {...form.register('openDate')} />
                {form.formState.errors.openDate ? (
                  <p className="text-xs text-[var(--status-danger)]">
                    {form.formState.errors.openDate.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ipo-close-date">Closing Date</Label>
                <Input id="ipo-close-date" type="date" {...form.register('closeDate')} />
                {form.formState.errors.closeDate ? (
                  <p className="text-xs text-[var(--status-danger)]">
                    {form.formState.errors.closeDate.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ipo-listing-date">Listing Date (Optional)</Label>
                <Input id="ipo-listing-date" type="date" {...form.register('listingDate')} />
                {form.formState.errors.listingDate ? (
                  <p className="text-xs text-[var(--status-danger)]">
                    {form.formState.errors.listingDate.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>IPO Status</Label>
                <Controller
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger aria-label="IPO Status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="UPCOMING">Upcoming</SelectItem>
                        <SelectItem value="OPEN">Open</SelectItem>
                        <SelectItem value="CLOSED">Closed</SelectItem>
                        <SelectItem value="LISTED">Listed</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Publication Status</Label>
                <Controller
                  control={form.control}
                  name="publicationStatus"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger aria-label="Publication Status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="DRAFT">Draft</SelectItem>
                        <SelectItem value="PUBLISHED">Published</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-border accent-[var(--accent-gold)]"
                    {...form.register('isActive')}
                  />
                  Active IPO
                </label>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ipo-description">Description (Optional)</Label>
              <textarea
                id="ipo-description"
                rows={3}
                placeholder="Issue price band, lot size, or operational notes..."
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/65 transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/35"
                {...form.register('description')}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {editingIpo ? 'Save Changes' : 'Create IPO'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View IPO Dialog */}
      <Dialog open={Boolean(viewingIpo)} onOpenChange={(open) => !open && setViewingIpo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{viewingIpo?.ipoName}</DialogTitle>
            <DialogDescription>{viewingIpo?.companyName}</DialogDescription>
          </DialogHeader>
          {viewingIpo ? (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <IpoStatusBadge status={viewingIpo.status} />
                <PublicationStatusBadge status={viewingIpo.publicationStatus} />
                <ActiveStatusBadge isActive={viewingIpo.isActive} />
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-md border border-border bg-subtle/45 p-3.5 text-xs">
                <div className="col-span-2 flex items-center justify-between border-b border-border pb-2.5">
                  <span className="text-muted-foreground">IPO Price (INR)</span>
                  <span className="text-sm font-semibold tabular-nums text-gold">
                    {formatIpoPrice(viewingIpo.ipoPrice)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Opening Date</span>
                  <div className="mt-0.5 font-medium tabular-nums text-foreground">
                    {formatDate(viewingIpo.openDate)}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Closing Date</span>
                  <div className="mt-0.5 font-medium tabular-nums text-foreground">
                    {formatDate(viewingIpo.closeDate)}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Listing Date</span>
                  <div className="mt-0.5 font-medium tabular-nums text-foreground">
                    {formatDate(viewingIpo.listingDate)}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Requests / Applicants</span>
                  <div className="mt-0.5 font-semibold tabular-nums text-foreground">
                    {viewingIpo.requestCount ?? 0} / {viewingIpo.applicantCount ?? 0}
                  </div>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Description
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {viewingIpo.description || 'No description provided.'}
                </p>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setViewingIpo(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
