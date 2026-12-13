import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

type StatTone = 'default' | 'primary' | 'success' | 'warning' | 'danger';

const TONE_ACCENT: Record<StatTone, string> = {
  default: 'border-t-border-strong',
  primary: 'border-t-gold',
  success: 'border-t-[var(--status-success)]',
  warning: 'border-t-[var(--status-warning)]',
  danger: 'border-t-[var(--status-danger)]',
};

const TONE_ICON_BG: Record<StatTone, string> = {
  default: 'bg-subtle text-muted-foreground',
  primary: 'bg-[var(--accent-gold-soft)] text-gold',
  success: 'bg-[var(--status-success-bg)] text-[var(--status-success)]',
  warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]',
  danger: 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]',
};

interface StatCardProps {
  label: string;
  value: number | string;
  sublabel?: string;
  icon?: LucideIcon;
  tone?: StatTone;
}

export function StatCard({
  label,
  value,
  sublabel,
  icon: Icon,
  tone = 'default',
}: StatCardProps) {
  return (
    <div
      className={cn(
        'group rounded-lg border border-border border-t-2 bg-surface px-4 py-4 shadow-card transition-[border-color,box-shadow,transform] duration-200 ease-out hover:-translate-y-[1px] hover:border-border-strong hover:shadow-elevated motion-reduce:hover:translate-y-0',
        TONE_ACCENT[tone],
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </span>
        {Icon ? (
          <span
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors duration-200',
              TONE_ICON_BG[tone],
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </span>
        ) : null}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
        {value}
      </div>
      {sublabel ? <div className="mt-1 text-xs text-muted-foreground">{sublabel}</div> : null}
    </div>
  );
}
