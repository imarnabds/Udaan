import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ErrorStateProps {
  message?: string;
  onRetry?: () => void;
}

export function ErrorState({
  message = 'Unable to load records from the server.',
  onRetry,
}: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-6 py-8 text-center">
      <AlertCircle className="mb-2.5 h-6 w-6 text-[var(--status-danger)]" />
      <h3 className="text-sm font-semibold text-[var(--status-danger-fg)]">Failed to load data</h3>
      <p className="mt-1 max-w-md text-xs text-[var(--status-danger-fg)]/85">{message}</p>
      {onRetry ? (
        <Button type="button" variant="outline" size="sm" onClick={onRetry} className="mt-3.5">
          Retry
        </Button>
      ) : null}
    </div>
  );
}
