import { useMemo, useState } from 'react';
import { Calendar, ChevronRight, Plus, Search, Trash2 } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatDateShort, formatMoney } from '../lib/format';
import { computeInvestmentSummary } from '../lib/finance';
import { DonutChart } from '../components/ui/Charts';
import { NavLookup } from '../components/investments/NavLookup';
import { Modal } from '../components/ui/Modal';
import {
  DEFAULT_INVESTMENT_TRACKING_SETTINGS,
  type MarketExchange,
  type MutualFundTxKind,
  type StockTxKind,
} from '../features/investments/types/market';
import { getMarketDataProvider } from '../features/investments/services/marketProvider';
import type { CurrencyCode, Investment, InvestmentAssetType } from '../types/ledger';

const TYPE_COLORS: Record<InvestmentAssetType, string> = {
  mutual_fund: '#8B5CF6',
  stock: '#34D399',
  gold: '#FBBF24',
  fixed_deposit: '#60A5FA',
  crypto: '#F472B6',
  other: '#9CA3B9',
};

const TYPE_LABELS: Record<InvestmentAssetType, string> = {
  mutual_fund: 'Mutual funds',
  stock: 'Stocks',
  gold: 'Gold',
  fixed_deposit: 'Fixed deposit',
  crypto: 'Crypto',
  other: 'Other',
};

const TABS = ['Overview', 'Mutual Funds', 'Stocks', 'Transactions', 'Watchlist', 'Analytics'] as const;
type InvestmentTab = (typeof TABS)[number];
type Timeframe = '1M' | '3M' | '6M' | '1Y' | 'ALL';

function getMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'IN';
}

function buildGrowthSeries(investments: Investment[], timeframe: Timeframe) {
  const now = new Date(2026, 11, 24);
  const monthCount =
    timeframe === '1M' ? 2 : timeframe === '3M' ? 4 : timeframe === '6M' ? 7 : timeframe === '1Y' ? 12 : 14;

  const sorted = [...investments].sort((a, b) => a.purchasedAt.localeCompare(b.purchasedAt));
  const points: { label: string; invested: number; value: number }[] = [];

  for (let i = monthCount - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 24);
    const isoCutoff = d.toISOString().slice(0, 10);
    const label = new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit' }).format(d);

    let invested = 0;
    let value = 0;
    for (const inv of sorted) {
      if (inv.purchasedAt <= isoCutoff) {
        invested += inv.investedAmount;
        // Use currentValue at the latest point, and interpolate smoothly from cost for prior months
        const isLatest = i === 0;
        if (isLatest) {
          value += inv.currentValue;
        } else {
          const progress = (monthCount - 1 - i) / Math.max(1, monthCount - 1);
          value += inv.investedAmount + (inv.currentValue - inv.investedAmount) * progress;
        }
      }
    }
    points.push({ label, invested: Math.round(invested), value: Math.round(value) });
  }
  return points;
}

