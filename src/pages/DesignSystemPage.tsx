import { useState } from 'react';
import { useLedger } from '../store/LedgerContext';
import type { AppRoute } from '../types/ledger';

const TOKENS = [
  { name: 'bg', css: 'var(--bg)' },
  { name: 'side', css: 'var(--side)' },
  { name: 'panel', css: 'var(--panel)' },
  { name: 'field', css: 'var(--field)' },
  { name: 'edge', css: 'var(--edge)' },
  { name: 'text', css: 'var(--text)' },
  { name: 'muted', css: 'var(--muted)' },
  { name: 'accent', css: 'var(--accent)' },
  { name: 'pos', css: 'var(--pos)' },
  { name: 'neg', css: 'var(--neg)' },
];

const PAGES: { label: string; route: AppRoute }[] = [
  { label: 'Overview', route: 'overview' },
  { label: 'Transactions', route: 'transactions' },
  { label: 'Calendar', route: 'calendar' },
  { label: 'Statistics', route: 'statistics' },
  { label: 'Wallets', route: 'wallets' },
  { label: 'Budgets', route: 'budgets' },
  { label: 'Goals', route: 'goals' },
  { label: 'Net worth', route: 'net-worth' },
  { label: 'Investments', route: 'investments' },
  { label: 'Subscriptions', route: 'subscriptions' },
  { label: 'Bills & reminders', route: 'bills' },
  { label: 'Loans & debts', route: 'loans' },
  { label: 'Categories', route: 'categories' },
  { label: 'AI financial insights', route: 'insights' },
  { label: 'Settings', route: 'settings' },
];

export function DesignSystemPage() {
  const { setRoute } = useLedger();
  const [tab, setTab] = useState<'tokens' | 'components' | 'pages'>('tokens');

  return (
    <div className="space-y-5">
      <div
        className="grid grid-cols-3 p-1 rounded-2xl gap-1"
        style={{ background: 'var(--panel)', border: '1px solid var(--edge)' }}
      >
        {(
          [
            { id: 'tokens', label: 'Tokens' },
            { id: 'components', label: 'Components' },
            { id: 'pages', label: 'Page index' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className="rounded-xl min-h-[40px] text-[13.5px]"
            style={{
              background: tab === t.id ? 'var(--accent-solid)' : 'transparent',
              color: tab === t.id ? '#FFFFFF' : 'var(--muted)',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'tokens' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="ledger-card p-5 space-y-3">
            <h2>Theme colors</h2>
            {TOKENS.map((t) => (
              <div key={t.name} className="flex items-center justify-between py-1">
                <span className="text-[13.5px]" style={{ color: 'var(--muted)' }}>
                  {t.name}
                </span>
                <div
                  className="w-8 h-8 rounded-lg"
                  style={{ background: t.css, border: '1px solid var(--edge)' }}
                />
              </div>
            ))}
          </section>

          <section className="ledger-card p-5 space-y-4">
            <h2>Inter · Typography</h2>
            <div className="space-y-2">
              <div className="text-[32px] font-semibold">Ledger · 32px</div>
              <div className="text-[24px] font-semibold">Ledger · 24px</div>
              <div className="text-[18px] font-semibold">Ledger · 18px</div>
              <div className="text-[16px]">Ledger · 16px</div>
              <div className="text-[14px]">Ledger · 14px</div>
              <div className="text-[12px]">Ledger · 12px</div>
            </div>

            <h2 className="pt-4">Spacing</h2>
            <div className="space-y-2">
              {[4, 8, 12, 16, 24, 32, 48].map((px) => (
                <div key={px} className="flex items-center justify-between">
                  <span className="text-[13px]" style={{ color: 'var(--muted)' }}>
                    {px}px
                  </span>
                  <div
                    className="h-2.5 rounded-sm"
                    style={{ width: px, background: 'var(--accent)' }}
                  />
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'components' && (
        <section className="ledger-card p-6 space-y-4 max-w-[540px]">
          <h2>Controls &amp; overlays</h2>
          <button type="button" className="ledger-btn-primary w-full">
            Primary button
          </button>
          <button type="button" className="ledger-btn-secondary w-full">
            Secondary button
          </button>
          <input type="text" placeholder="0.00" className="ledger-field" readOnly />
          <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
            Enter an amount greater than zero.
          </p>
        </section>
      )}

      {tab === 'pages' && (
        <section className="ledger-card p-5">
          <h2 className="mb-3">All application screens</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {PAGES.map((p) => (
              <button
                key={p.route}
                type="button"
                onClick={() => setRoute(p.route)}
                className="ledger-btn-secondary justify-start"
              >
                {p.label}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
