import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, CheckCheck } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { PaginationControls } from '@/components/PaginationControls';
import { TableSkeleton } from '@/components/TableSkeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  fetchUserNotifications,
  markAllUserNotificationsRead,
  markUserNotificationRead,
} from '@/services/userApi';
import { formatDateTime } from '@/utils/format';

export function UserNotificationsPage() {
  const queryClient = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState<'true' | 'false'>('false');
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['user', 'notifications', { page, unreadOnly }],
    queryFn: () => fetchUserNotifications({ page, limit: 15, unreadOnly }),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['user', 'notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['user', 'dashboard'] });
  };

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markUserNotificationRead(id),
    onSuccess: invalidate,
  });

  const markAllMutation = useMutation({
    mutationFn: markAllUserNotificationsRead,
    onSuccess: () => {
      invalidate();
      toast.success('All notifications marked as read');
    },
  });

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Persistent real-time updates for your IPO requests, published offerings, and applicant records."
        breadcrumbs={[{ label: 'Dashboard', href: '/dashboard' }, { label: 'Notifications' }]}
        actions={
          (data?.unreadCount ?? 0) > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => markAllMutation.mutate()}
              disabled={markAllMutation.isPending}
            >
              <CheckCheck className="h-4 w-4" />
              Mark All as Read
            </Button>
          ) : null
        }
      />

      <Card>
        <div className="flex items-center justify-between border-b border-border p-4">
          <div className="text-xs text-muted-foreground">
            Unread:{' '}
            <span className="font-semibold tabular-nums text-foreground">
              {data?.unreadCount ?? 0}
            </span>
          </div>

          <Select
            value={unreadOnly}
            onValueChange={(val: 'true' | 'false') => {
              setUnreadOnly(val);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-44" aria-label="Filter notifications">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="false">All Notifications</SelectItem>
              <SelectItem value="true">Unread Only</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <CardContent className="p-0">
          {isError ? (
            <div className="p-4">
              <ErrorState
                message={error instanceof Error ? error.message : 'Unable to load notifications.'}
                onRetry={() => void refetch()}
              />
            </div>
          ) : isLoading ? (
            <TableSkeleton rows={4} columns={2} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={Bell}
              title="No notifications"
              description="Status changes and updates made by your administrator will appear here."
            />
          ) : (
            <>
              <div className="divide-y divide-border">
                {data.items.map((n) => (
                  <div
                    key={n.id}
                    className={cn(
                      'flex flex-col gap-2.5 px-5 py-4 transition-colors duration-200 sm:flex-row sm:items-center sm:justify-between',
                      !n.isRead && 'bg-[var(--accent-gold-soft)]',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {!n.isRead ? <Badge variant="primary">Unread</Badge> : null}
                        <span className="text-xs font-medium text-muted-foreground">{n.type}</span>
                      </div>
                      <p className="mt-1.5 text-sm text-foreground">{n.message}</p>
                      <span className="mt-1 block text-xs tabular-nums text-muted-foreground">
                        {formatDateTime(n.createdAt)}
                      </span>
                    </div>

                    {!n.isRead ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => markReadMutation.mutate(n.id)}
                        disabled={markReadMutation.isPending}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Mark Read
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
              <PaginationControls pagination={data.pagination} onPageChange={setPage} />
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}
