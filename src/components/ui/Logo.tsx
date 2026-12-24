import { useState } from 'react';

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
  const [imgFailed, setImgFailed] = useState(false);
  const px = typeof size === 'number' ? size : SIZE_MAP[size];
  const renderWordmark = showWordmark ?? !compact;

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <div
        className="shrink-0 flex items-center justify-center overflow-hidden"
        style={{ width: px, height: px }}
      >
        {!imgFailed ? (
          <img
            src="/brand/expensa-logo.webp"
            alt="EXPENSA"
            width={px}
            height={px}
            decoding="async"
            loading="eager"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-contain"
          />
        ) : (
          <div
            className="w-full h-full rounded-[10px] flex items-center justify-center shadow-sm"
            style={{
              background: 'linear-gradient(135deg, #7C5CFF 0%, #5B3BE0 100%)',
            }}
          >
            <svg
              width={Math.round(px * 0.56)}
              height={Math.round(px * 0.56)}
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M4 17L10 11L14 15L20 7"
                stroke="#FFFFFF"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M15 7H20V12"
                stroke="#FFFFFF"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}
      </div>
      {renderWordmark && (
        <span
          className="font-bold tracking-[0.04em] text-[15px]"
          style={{ color: 'var(--text)' }}
        >
          EXPENSA
        </span>
      )}
    </div>
  );
}

export const LedgerLogo = ExpensaLogo;
