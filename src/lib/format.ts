import type { CurrencyCode } from '../types/ledger';

const CURRENCY_RATES_FROM_INR: Record<CurrencyCode, number> = {
  INR: 1,
  USD: 0.012,
  EUR: 0.011,
  GBP: 0.0094,
};

const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

export function convertFromINR(amountInINR: number, currency: CurrencyCode): number {
  return amountInINR * (CURRENCY_RATES_FROM_INR[currency] ?? 1);
}

export function formatMoney(
  amount: number,
  currency: CurrencyCode = 'INR',
  options: { masked?: boolean; signed?: boolean; compact?: boolean } = {},
): string {
  if (options.masked) {
    return `${CURRENCY_SYMBOLS[currency]}•••••`;
  }

  const converted = convertFromINR(amount, currency);
  const abs = Math.abs(converted);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';

  if (options.compact && abs >= 1000) {
    const formattedCompact = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(abs);
    if (options.signed) {
      return `${converted >= 0 ? '+' : '-'}${formattedCompact}`;
    }
    return converted < 0 ? `-${formattedCompact}` : formattedCompact;
  }

  const hasFraction = Math.abs(abs - Math.round(abs)) >= 0.01;
  const formatted = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(abs);

  if (options.signed) {
    return `${converted >= 0 ? '+' : '-'}${formatted}`;
  }
  return converted < 0 ? `-${formatted}` : formatted;
}

export function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  if (!year || !month) return monthKey;
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(
    new Date(year, month - 1, 1),
  );
}

export function formatDateShort(isoOrDate: string): string {
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDayMonth(isoOrDate: string): string {
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
  }).format(d);
}

export function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function toMonthKey(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
