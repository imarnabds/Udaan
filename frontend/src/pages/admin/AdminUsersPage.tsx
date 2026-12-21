import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, KeyRound, Pencil, Plus, Search, UserCheck, UserX, Users } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { PaginationControls } from '@/components/PaginationControls';
import { ActiveStatusBadge } from '@/components/StatusBadge';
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
  createAdminUser,
  fetchAdminUsers,
  fetchAdminUserSummary,
  resetAdminUserPassword,
  updateAdminUser,
  updateAdminUserStatus,
} from '@/services/adminApi';
import { ApiError } from '@/services/api';
import type { UserDto } from '@/types';
import { formatDate } from '@/utils/format';

const strongPassword = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .refine((v) => /[A-Z]/.test(v), 'Include at least one uppercase letter')
  .refine((v) => /[a-z]/.test(v), 'Include at least one lowercase letter')
  .refine((v) => /[0-9]/.test(v), 'Include at least one number')
  .refine((v) => /[^A-Za-z0-9]/.test(v), 'Include at least one special character');

const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(100),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Username is required')
    .regex(/^[a-z0-9._-]+$/, 'Lowercase letters, numbers, dot, underscore, hyphen only'),
  email: z
    .union([z.string().trim().email('Enter a valid email address'), z.literal('')])
    .optional(),
  password: strongPassword,
  mustChangePassword: z.boolean().default(true),
});

const editUserSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(100),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Username is required')
    .regex(/^[a-z0-9._-]+$/, 'Lowercase letters, numbers, dot, underscore, hyphen only'),
  email: z
    .union([z.string().trim().email('Enter a valid email address'), z.literal('')])
    .optional(),
});

const resetPasswordSchema = z.object({
  newPassword: strongPassword,
  mustChangePassword: z.boolean().default(true),
});

