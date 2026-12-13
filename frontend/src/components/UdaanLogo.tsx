import { cn } from '@/lib/utils';

export type UdaanLogoVariant = 'icon' | 'wordmark' | 'compact';

interface UdaanLogoProps {
  variant?: UdaanLogoVariant;
  showText?: boolean;
  onDark?: boolean;
  tagline?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Custom bird-checkmark emblem combining an ascending checkmark geometry
 * with the swept silhouette of a bird taking flight.
 */
export function UdaanEmblem({
  className,
  onDark = true,
}: {
  className?: string;
  onDark?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      {/* Trailing upper wing — subtle gold depth */}
      <path
        d="M9.1 10.0C11.9 10.6 14.3 12.0 16.4 14.2C14.7 15.0 13.3 16.2 12.1 17.5C11.0 15.1 10.0 12.6 9.1 10.0Z"
        fill="var(--accent-gold)"
        fillOpacity={onDark ? '0.58' : '0.48'}
      />
      {/* Primary ascending checkmark + soaring wing stroke */}
      <path
        d="M4.8 16.6C7.3 16.7 9.5 18.1 11.6 21.1C15.8 15.0 20.9 10.2 27.0 6.6C22.5 10.7 18.2 15.9 13.7 23.7C12.9 25.1 11.0 25.2 10.0 23.9C8.3 21.8 6.6 19.3 4.8 16.6Z"
        fill="var(--accent-gold)"
      />
      {/* Forward soaring crest / beak accent */}
      <path
        d="M21.9 10.7C23.8 10.4 25.5 10.6 27.2 11.3C25.4 12.2 23.7 12.7 22.0 12.9L21.9 10.7Z"
        fill={onDark ? '#F5F1E8' : 'var(--forest-primary)'}
      />
    </svg>
  );
}

export function UdaanLogo({
  variant = 'wordmark',
  showText,
  onDark = true,
  tagline = 'Investor Workspace',
  size = 'md',
  className,
}: UdaanLogoProps) {
  const shouldShowText = showText ?? variant !== 'icon';

  const boxSize =
    size === 'lg' ? 'h-10 w-10' : size === 'sm' ? 'h-8 w-8' : 'h-9 w-9';
  const svgSize =
    size === 'lg' ? 'h-6 w-6' : size === 'sm' ? 'h-5 w-5' : 'h-5 w-5';

  return (
    <div className={cn('inline-flex min-w-0 items-center gap-2.5', className)}>
      <span
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-md border transition-transform duration-180 ease-out',
          boxSize,
          onDark
            ? 'border-[var(--accent-gold-border)] bg-forest-secondary/90 shadow-sm'
            : 'border-[var(--accent-gold-border)] bg-forest shadow-sm',
        )}
      >
        <UdaanEmblem onDark className={svgSize} />
      </span>

      {shouldShowText ? (
        <div className="min-w-0 leading-none">
          <div
            className={cn(
              'truncate font-semibold tracking-tight',
              variant === 'compact' ? 'text-sm' : 'text-[15px]',
              onDark ? 'text-sidebar-foreground' : 'text-foreground',
            )}
          >
            Udaan
          </div>
          {variant !== 'compact' ? (
            <div className="mt-0.5 truncate text-[11px] font-medium tracking-wide text-gold">
              {tagline}
            </div>
          ) : (
            <div className="mt-0.5 truncate text-[10px] font-medium tracking-wide text-gold">
              {tagline}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