function PortfolioGrowthChart({
  investments,
  currency,
  masked,
}: {
  investments: Investment[];
  currency: CurrencyCode;
  masked: boolean;
}) {
  const [timeframe, setTimeframe] = useState<Timeframe>('6M');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const points = useMemo(() => buildGrowthSeries(investments, timeframe), [investments, timeframe]);

  const width = 620;
  const height = 220;
  const padLeft = 50;
  const padRight = 18;
  const padTop = 14;
  const padBottom = 28;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const allVals = points.flatMap((p) => [p.value, p.invested]);
  const rawMax = Math.max(1, ...allVals);
  const rawMin = Math.min(...allVals.filter((v) => v > 0), 0);
  const minVal = rawMin > 0 ? Math.floor((rawMin * 0.85) / 10000) * 10000 : 0;
  const maxVal = Math.ceil((rawMax * 1.08) / 10000) * 10000 || 100000;
  const span = Math.max(1, maxVal - minVal);

  const toX = (i: number) =>
    points.length <= 1 ? padLeft + innerW / 2 : padLeft + (i / (points.length - 1)) * innerW;
  const toY = (v: number) => padTop + innerH - ((v - minVal) / span) * innerH;

  const valuePts = points.map((p, i) => ({ x: toX(i), y: toY(p.value) }));
  const investedPts = points.map((p, i) => ({ x: toX(i), y: toY(p.invested) }));

  const valueLine = valuePts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
  const investedLine = investedPts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
  const baseline = padTop + innerH;
  const valueArea =
    valuePts.length > 0
      ? `${valueLine} L ${valuePts[valuePts.length - 1].x} ${baseline} L ${valuePts[0].x} ${baseline} Z`
      : '';

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <section className="lg:col-span-7 ledger-card p-5 md:p-6 flex flex-col justify-between">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2>Portfolio growth</h2>
        <span
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] tabular-nums"
          style={{ background: 'var(--field)', border: '1px solid var(--edge)', color: 'var(--muted)' }}
        >
          24 - 12 - 2026 <Calendar size={13} />
        </span>
      </div>

      <div className="flex items-center gap-1.5 mb-3">
        {(['1M', '3M', '6M', '1Y', 'ALL'] as const).map((tf) => {
          const active = timeframe === tf;
          return (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className="min-h-0 px-3 py-1.5 rounded-lg text-[12px] font-medium"
              style={{
                background: active ? 'var(--accent-soft)' : 'transparent',
                color: active ? 'var(--accent)' : 'var(--muted)',
              }}
            >
              {tf}
            </button>
          );
        })}
      </div>

      {investments.length === 0 ? (
        <div
          className="rounded-xl p-6 text-center text-[13px] my-4"
          style={{ background: 'var(--field)', color: 'var(--muted)' }}
        >
          Add holdings to visualize your recorded portfolio growth.
        </div>
      ) : (
        <div className="relative w-full">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
            <defs>
              <linearGradient id="pg-value-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {ticks.map((t) => {
              const val = minVal + span * t;
              const y = toY(val);
              return (
                <g key={t}>
                  <line
                    x1={padLeft}
                    x2={width - padRight}
                    y1={y}
                    y2={y}
                    stroke="var(--edge)"
                    strokeWidth="1"
                    strokeDasharray={t === 0 ? undefined : '3 3'}
                  />
                  <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="11" fill="var(--muted)">
                    {masked ? '••' : formatMoney(val, currency, { compact: true })}
                  </text>
                </g>
              );
            })}

            {valueArea && <path d={valueArea} fill="url(#pg-value-grad)" />}
            {investedLine && (
              <path
                d={investedLine}
                fill="none"
                stroke="#34D399"
                strokeWidth="2"
                strokeDasharray="4 4"
                strokeLinecap="round"
              />
            )}
            {valueLine && (
              <path d={valueLine} fill="none" stroke="#8B5CF6" strokeWidth="2.4" strokeLinecap="round" />
            )}

            {points.map((p, i) => {
              const x = toX(i);
              return (
                <g key={p.label}>
                  <text x={x} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">
                    {p.label}
                  </text>
                  <rect
                    x={x - 24}
                    y={padTop}
                    width={48}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setHoverIdx(i)}
                    onMouseLeave={() => setHoverIdx(null)}
                  />
                  {hoverIdx === i && (
                    <>
                      <line x1={x} x2={x} y1={padTop} y2={baseline} stroke="var(--edge)" strokeWidth="1.5" />
                      <circle cx={x} cy={valuePts[i].y} r="4.5" fill="#8B5CF6" stroke="var(--panel)" strokeWidth="2" />
                      <circle
                        cx={x}
                        cy={investedPts[i].y}
                        r="4"
                        fill="#34D399"
                        stroke="var(--panel)"
                        strokeWidth="2"
                      />
                    </>
                  )}
                </g>
              );
            })}
          </svg>

          {hoverIdx !== null && points[hoverIdx] && (
            <div className="finance-chart-tooltip absolute top-2 right-2 rounded-xl px-3 py-2 text-xs pointer-events-none">
              <div className="font-semibold mb-1">{points[hoverIdx].label}</div>
              <div className="flex items-center gap-2" style={{ color: '#A791FF' }}>
                <span>Value:</span>
                <span className="tabular-nums font-medium">
                  {formatMoney(points[hoverIdx].value, currency, { masked })}
                </span>
              </div>
              <div className="flex items-center gap-2" style={{ color: '#34D399' }}>
                <span>Invested:</span>
                <span className="tabular-nums font-medium">
                  {formatMoney(points[hoverIdx].invested, currency, { masked })}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-3 space-y-1.5">
        <div className="flex items-center gap-4 text-[12px]" style={{ color: 'var(--muted)' }}>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#8B5CF6]" /> Value
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#34D399]" /> Invested
          </span>
        </div>
        <p className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
          Recorded history · Manual assets use cost until valued.
        </p>
      </div>
    </section>
  );
}

