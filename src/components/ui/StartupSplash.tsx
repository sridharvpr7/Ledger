import { useEffect, useState } from 'react';
import { ExpensaLogo } from './Logo';

export function StartupSplash({
  authRestoring,
  onComplete,
}: {
  authRestoring: boolean;
  onComplete: () => void;
}) {
  const [phase, setPhase] = useState<'enter' | 'reveal' | 'exit'>('enter');
  const [minTimeElapsed, setMinTimeElapsed] = useState(false);

  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (reducedMotion) {
      setPhase('reveal');
      const t = setTimeout(() => setMinTimeElapsed(true), 350);
      return () => clearTimeout(t);
    }

    const tReveal = setTimeout(() => setPhase('reveal'), 120);
    const tReady = setTimeout(() => setMinTimeElapsed(true), 2100);
    return () => {
      clearTimeout(tReveal);
      clearTimeout(tReady);
    };
  }, [reducedMotion]);

  useEffect(() => {
    if (!minTimeElapsed || authRestoring) return;
    setPhase('exit');
    const tDone = setTimeout(onComplete, reducedMotion ? 100 : 380);
    return () => clearTimeout(tDone);
  }, [minTimeElapsed, authRestoring, onComplete, reducedMotion]);

  return (
    <div
      data-testid="startup-splash"
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      aria-label="EXPENSA startup"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden select-none"
      style={{
        background: '#06070c',
        opacity: phase === 'exit' ? 0 : 1,
        transition: reducedMotion ? 'opacity 0.1s ease' : 'opacity 0.38s ease',
      }}
    >
      {/* Subtle purple ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute rounded-full blur-3xl"
        style={{
          width: 380,
          height: 380,
          background:
            'radial-gradient(circle, rgba(124, 92, 255, 0.32) 0%, rgba(100, 71, 220, 0.12) 45%, rgba(6, 7, 12, 0) 72%)',
          opacity: phase === 'enter' ? 0 : 1,
          transform: phase === 'enter' ? 'scale(0.8)' : 'scale(1)',
          transition: reducedMotion
            ? 'none'
            : 'opacity 0.9s cubic-bezier(0.22, 1, 0.36, 1), transform 1.1s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />

      <div className="relative z-10 flex flex-col items-center text-center px-6">
        {/* Official Logo */}
        <div
          style={{
            opacity: phase === 'enter' ? 0 : 1,
            transform: phase === 'enter' ? 'scale(0.88) translateY(8px)' : 'scale(1) translateY(0)',
            transition: reducedMotion
              ? 'none'
              : 'opacity 0.75s cubic-bezier(0.22, 1, 0.36, 1), transform 0.75s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <ExpensaLogo size="xl" compact />
        </div>

        {/* Brand Name */}
        <h1
          className="mt-5 text-[28px] font-bold tracking-[0.14em] text-white"
          style={{
            opacity: phase === 'enter' ? 0 : 1,
            transform: phase === 'enter' ? 'translateY(10px)' : 'translateY(0)',
            transition: reducedMotion
              ? 'none'
              : 'opacity 0.7s ease 0.35s, transform 0.7s cubic-bezier(0.22, 1, 0.36, 1) 0.35s',
          }}
        >
          EXPENSA
        </h1>

        {/* Tagline */}
        <p
          className="mt-2 text-[14px] font-medium tracking-[0.04em]"
          style={{
            color: '#C4B5FD',
            opacity: phase === 'enter' ? 0 : 1,
            transform: phase === 'enter' ? 'translateY(8px)' : 'translateY(0)',
            transition: reducedMotion
              ? 'none'
              : 'opacity 0.7s ease 0.7s, transform 0.7s cubic-bezier(0.22, 1, 0.36, 1) 0.7s',
          }}
        >
          Every Rupee, Smarter.
        </p>

        {authRestoring && minTimeElapsed && (
          <p className="mt-6 text-[12px]" style={{ color: '#9CA3B9' }}>
            Restoring your workspace…
          </p>
        )}
      </div>
    </div>
  );
}