export function AdminUsersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);

  const [addOpen, setAddOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserDto | null>(null);
  const [resettingUser, setResettingUser] = useState<UserDto | null>(null);
  const [statusTarget, setStatusTarget] = useState<UserDto | null>(null);
  const [summaryUserId, setSummaryUserId] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin', 'users', { page, search, statusFilter }],
    queryFn: () =>
      fetchAdminUsers({
        page,
        limit: 10,
        search: search.trim() || undefined,
        status: statusFilter,
      }),
  });

  const summaryQuery = useQuery({
    queryKey: ['admin', 'user-summary', summaryUserId],
    queryFn: () => fetchAdminUserSummary(summaryUserId!),
    enabled: Boolean(summaryUserId),
  });

  const invalidateUsers = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
  };

  const createForm = useForm<z.infer<typeof createUserSchema>>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { name: '', username: '', email: '', password: '', mustChangePassword: true },
  });

  const editForm = useForm<z.infer<typeof editUserSchema>>({
    resolver: zodResolver(editUserSchema),
  });

  const resetForm = useForm<z.infer<typeof resetPasswordSchema>>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { newPassword: '', mustChangePassword: true },
  });

  const createMutation = useMutation({
    mutationFn: createAdminUser,
    onSuccess: (res) => {
      invalidateUsers();
      setAddOpen(false);
      createForm.reset({
        name: '',
        username: '',
        email: '',
        password: '',
        mustChangePassword: true,
      });
      toast.success(`User account created for ${res.user.name}`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to create user');
    },
  });

  const editMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: z.infer<typeof editUserSchema> }) =>
      updateAdminUser(id, {
        name: values.name,
        username: values.username,
        email: values.email === '' ? null : values.email,
      }),
    onSuccess: (res) => {
      invalidateUsers();
      setEditingUser(null);
      toast.success(`Updated user ${res.user.name}`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to update user');
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: z.infer<typeof resetPasswordSchema> }) =>
      resetAdminUserPassword(id, values),
    onSuccess: (res) => {
      invalidateUsers();
      setResettingUser(null);
      resetForm.reset({ newPassword: '', mustChangePassword: true });
      toast.success(res.message);
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to reset password');
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateAdminUserStatus(id, isActive),
    onSuccess: (res) => {
      invalidateUsers();
      setStatusTarget(null);
      toast.success(`${res.user.name} has been ${res.user.isActive ? 'activated' : 'deactivated'}`);
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to update account status');
    },
  });

  const openEditDialog = (user: UserDto) => {
    setEditingUser(user);
    editForm.reset({
      name: user.name,
      username: user.username,
      email: user.email ?? '',
    });
  };

  return (
    <>
      <PageHeader
        title="User Management"
        description="Provision investor accounts, inspect allocation summaries, manage account states, and reset credentials."
        breadcrumbs={[{ label: 'Admin', href: '/admin' }, { label: 'User Management' }]}
        actions={
          <Button
            type="button"
            size="sm"
            onClick={() => {
              createForm.reset({
                name: '',
                username: '',
                email: '',
                password: '',
                mustChangePassword: true,
              });
              setAddOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add User
          </Button>
        }
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search name, username, or email..."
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
              value={statusFilter}
              onValueChange={(val: 'all' | 'active' | 'inactive') => {
                setStatusFilter(val);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-40" aria-label="Filter users by status">
                <SelectValue placeholder="Account status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Accounts</SelectItem>
                <SelectItem value="active">Active Only</SelectItem>
                <SelectItem value="inactive">Inactive Only</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <CardContent className="p-0">
          {isError ? (
            <div className="p-4">
              <ErrorState
                message={error instanceof Error ? error.message : 'Unable to load users.'}
                onRetry={() => void refetch()}
              />
            </div>
          ) : isLoading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No users found"
              description="Add user accounts (e.g. Abhay, Ashutosh, Raushan) or adjust your search filter."
              action={
                <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Add User
                </Button>
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Username</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Total Applications</TableHead>
                    <TableHead>Registered</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell className="font-medium text-foreground">{u.name}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        @{u.username}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{u.email ?? '—'}</TableCell>
                      <TableCell>
                        <ActiveStatusBadge isActive={u.isActive} />
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-foreground">
                        {u.totalApplications ?? 0}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-muted-foreground">
                        {formatDate(u.createdAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            title="View user summary"
                            onClick={() => setSummaryUserId(u.id)}
                          >
                            <BarChart3 className="h-3.5 w-3.5" />
                            <span className="sr-only sm:not-sr-only">Summary</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            title="Edit user"
                            onClick={() => openEditDialog(u)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span className="sr-only sm:not-sr-only">Edit</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            title="Reset password"
                            onClick={() => {
                              resetForm.reset({ newPassword: '', mustChangePassword: true });
                              setResettingUser(u);
                            }}
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span className="sr-only sm:not-sr-only">Reset</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className={
                              u.isActive
                                ? 'text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]'
                                : 'text-[var(--status-success-fg)] hover:bg-[var(--status-success-bg)]'
                            }
                            onClick={() => setStatusTarget(u)}
                          >
                            {u.isActive ? (
                              <>
                                <UserX className="h-3.5 w-3.5" />
                                <span className="sr-only sm:not-sr-only">Deactivate</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" />
                                <span className="sr-only sm:not-sr-only">Activate</span>
                              </>
                            )}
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

      {/* Add User Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create User Account</DialogTitle>
            <DialogDescription>
              Create a regular investor account. Users can only view their own IPO requests and
              applicant records.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={createForm.handleSubmit((vals) => createMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="create-user-name">Full Name</Label>
              <Input
                id="create-user-name"
                placeholder="e.g. Ashutosh"
                {...createForm.register('name')}
              />
              {createForm.formState.errors.name ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {createForm.formState.errors.name.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-user-username">Username</Label>
              <Input
                id="create-user-username"
                placeholder="e.g. ashutosh"
                {...createForm.register('username')}
              />
              {createForm.formState.errors.username ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {createForm.formState.errors.username.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-user-email">Email (Optional)</Label>
              <Input
                id="create-user-email"
                type="email"
                placeholder="ashutosh@example.com"
                {...createForm.register('email')}
              />
              {createForm.formState.errors.email ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {createForm.formState.errors.email.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-user-password">Initial Password</Label>
              <Input
                id="create-user-password"
                type="password"
                placeholder="Min 8 chars, upper, lower, digit, symbol"
                {...createForm.register('password')}
              />
              {createForm.formState.errors.password ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {createForm.formState.errors.password.message}
                </p>
              ) : null}
            </div>

            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border accent-[var(--accent-gold)]"
                {...createForm.register('mustChangePassword')}
              />
              Require password change on first login
            </label>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Create User'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit User Dialog */}
      <Dialog open={Boolean(editingUser)} onOpenChange={(open) => !open && setEditingUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit User Account</DialogTitle>
            <DialogDescription>Update profile details for {editingUser?.name}.</DialogDescription>
          </DialogHeader>

          <form
            onSubmit={editForm.handleSubmit(
              (vals) => editingUser && editMutation.mutate({ id: editingUser.id, values: vals }),
            )}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="edit-user-name">Full Name</Label>
              <Input id="edit-user-name" {...editForm.register('name')} />
              {editForm.formState.errors.name ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {editForm.formState.errors.name.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-user-username">Username</Label>
              <Input id="edit-user-username" {...editForm.register('username')} />
              {editForm.formState.errors.username ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {editForm.formState.errors.username.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-user-email">Email (Optional)</Label>
              <Input id="edit-user-email" type="email" {...editForm.register('email')} />
              {editForm.formState.errors.email ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {editForm.formState.errors.email.message}
                </p>
              ) : null}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditingUser(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={editMutation.isPending}>
                {editMutation.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reset Password Dialog */}
      <Dialog
        open={Boolean(resettingUser)}
        onOpenChange={(open) => !open && setResettingUser(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset User Password</DialogTitle>
            <DialogDescription>
              Set a new password for {resettingUser?.name} (@{resettingUser?.username}). Active
              sessions will be signed out immediately.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={resetForm.handleSubmit(
              (vals) =>
                resettingUser &&
                resetPasswordMutation.mutate({ id: resettingUser.id, values: vals }),
            )}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="reset-new-password">New Password</Label>
              <Input
                id="reset-new-password"
                type="password"
                {...resetForm.register('newPassword')}
              />
              {resetForm.formState.errors.newPassword ? (
                <p className="text-xs text-[var(--status-danger)]">
                  {resetForm.formState.errors.newPassword.message}
                </p>
              ) : null}
            </div>

            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border accent-[var(--accent-gold)]"
                {...resetForm.register('mustChangePassword')}
              />
              Require password change on next login
            </label>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setResettingUser(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={resetPasswordMutation.isPending}>
                {resetPasswordMutation.isPending ? 'Resetting...' : 'Reset Password'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* User Summary Dialog */}
      <Dialog
        open={Boolean(summaryUserId)}
        onOpenChange={(open) => !open && setSummaryUserId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>User Application Summary</DialogTitle>
            <DialogDescription>
              Portfolio breakdown across active IPO applications.
            </DialogDescription>
          </DialogHeader>

          {summaryQuery.isLoading ? (
            <div className="py-6 text-center text-xs text-muted-foreground">Loading summary...</div>
          ) : summaryQuery.data ? (
            <div className="space-y-4">
              <div className="rounded-md border border-border bg-subtle/50 p-3.5 text-sm">
                <div className="font-semibold text-foreground">
                  {summaryQuery.data.user.name}{' '}
                  <span className="font-normal text-muted-foreground">
                    (@{summaryQuery.data.user.username})
                  </span>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  Email: {summaryQuery.data.user.email ?? 'Not provided'} &middot; Registered{' '}
                  {formatDate(summaryQuery.data.user.createdAt)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-md border border-border bg-surface p-3">
                  <div className="text-xs text-muted-foreground">Total Applicants</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                    {summaryQuery.data.summary.totalApplications}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-surface p-3">
                  <div className="text-xs text-muted-foreground">Distinct IPOs</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                    {summaryQuery.data.summary.iposAppliedCount}
                  </div>
                </div>
                <div className="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3">
                  <div className="text-xs text-[var(--status-warning-fg)]">Applied</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--status-warning-fg)]">
                    {summaryQuery.data.summary.appliedCount}
                  </div>
                </div>
                <div className="rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-3">
                  <div className="text-xs text-[var(--status-success-fg)]">Allotted</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--status-success-fg)]">
                    {summaryQuery.data.summary.allottedCount}
                  </div>
                </div>
              </div>
              <div className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3">
                <div className="text-xs text-[var(--status-danger-fg)]">Not Allotted</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--status-danger-fg)]">
                  {summaryQuery.data.summary.notAllottedCount}
                </div>
              </div>
            </div>
          ) : (
            <div className="py-4 text-xs text-[var(--status-danger)]">
              Unable to load user summary.
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSummaryUserId(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Activate / Deactivate Confirmation */}
      <AlertDialog
        open={Boolean(statusTarget)}
        onOpenChange={(open) => !open && setStatusTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {statusTarget?.isActive ? 'Deactivate User Account?' : 'Activate User Account?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {statusTarget?.isActive
                ? `Deactivating ${statusTarget.name} (@${statusTarget.username}) will immediately revoke active sessions and prevent login. Historical application records remain preserved.`
                : `Activating ${statusTarget?.name} (@${statusTarget?.username}) will restore login access to their portal dashboard.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={
                statusTarget?.isActive
                  ? 'bg-[var(--status-danger)] text-white hover:opacity-90'
                  : undefined
              }
              onClick={() =>
                statusTarget &&
                statusMutation.mutate({
                  id: statusTarget.id,
                  isActive: !statusTarget.isActive,
                })
              }
            >
              {statusTarget?.isActive ? 'Deactivate Account' : 'Activate Account'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
