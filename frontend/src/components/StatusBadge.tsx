import { Badge } from '@/components/ui/badge';
import type {
  ApplicationStatus,
  IpoRequestStatus,
  IpoStatus,
  PublicationStatus,
} from '@/types';

const APPLICATION_STATUS_MAP: Record<
  ApplicationStatus,
  { label: string; variant: 'warning' | 'success' | 'danger'; dotColor: string }
> = {
  APPLIED: {
    label: 'Applied',
    variant: 'warning',
    dotColor: 'bg-[var(--status-warning)]',
  },
  ALLOTTED: {
    label: 'Allotted',
    variant: 'success',
    dotColor: 'bg-[var(--status-success)]',
  },
  NOT_ALLOTTED: {
    label: 'Not Allotted',
    variant: 'danger',
    dotColor: 'bg-[var(--status-danger)]',
  },
};

const IPO_STATUS_MAP: Record<
  IpoStatus,
  { label: string; variant: 'primary' | 'success' | 'default' | 'warning' }
> = {
  UPCOMING: { label: 'Upcoming', variant: 'primary' },
  OPEN: { label: 'Open', variant: 'success' },
  CLOSED: { label: 'Closed', variant: 'default' },
  LISTED: { label: 'Listed', variant: 'default' },
};

const PUBLICATION_STATUS_MAP: Record<
  PublicationStatus,
  { label: string; variant: 'success' | 'default'; dotColor: string }
> = {
  PUBLISHED: { label: 'Published', variant: 'success', dotColor: 'bg-[var(--status-success)]' },
  DRAFT: { label: 'Draft', variant: 'default', dotColor: 'bg-muted-foreground' },
};

const REQUEST_STATUS_MAP: Record<
  IpoRequestStatus,
  { label: string; variant: 'warning' | 'success' | 'danger'; dotColor: string }
> = {
  PENDING: { label: 'PENDING', variant: 'warning', dotColor: 'bg-[var(--status-warning)]' },
  APPROVED: { label: 'APPROVED', variant: 'success', dotColor: 'bg-[var(--status-success)]' },
  REJECTED: { label: 'REJECTED', variant: 'danger', dotColor: 'bg-[var(--status-danger)]' },
};

export function ApplicationStatusBadge({ status }: { status: ApplicationStatus }) {
  const config = APPLICATION_STATUS_MAP[status] ?? APPLICATION_STATUS_MAP.APPLIED;
  return (
    <Badge variant={config.variant}>
      <span className={`h-1.5 w-1.5 rounded-full ${config.dotColor}`} />
      {config.label}
    </Badge>
  );
}

export function IpoStatusBadge({ status }: { status: IpoStatus }) {
  const config = IPO_STATUS_MAP[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
}

export function PublicationStatusBadge({ status }: { status: PublicationStatus }) {
  const config = PUBLICATION_STATUS_MAP[status] ?? PUBLICATION_STATUS_MAP.DRAFT;
  return (
    <Badge variant={config.variant}>
      <span className={`h-1.5 w-1.5 rounded-full ${config.dotColor}`} />
      {config.label}
    </Badge>
  );
}

export function RequestStatusBadge({ status }: { status: IpoRequestStatus }) {
  const config = REQUEST_STATUS_MAP[status];
  return (
    <Badge variant={config.variant}>
      <span className={`h-1.5 w-1.5 rounded-full ${config.dotColor}`} />
      {config.label}
    </Badge>
  );
}

export function ActiveStatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <Badge variant={isActive ? 'success' : 'danger'}>
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          isActive ? 'bg-[var(--status-success)]' : 'bg-[var(--status-danger)]'
        }`}
      />
      {isActive ? 'Active' : 'Inactive'}
    </Badge>
  );
}
