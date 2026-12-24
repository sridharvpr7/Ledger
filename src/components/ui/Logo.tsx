export type LogoSize = 'sm' | 'md' | 'lg' | 'xl' | number;

const SIZE_MAP: Record<Exclude<LogoSize, number>, number> = {
  sm: 28,
  md: 36,
  lg: 52,
  xl: 84,
};

export function ExpensaLogo({
  compact = false,
  size = 'md',
  showWordmark,
  className = '',
}: {
  compact?: boolean;
  size?: LogoSize;
  showWordmark?: boolean;
  className?: string;
}) {
  const px = typeof size === 'number' ? size : SIZE_MAP[size];
  const renderWordmark = showWordmark ?? !compact;

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <img
        src="/brand/expensa-logo.webp"
        alt="EXPENSA"
        width={px}
        height={px}
        decoding="async"
        loading="eager"
        className="shrink-0 object-contain"
      />
      {renderWordmark && (
        <span className="font-bold tracking-[0.04em] text-[15px]" style={{ color: 'var(--text)' }}>
          EXPENSA
        </span>
      )}
    </div>
  );
}

export const LedgerLogo = ExpensaLogo;
