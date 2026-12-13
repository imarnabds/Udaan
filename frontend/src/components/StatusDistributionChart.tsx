import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { LUXURY_EASE } from '@/lib/motion';
import { cn } from '@/lib/utils';

export interface DistributionSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

interface StatusDistributionChartProps {
  title: string;
  subtitle?: string;
  segments: DistributionSegment[];
  emptyText?: string;
  className?: string;
}

export function StatusDistributionChart({
  title,
  subtitle,
  segments,
  emptyText = 'No allocation data recorded yet.',
  className,
}: StatusDistributionChartProps) {
  const prefersReduced = useReducedMotion();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const total = segments.reduce((sum, s) => sum + s.value, 0);

  return (
    <div
      className={cn(
        'rounded-lg border border-border bg-surface p-5 shadow-card transition-[border-color,box-shadow] duration-200',
        className,
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p> : null}
        </div>
        <div className="text-right">
          <span className="text-lg font-semibold tabular-nums text-foreground">{total}</span>
          <span className="ml-1.5 text-[11px] uppercase tracking-wider text-muted-foreground">
            Total
          </span>
        </div>
      </div>

      {total === 0 ? (
        <div className="mt-4 rounded-md border border-dashed border-border bg-subtle/40 px-4 py-5 text-center text-xs text-muted-foreground">
          {emptyText}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {/* Proportional bar with smooth gentle initial fill and zero replay on data updates */}
          <div
            className="flex h-3 w-full overflow-hidden rounded-full bg-subtle p-0.5"
            role="img"
            aria-label={`${title}: ${segments.map((s) => `${s.label} ${s.value}`).join(', ')}`}
          >
            {segments.map((seg) => {
              if (seg.value <= 0) return null;
              const pct = (seg.value / total) * 100;
              const isDimmed = hoveredKey !== null && hoveredKey !== seg.key;

              return (
                <motion.div
                  key={seg.key}
                  initial={prefersReduced ? false : { width: '0%' }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.45, ease: LUXURY_EASE }}
                  onMouseEnter={() => setHoveredKey(seg.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  style={{ backgroundColor: seg.color }}
                  title={`${seg.label}: ${seg.value} (${pct.toFixed(1)}%)`}
                  className={cn(
                    'h-full transition-opacity duration-200 first:rounded-l-full last:rounded-r-full',
                    isDimmed ? 'opacity-40' : 'opacity-100',
                  )}
                />
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {segments.map((seg) => {
              const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
              const isHovered = hoveredKey === seg.key;
              return (
                <div
                  key={seg.key}
                  onMouseEnter={() => setHoveredKey(seg.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  className={cn(
                    'flex items-center justify-between rounded-md border px-3 py-2 text-xs transition-colors duration-150',
                    isHovered
                      ? 'border-[var(--accent-gold-border)] bg-elevated'
                      : 'border-border bg-subtle/35',
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="truncate font-medium text-foreground">{seg.label}</span>
                  </div>
                  <div className="ml-2 shrink-0 tabular-nums">
                    <span className="font-semibold text-foreground">{seg.value}</span>
                    <span className="ml-1 text-muted-foreground">({pct}%)</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