export function InvestmentsPage({
  addOpen,
  onOpenAdd,
  onCloseAdd,
}: {
  addOpen: boolean;
  onOpenAdd: () => void;
  onCloseAdd: () => void;
}) {
  const {
    data,
    addInvestment,
    updateInvestmentValue,
    deleteInvestment,
    addInvestmentTransaction,
    addToWatchlist,
    removeFromWatchlist,
  } = useLedger();

  const invTracking = data.investmentTracking ?? DEFAULT_INVESTMENT_TRACKING_SETTINGS;
  const marketProvider = getMarketDataProvider();
  const invTransactions = data.investmentTransactions ?? [];
  const watchlist = data.stockWatchlist ?? [];

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txAssetClass, setTxAssetClass] = useState<'mutual_fund' | 'stock'>('mutual_fund');
  const [txKind, setTxKind] = useState<MutualFundTxKind | StockTxKind>('purchase');
  const [txName, setTxName] = useState('');
  const [txSymbol, setTxSymbol] = useState('');
  const [txExchange, setTxExchange] = useState<MarketExchange>('NSE');
  const [txUnits, setTxUnits] = useState('');
  const [txPrice, setTxPrice] = useState('');
  const [txFees, setTxFees] = useState('0');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txNotes, setTxNotes] = useState('');
  const [txError, setTxError] = useState<string | null>(null);

  const [watchSymbol, setWatchSymbol] = useState('');
  const [watchName, setWatchName] = useState('');
  const [watchExchange, setWatchExchange] = useState<MarketExchange>('NSE');

  const [name, setName] = useState('');
  const [assetType, setAssetType] = useState<InvestmentAssetType>('mutual_fund');
  const [investedAmount, setInvestedAmount] = useState('');
  const [currentValue, setCurrentValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [newVal, setNewVal] = useState('');
  const [tab, setTab] = useState<InvestmentTab>('Overview');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | InvestmentAssetType>('all');
  const [sort, setSort] = useState<'value' | 'name' | 'return'>('value');
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;
  const summary = computeInvestmentSummary(data.investments);

  const visibleHoldings = data.investments
    .filter(
      (inv) =>
        (tab !== 'Stocks' || inv.assetType === 'stock') &&
        (tab !== 'Mutual Funds' || inv.assetType === 'mutual_fund') &&
        (typeFilter === 'all' || inv.assetType === typeFilter) &&
        inv.name.toLowerCase().includes(search.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name)
        : sort === 'return'
          ? b.currentValue - b.investedAmount - (a.currentValue - a.investedAmount)
          : b.currentValue - a.currentValue,
    );

  const monthlyInvested = Object.entries(
    data.investments.reduce<Record<string, number>>((months, inv) => {
      const month = inv.purchasedAt.slice(0, 7);
      if (month) months[month] = (months[month] ?? 0) + inv.investedAmount;
      return months;
    }, {}),
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12);

  // Group allocation by asset type for clean DonutChart matching Figma
  const allocationByType = useMemo(() => {
    const map = new Map<InvestmentAssetType, number>();
    for (const inv of data.investments) {
      map.set(inv.assetType, (map.get(inv.assetType) ?? 0) + inv.currentValue);
    }
    return Array.from(map.entries())
      .map(([type, value]) => ({
        type,
        label: TYPE_LABELS[type],
        value,
        percentage: summary.currentValue > 0 ? Math.round((value / summary.currentValue) * 100) : 0,
        color: TYPE_COLORS[type],
        sublabel: formatMoney(value, currency, { masked }),
      }))
      .sort((a, b) => b.value - a.value);
  }, [data.investments, summary.currentValue, currency, masked]);

  const openHolding = () => {
    if (tab === 'Stocks') setAssetType('stock');
    if (tab === 'Mutual Funds') setAssetType('mutual_fund');
    onOpenAdd();
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const inv = Number(investedAmount);
    const cur = Number(currentValue || investedAmount);
    if (!name.trim()) {
      setError('Enter a holding name.');
      return;
    }
    if (!Number.isFinite(inv) || inv <= 0 || !Number.isFinite(cur) || cur < 0) {
      setError('Enter valid investment amounts.');
      return;
    }
    addInvestment({
      name: name.trim(),
      assetType,
      investedAmount: inv,
      currentValue: cur,
      purchasedAt: purchaseDate,
    });
    setName('');
    setInvestedAmount('');
    setCurrentValue('');
    setError(null);
    onCloseAdd();
  };

  const handleUpdateVal = (e: React.FormEvent) => {
    e.preventDefault();
    const v = Number(newVal);
    if (!editingId || !Number.isFinite(v) || v < 0) return;
    updateInvestmentValue(editingId, v);
    setEditingId(null);
    setNewVal('');
  };

  const holdingsTitle =
    tab === 'Stocks' ? 'Stocks' : tab === 'Mutual Funds' ? 'Mutual funds' : 'All holdings';
  const addLabel =
    tab === 'Stocks' ? 'Add stock' : tab === 'Mutual Funds' ? 'Add mutual fund' : 'Add investment';

  return (
    <div className="space-y-5 investment-workspace">
      {/* Underline Tabs */}
      <nav aria-label="Investment sections" className="investment-tabs">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            aria-current={tab === item ? 'page' : undefined}
            onClick={() => {
              setTab(item);
              setSearch('');
              setTypeFilter('all');
            }}
          >
            {item}
          </button>
        ))}
      </nav>

      {/* Honest Data Disclaimer Strip */}
      <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--muted)' }}>
        <span
          className="px-2 py-0.5 rounded-md font-medium text-[11px]"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          Manual valuations
        </span>
        <span>Recorded holdings · Quotes in {currency} · Live market feed not connected</span>
      </div>

      {/* 5-Column KPI Summary Strip */}
      <section className="ledger-card p-4 md:p-5">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div
            className="col-span-2 lg:col-span-1 rounded-xl p-3.5"
            style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
          >
            <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Portfolio value
            </div>
            <div className="text-[22px] font-bold tabular-nums mt-1">
              {formatMoney(summary.currentValue, currency, { masked })}
            </div>
          </div>

          <div
            className="rounded-xl p-3.5"
            style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
          >
            <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Total invested
            </div>
            <div className="text-[20px] font-bold tabular-nums mt-1">
              {formatMoney(summary.invested, currency, { masked })}
            </div>
          </div>

          <div
            className="rounded-xl p-3.5"
            style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
          >
            <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Total P&amp;L
            </div>
            <div
              className="text-[20px] font-bold tabular-nums mt-1"
              style={{ color: summary.profitLoss >= 0 ? 'var(--pos)' : 'var(--neg)' }}
            >
              {formatMoney(summary.profitLoss, currency, { masked, signed: true })}
            </div>
          </div>

          <div
            className="rounded-xl p-3.5"
            style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
          >
            <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Overall return
            </div>
            <strong
              className="block text-[20px] tabular-nums mt-1"
              style={{ color: summary.profitLoss >= 0 ? 'var(--pos)' : 'var(--neg)' }}
            >
              {masked || !summary.invested
                ? '—'
                : `${summary.profitLoss >= 0 ? '+' : ''}${summary.returnPct.toFixed(2)}%`}
            </strong>
          </div>

          <div
            className="rounded-xl p-3.5"
            style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
          >
            <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Day change · Stocks
            </div>
            <div className="text-[20px] font-bold tabular-nums mt-1" style={{ color: 'var(--muted)' }}>
              —
            </div>
          </div>
        </div>
      </section>

      {/* Charts Row: Portfolio Growth + Portfolio Allocation */}
      {(tab === 'Overview' || tab === 'Analytics') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <PortfolioGrowthChart investments={data.investments} currency={currency} masked={masked} />

          <section className="lg:col-span-5 ledger-card p-5 md:p-6 flex flex-col justify-between">
            <h2 className="mb-4">Portfolio allocation</h2>
            <DonutChart
              slices={allocationByType}
              centerValue={formatMoney(summary.currentValue, currency, { masked })}
              emptyText="No holdings yet."
            />
          </section>
        </div>
      )}

      {/* Holdings Table (Desktop) & Cards (Mobile) */}
      {(tab === 'Overview' || tab === 'Stocks' || tab === 'Mutual Funds') && (
        <section className="ledger-card p-5 md:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2>{holdingsTitle}</h2>
              <span
                className="text-[12px] font-medium px-2 py-0.5 rounded-full tabular-nums"
                style={{ background: 'var(--field)', color: 'var(--muted)' }}
              >
                {visibleHoldings.length}
              </span>
            </div>
            <button
              type="button"
              onClick={openHolding}
              className="min-h-0 text-[13px] font-medium"
              style={{ color: 'var(--accent)' }}
            >
              <Plus size={15} /> {addLabel}
            </button>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--muted)' }}
              />
              <input
                aria-label="Search holdings"
                placeholder="Search holdings"
                className="ledger-field pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            {tab === 'Overview' && (
              <select
                aria-label="Filter by asset type"
                className="ledger-field w-auto min-w-[140px]"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | InvestmentAssetType)}
              >
                <option value="all">All asset types</option>
                <option value="mutual_fund">Mutual funds</option>
                <option value="stock">Stocks</option>
                <option value="gold">Gold</option>
                <option value="fixed_deposit">Fixed deposit</option>
                <option value="crypto">Crypto</option>
                <option value="other">Other</option>
              </select>
            )}

            <select
              aria-label="Sort holdings"
              className="ledger-field w-auto min-w-[140px]"
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
            >
              <option value="value">Sort: Value</option>
              <option value="name">Sort: Name</option>
              <option value="return">Sort: Profit / loss</option>
            </select>
          </div>

          {visibleHoldings.length === 0 ? (
            <p className="py-6 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
              No matching holdings. Add a holding to get started.
            </p>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr
                      className="text-[11.5px] font-medium border-b"
                      style={{ color: 'var(--muted)', borderColor: 'var(--edge)' }}
                    >
                      <th className="py-2.5 pr-3 font-medium">Investment</th>
                      <th className="py-2.5 px-3 font-medium text-right">Purchased</th>
                      <th className="py-2.5 px-3 font-medium text-right">Valuation</th>
                      <th className="py-2.5 px-3 font-medium text-right">Invested</th>
                      <th className="py-2.5 px-3 font-medium text-right">Current value</th>
                      <th className="py-2.5 pl-3 font-medium text-right">Total P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--edge)' }}>
                    {visibleHoldings.map((inv) => {
                      const pl = inv.currentValue - inv.investedAmount;
                      const pct = inv.investedAmount > 0 ? (pl / inv.investedAmount) * 100 : 0;
                      const color = TYPE_COLORS[inv.assetType];
                      return (
                        <tr key={inv.id} className="group transition-colors">
                          <td className="py-3.5 pr-3">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(inv.id);
                                setNewVal(String(inv.currentValue));
                              }}
                              className="flex items-center gap-3 text-left min-h-0 w-full justify-start"
                              style={{ color: 'var(--text)' }}
                            >
                              <span
                                className="w-9 h-9 rounded-xl flex items-center justify-center text-[12px] font-bold shrink-0"
                                style={{ background: `${color}22`, color }}
                              >
                                {getMonogram(inv.name)}
                              </span>
                              <div className="min-w-0">
                                <div className="text-[13.5px] font-medium truncate">{inv.name}</div>
                                <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                                  {TYPE_LABELS[inv.assetType]} · Manual
                                </div>
                              </div>
                            </button>
                          </td>
                          <td className="py-3.5 px-3 text-right text-[13px] tabular-nums" style={{ color: 'var(--muted)' }}>
                            {formatDateShort(inv.purchasedAt)}
                          </td>
                          <td className="py-3.5 px-3 text-right text-[12.5px]" style={{ color: 'var(--muted)' }}>
                            Manual
                          </td>
                          <td className="py-3.5 px-3 text-right text-[13.5px] tabular-nums">
                            {formatMoney(inv.investedAmount, currency, { masked })}
                          </td>
                          <td className="py-3.5 px-3 text-right text-[13.5px] font-semibold tabular-nums">
                            {formatMoney(inv.currentValue, currency, { masked })}
                          </td>
                          <td className="py-3.5 pl-3 text-right">
                            <div className="inline-flex items-center gap-2 justify-end">
                              <div>
                                <div
                                  className="text-[13.5px] font-semibold tabular-nums"
                                  style={{ color: pl >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                                >
                                  {formatMoney(pl, currency, { masked, signed: true })}
                                </div>
                                <div
                                  className="text-[11.5px] tabular-nums"
                                  style={{ color: pl >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                                >
                                  {masked ? '••' : `${pl >= 0 ? '+' : ''}${pct.toFixed(2)}%`}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(inv.id);
                                  setNewVal(String(inv.currentValue));
                                }}
                                aria-label={`Update ${inv.name}`}
                                className="w-7 h-7 min-h-0 rounded-lg"
                                style={{ color: 'var(--muted)' }}
                              >
                                <ChevronRight size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteInvestment(inv.id)}
                                aria-label={`Delete ${inv.name}`}
                                className="w-7 h-7 min-h-0 rounded-lg opacity-60 hover:opacity-100"
                                style={{ color: 'var(--neg)' }}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List */}
              <div className="md:hidden space-y-3">
                {visibleHoldings.map((inv) => {
                  const pl = inv.currentValue - inv.investedAmount;
                  const pct = inv.investedAmount > 0 ? (pl / inv.investedAmount) * 100 : 0;
                  const color = TYPE_COLORS[inv.assetType];
                  return (
                    <div
                      key={inv.id}
                      className="rounded-xl p-3.5 space-y-3"
                      style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(inv.id);
                            setNewVal(String(inv.currentValue));
                          }}
                          className="flex items-center gap-2.5 text-left min-h-0 flex-1 justify-start"
                          style={{ color: 'var(--text)' }}
                        >
                          <span
                            className="w-9 h-9 rounded-xl flex items-center justify-center text-[12px] font-bold shrink-0"
                            style={{ background: `${color}22`, color }}
                          >
                            {getMonogram(inv.name)}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[13.5px] font-semibold truncate">{inv.name}</div>
                            <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                              {TYPE_LABELS[inv.assetType]} · Manual
                            </div>
                          </div>
                        </button>
                        <div className="text-right shrink-0">
                          <div
                            className="text-[13px] font-semibold tabular-nums"
                            style={{ color: pl >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                          >
                            {formatMoney(pl, currency, { masked, signed: true })}
                          </div>
                          <div
                            className="text-[11px] tabular-nums"
                            style={{ color: pl >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                          >
                            {masked ? '••' : `${pl >= 0 ? '+' : ''}${pct.toFixed(2)}%`}
                          </div>
                        </div>
                      </div>

                      <div
                        className="grid grid-cols-3 gap-2 pt-2.5 border-t text-[11.5px]"
                        style={{ borderColor: 'var(--edge)' }}
                      >
                        <div>
                          <div style={{ color: 'var(--muted)' }}>Purchased</div>
                          <div className="font-medium mt-0.5 tabular-nums">{formatDateShort(inv.purchasedAt)}</div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--muted)' }}>Invested</div>
                          <div className="font-medium mt-0.5 tabular-nums">
                            {formatMoney(inv.investedAmount, currency, { masked })}
                          </div>
                        </div>
                        <div className="text-right">
                          <div style={{ color: 'var(--muted)' }}>Value</div>
                          <div className="font-semibold mt-0.5 tabular-nums">
                            {formatMoney(inv.currentValue, currency, { masked })}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(inv.id);
                            setNewVal(String(inv.currentValue));
                          }}
                          className="ledger-btn-secondary min-h-[34px] text-[12px] px-3"
                        >
                          Update value
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteInvestment(inv.id)}
                          aria-label={`Delete ${inv.name}`}
                          className="w-8 h-8 min-h-0 rounded-lg"
                          style={{ color: 'var(--neg)', background: 'var(--neg-soft)' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {/* Official AMFI NAV Lookup (preserved on Overview & Mutual Funds when enabled) */}
      {invTracking.mutualFundsEnabled && (tab === 'Overview' || tab === 'Mutual Funds') && (
        <NavLookup />
      )}

      {/* Transactions Tab */}
      {tab === 'Transactions' && (
        <section className="ledger-card p-5 md:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2>Investment transactions</h2>
              <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
                Tracking records only — EXPENSA does not execute broker trades.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTxModalOpen(true)}
              className="ledger-btn-primary min-h-[38px] text-[13px]"
            >
              <Plus size={15} /> Record transaction
            </button>
          </div>
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--muted)' }}
            />
            <input
              aria-label="Search investment entries"
              placeholder="Search entries"
              className="ledger-field pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {invTransactions.length === 0 && visibleHoldings.length === 0 ? (
            <p className="py-6 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
              No matching investment entries.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
              {invTransactions
                .filter(
                  (t) =>
                    t.name.toLowerCase().includes(search.trim().toLowerCase()) ||
                    t.symbolOrCode.toLowerCase().includes(search.trim().toLowerCase()),
                )
                .map((t) => (
                  <div key={t.id} data-interactive-row className="flex items-center justify-between gap-3 py-3 px-2 -mx-2 rounded-xl">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-[12px] font-bold shrink-0"
                        style={{
                          background: `${TYPE_COLORS[t.assetClass === 'stock' ? 'stock' : 'mutual_fund']}22`,
                          color: TYPE_COLORS[t.assetClass === 'stock' ? 'stock' : 'mutual_fund'],
                        }}
                      >
                        {getMonogram(t.name)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[14px] font-medium truncate">
                          {t.name}{' '}
                          <span className="text-[11.5px] uppercase" style={{ color: 'var(--muted)' }}>
                            · {t.kind.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
                          {formatDateShort(t.txDate)} · {t.units} units @ {formatMoney(t.pricePerUnit, currency, { masked })}
                          {t.exchange ? ` · ${t.exchange}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="text-[14px] font-semibold tabular-nums shrink-0">
                      {formatMoney(t.totalAmount, currency, { masked })}
                    </span>
                  </div>
                ))}
              {[...visibleHoldings]
                .sort((a, b) => b.purchasedAt.localeCompare(a.purchasedAt))
                .map((inv) => {
                  const color = TYPE_COLORS[inv.assetType];
                  return (
                    <div key={inv.id} data-interactive-row className="flex items-center justify-between gap-3 py-3 px-2 -mx-2 rounded-xl">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-[12px] font-bold shrink-0"
                          style={{ background: `${color}22`, color }}
                        >
                          {getMonogram(inv.name)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[14px] font-medium truncate">{inv.name}</div>
                          <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
                            {formatDateShort(inv.purchasedAt)} · {TYPE_LABELS[inv.assetType]} · Recorded holding
                          </p>
                        </div>
                      </div>
                      <span className="text-[14px] font-semibold tabular-nums shrink-0">
                        {formatMoney(inv.investedAmount, currency, { masked })}
                      </span>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      )}

      {/* Watchlist Tab */}
      {tab === 'Watchlist' && (
        <section className="ledger-card p-5 md:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2>Stock watchlist</h2>
              <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
                {marketProvider.isConfigured
                  ? 'Quotes reflect configured provider mode.'
                  : 'Provider unavailable: live/delayed NSE & BSE quotes require authorized TrueData configuration.'}
              </p>
            </div>
            <span
              className="text-[11px] font-medium px-2.5 py-1 rounded-full"
              style={{ background: 'var(--field)', color: 'var(--muted)' }}
            >
              {marketProvider.isConfigured ? 'Connected' : 'Not configured'}
            </span>
          </div>

          {!invTracking.nseEnabled && !invTracking.bseEnabled ? (
            <div className="rounded-xl p-4 text-[13px]" style={{ background: 'var(--field)', color: 'var(--muted)' }}>
              Both NSE and BSE tracking are currently turned off in Settings → Investments → Market tracking.
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!watchSymbol.trim() || !watchName.trim()) return;
                addToWatchlist({
                  symbol: watchSymbol.trim().toUpperCase(),
                  name: watchName.trim(),
                  exchange: watchExchange,
                });
                setWatchSymbol('');
                setWatchName('');
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-2.5"
            >
              <input
                aria-label="Stock symbol"
                placeholder="Symbol (e.g. INFY)"
                className="ledger-field"
                value={watchSymbol}
                onChange={(e) => setWatchSymbol(e.target.value)}
              />
              <input
                aria-label="Company name"
                placeholder="Company name"
                className="ledger-field sm:col-span-2"
                value={watchName}
                onChange={(e) => setWatchName(e.target.value)}
              />
              <div className="flex gap-2">
                <select
                  aria-label="Watchlist exchange"
                  className="ledger-field"
                  value={watchExchange}
                  onChange={(e) => setWatchExchange(e.target.value as MarketExchange)}
                >
                  {invTracking.nseEnabled && <option value="NSE">NSE</option>}
                  {invTracking.bseEnabled && <option value="BSE">BSE</option>}
                </select>
                <button type="submit" className="ledger-btn-primary shrink-0">
                  <Plus size={15} /> Add
                </button>
              </div>
            </form>
          )}

          {watchlist.length === 0 ? (
            <p className="py-4 text-[13px]" style={{ color: 'var(--muted)' }}>
              No symbols in your watchlist yet.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
              {watchlist.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[14px] font-medium">
                      {item.symbol}{' '}
                      <span className="text-[11.5px] px-1.5 py-0.5 rounded" style={{ background: 'var(--field)', color: 'var(--muted)' }}>
                        {item.exchange}
                      </span>
                    </div>
                    <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                      {item.name} · Quote unavailable
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFromWatchlist(item.id)}
                    aria-label={`Remove ${item.symbol} from watchlist`}
                    className="w-8 h-8 min-h-0 rounded-lg"
                    style={{ color: 'var(--neg)' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Analytics Tab Bottom Row: Monthly Contributions & Asset Performance */}
      {tab === 'Analytics' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="ledger-card p-5 md:p-6 space-y-3">
            <div>
              <h2>Monthly contributions</h2>
              <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
                Recorded purchase amounts by month.
              </p>
            </div>
            {monthlyInvested.length === 0 ? (
              <p className="text-[13px]" style={{ color: 'var(--muted)' }}>
                No purchases recorded.
              </p>
            ) : (
              <div className="space-y-3">
                {monthlyInvested.map(([month, amount]) => {
                  const maxMonthly = Math.max(...monthlyInvested.map(([, value]) => value));
                  return (
                    <div key={month}>
                      <div className="flex justify-between gap-2 text-[13px]">
                        <span>{month}</span>
                        <strong className="tabular-nums">{formatMoney(amount, currency, { masked })}</strong>
                      </div>
                      <div className="h-2 rounded-full mt-1.5 overflow-hidden" style={{ background: 'var(--field)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            background: 'var(--accent)',
                            width: `${maxMonthly > 0 ? (amount / maxMonthly) * 100 : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="ledger-card p-5 md:p-6 space-y-3">
            <h2>Asset performance</h2>
            {data.investments.length === 0 ? (
              <p className="text-[13px]" style={{ color: 'var(--muted)' }}>
                Add holdings to see performance.
              </p>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
                {[...data.investments]
                  .sort((a, b) => b.currentValue - b.investedAmount - (a.currentValue - a.investedAmount))
                  .map((inv) => {
                    const pl = inv.currentValue - inv.investedAmount;
                    return (
                      <div key={inv.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-medium truncate">{inv.name}</div>
                          <div className="text-[11.5px] tabular-nums" style={{ color: 'var(--muted)' }}>
                            {formatMoney(inv.currentValue, currency, { masked })} current value
                          </div>
                        </div>
                        <strong
                          className="text-[13.5px] tabular-nums shrink-0"
                          style={{ color: pl >= 0 ? 'var(--pos)' : 'var(--neg)' }}
                        >
                          {formatMoney(pl, currency, { masked, signed: true })}
                        </strong>
                      </div>
                    );
                  })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Mobile Floating Action Button */}
      <button
        type="button"
        onClick={openHolding}
        aria-label={addLabel}
        className="fixed bottom-20 right-4 z-30 lg:hidden w-14 h-14 min-h-0 rounded-full text-white shadow-lg"
        style={{
          background: 'var(--accent-solid)',
          boxShadow: '0 8px 24px rgba(100, 71, 220, 0.45)',
        }}
      >
        <Plus size={22} />
      </button>

      {/* Record Investment Transaction Modal */}
      <Modal open={txModalOpen} onClose={() => setTxModalOpen(false)} title="Record investment transaction">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const units = Number(txUnits);
            const pricePerUnit = Number(txPrice);
            const fees = Number(txFees || 0);
            if (!txName.trim() || !txSymbol.trim()) {
              setTxError('Enter investment name and scheme code / symbol.');
              return;
            }
            if (!Number.isFinite(units) || units <= 0 || !Number.isFinite(pricePerUnit) || pricePerUnit < 0) {
              setTxError('Enter valid units/quantity and price.');
              return;
            }
            const totalAmount = Math.round((units * pricePerUnit + (Number.isFinite(fees) ? fees : 0)) * 100) / 100;
            addInvestmentTransaction({
              assetClass: txAssetClass,
              kind: txKind,
              name: txName.trim(),
              symbolOrCode: txSymbol.trim().toUpperCase(),
              exchange: txAssetClass === 'stock' ? txExchange : undefined,
              units,
              pricePerUnit,
              fees: Number.isFinite(fees) && fees > 0 ? fees : 0,
              totalAmount,
              txDate,
              notes: txNotes.trim() || undefined,
            });
            setTxName('');
            setTxSymbol('');
            setTxUnits('');
            setTxPrice('');
            setTxFees('0');
            setTxNotes('');
            setTxError(null);
            setTxModalOpen(false);
          }}
          className="space-y-3.5"
        >
          <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Tracking record only — not a broker-executed trade.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] mb-1" style={{ color: 'var(--muted)' }}>
                Asset class
              </label>
              <select
                value={txAssetClass}
                onChange={(e) => {
                  const next = e.target.value as 'mutual_fund' | 'stock';
                  setTxAssetClass(next);
                  setTxKind(next === 'mutual_fund' ? 'purchase' : 'buy');
                }}
                className="ledger-field"
              >
                <option value="mutual_fund">Mutual fund</option>
                <option value="stock">Stock</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] mb-1" style={{ color: 'var(--muted)' }}>
                Type
              </label>
              <select
                value={txKind}
                onChange={(e) => setTxKind(e.target.value as MutualFundTxKind | StockTxKind)}
                className="ledger-field"
              >
                {txAssetClass === 'mutual_fund' ? (
                  <>
                    <option value="purchase">Purchase</option>
                    <option value="sip">SIP</option>
                    <option value="additional_purchase">Additional purchase</option>
                    <option value="redemption">Redemption</option>
                  </>
                ) : (
                  <>
                    <option value="buy">Buy</option>
                    <option value="sell">Sell</option>
                  </>
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] mb-1" style={{ color: 'var(--muted)' }}>
                Name
              </label>
              <input
                type="text"
                value={txName}
                onChange={(e) => setTxName(e.target.value)}
                placeholder="e.g. Infosys"
                className="ledger-field"
              />
            </div>
            <div>
              <label className="block text-[12px] mb-1" style={{ color: 'var(--muted)' }}>
                {txAssetClass === 'mutual_fund' ? 'Scheme code' : 'Symbol'}
              </label>
              <input
                type="text"
                value={txSymbol}
                onChange={(e) => setTxSymbol(e.target.value)}
                placeholder={txAssetClass === 'mutual_fund' ? '120503' : 'INFY'}
                className="ledger-field"
              />
            </div>
          </div>

          {txAssetClass === 'stock' && (
            <div>
              <label className="block text-[12px] mb-1" style={{ color: 'var(--muted)' }}>
                Exchange
              </label>
              <select
                value={txExchange}
                onChange={(e) => setTxExchange(e.target.value as MarketExchange)}
                className="ledger-field"
              >
                <option value="NSE">NSE</option>
                <option value="BSE">BSE</option>
              </select>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[12px] mb-1" style={{ color: 'var(--muted)' }}>
                {txAssetClass === 'mutual_fund' ? 'Units' : 'Quantity'}
              </label>
              <input
                type="number"
                step="0.0001"
                value={txUnits}
                onChange={(e) => setTxUnits(e.target.value)}
                className="ledger-field"
              />
            </div>
            <div>
              <label className="block text-[12px] mb-1" style={{ color: 'var(--muted)' }}>
                {txAssetClass === 'mutual_fund' ? 'NAV' : 'Price'} ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                value={txPrice}
                onChange={(e) => setTxPrice(e.target.value)}
                className="ledger-field"
              />
            </div>
            <div>
              <label className="block text-[12px] mb-1" style={{ color: 'var(--muted)' }}>
                Fees ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                value={txFees}
                onChange={(e) => setTxFees(e.target.value)}
                className="ledger-field"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] mb-1" style={{ color: 'var(--muted)' }}>
                Date
              </label>
              <input
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="ledger-field"
              />
            </div>
            <div>
              <label className="block text-[12px] mb-1" style={{ color: 'var(--muted)' }}>
                Notes
              </label>
              <input
                type="text"
                value={txNotes}
                onChange={(e) => setTxNotes(e.target.value)}
                placeholder="Optional"
                className="ledger-field"
              />
            </div>
          </div>

          {txError && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {txError}
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Save transaction
          </button>
        </form>
      </Modal>

      {/* Add Investment Modal */}
      <Modal open={addOpen} onClose={onCloseAdd} title="Add investment">
        <form onSubmit={handleAdd} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Holding name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Parag Parikh Flexi Cap"
              className="ledger-field"
            />
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Asset type
            </label>
            <select
              value={assetType}
              onChange={(e) => setAssetType(e.target.value as InvestmentAssetType)}
              className="ledger-field"
            >
              <option value="mutual_fund">Mutual fund</option>
              <option value="stock">Stock</option>
              <option value="gold">Gold</option>
              <option value="fixed_deposit">Fixed deposit</option>
              <option value="crypto">Crypto</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Invested ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                value={investedAmount}
                onChange={(e) => setInvestedAmount(e.target.value)}
                className="ledger-field"
              />
            </div>
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Current value ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                value={currentValue}
                onChange={(e) => setCurrentValue(e.target.value)}
                className="ledger-field"
              />
            </div>
          </div>
          <div>
            <label
              htmlFor="investment-purchase-date"
              className="block text-[12px] mb-1.5"
              style={{ color: 'var(--muted)' }}
            >
              Purchase date
            </label>
            <input
              id="investment-purchase-date"
              type="date"
              required
              className="ledger-field"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
            />
          </div>
          {error && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {error}
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Save holding
          </button>
        </form>
      </Modal>

      {/* Update Valuation Modal */}
      <Modal open={Boolean(editingId)} onClose={() => setEditingId(null)} title="Update valuation">
        <form onSubmit={handleUpdateVal} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Current value ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              required
              min="0"
              value={newVal}
              onChange={(e) => setNewVal(e.target.value)}
              className="ledger-field"
            />
          </div>
          <button type="submit" className="ledger-btn-primary w-full">
            Update value
          </button>
        </form>
      </Modal>
    </div>
  );
}
