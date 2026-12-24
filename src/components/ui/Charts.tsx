import { useState } from 'react';
import type { CurrencyCode } from '../../types/ledger';
import { formatMoney } from '../../lib/format';

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

export interface DualSeriesPoint {
  label: string;
  income: number;
  expenses: number;
}

export function CashFlowAreaChart({
  data,
  currency,
  masked,
  height = 210,
}: {
  data: DualSeriesPoint[];
  currency: CurrencyCode;
  masked?: boolean;
  height?: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 620;
  const padLeft = 46;
  const padRight = 18;
  const padTop = 14;
  const padBottom = 28;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const maxVal = Math.max(
    1,
    ...data.flatMap((d) => [d.income, d.expenses]),
  );
  const niceMax = Math.ceil(maxVal / 30000) * 30000 || 120000;

  const toX = (i: number) =>
    data.length <= 1 ? padLeft + innerW / 2 : padLeft + (i / (data.length - 1)) * innerW;
  const toY = (v: number) => padTop + innerH - (v / niceMax) * innerH;

  const incomePts = data.map((d, i) => ({ x: toX(i), y: toY(d.income) }));
  const expensePts = data.map((d, i) => ({ x: toX(i), y: toY(d.expenses) }));

  const incomePath = buildSmoothPath(incomePts);
  const expensePath = buildSmoothPath(expensePts);
  const baseline = padTop + innerH;

  const incomeArea =
    incomePts.length > 0
      ? `${incomePath} L ${incomePts[incomePts.length - 1].x} ${baseline} L ${incomePts[0].x} ${baseline} Z`
      : '';
  const expenseArea =
    expensePts.length > 0
      ? `${expensePath} L ${expensePts[expensePts.length - 1].x} ${baseline} L ${expensePts[0].x} ${baseline} Z`
      : '';

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="relative w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
        <defs>
          <linearGradient id="cf-income-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#A791FF" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#A791FF" stopOpacity="0.01" />
          </linearGradient>
          <linearGradient id="cf-expense-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#44D9AA" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#44D9AA" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {ticks.map((t) => {
          const val = niceMax * t;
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
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fill="var(--muted)"
              >
                {masked ? '••' : formatMoney(val, currency, { compact: true })}
              </text>
            </g>
          );
        })}

        {incomeArea && <path d={incomeArea} fill="url(#cf-income-grad)" />}
        {expenseArea && <path d={expenseArea} fill="url(#cf-expense-grad)" />}

        {incomePath && (
          <path d={incomePath} fill="none" stroke="#A791FF" strokeWidth="2.4" strokeLinecap="round" />
        )}
        {expensePath && (
          <path d={expensePath} fill="none" stroke="#44D9AA" strokeWidth="2.4" strokeLinecap="round" />
        )}

        {data.map((d, i) => {
          const x = toX(i);
          return (
            <g key={d.label}>
              <text x={x} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">
                {d.label}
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
                  <line
                    x1={x}
                    x2={x}
                    y1={padTop}
                    y2={baseline}
                    stroke="var(--edge)"
                    strokeWidth="1.5"
                  />
                  <circle cx={x} cy={incomePts[i].y} r="4.5" fill="#A791FF" stroke="var(--panel)" strokeWidth="2" />
                  <circle cx={x} cy={expensePts[i].y} r="4.5" fill="#44D9AA" stroke="var(--panel)" strokeWidth="2" />
                </>
              )}
            </g>
          );
        })}
      </svg>

      {hoverIdx !== null && data[hoverIdx] && (
        <div
          className="finance-chart-tooltip absolute top-2 right-2 rounded-xl px-3 py-2 text-xs shadow-lg pointer-events-none"
          style={{
            background: 'var(--side)',
            border: '1px solid var(--edge)',
          }}
        >
          <div className="font-semibold mb-1">{data[hoverIdx].label}</div>
          <div className="flex items-center gap-2" style={{ color: '#A791FF' }}>
            <span>Income:</span>
            <span className="tabular-nums font-medium">
              {formatMoney(data[hoverIdx].income, currency, { masked })}
            </span>
          </div>
          <div className="flex items-center gap-2" style={{ color: '#44D9AA' }}>
            <span>Expenses:</span>
            <span className="tabular-nums font-medium">
              {formatMoney(data[hoverIdx].expenses, currency, { masked })}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export interface DonutSlice {
  label: string;
  value: number;
  percentage: number;
  color: string;
  sublabel?: string;
}

export function DonutChart({
  slices,
  centerLabel = 'Total',
  centerValue,
  emptyText = 'No data available',
}: {
  slices: DonutSlice[];
  centerLabel?: string;
  centerValue: string;
  emptyText?: string;
}) {
  const total = slices.reduce((s, d) => s + d.value, 0);
  const size = 160;
  const strokeWidth = 18;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  if (total <= 0 || slices.length === 0) {
    return (
      <div className="flex items-center justify-center py-8 text-sm" style={{ color: 'var(--muted)' }}>
        {emptyText}
      </div>
    );
  }

  let offset = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--field)"
            strokeWidth={strokeWidth}
          />
          {slices.map((slice) => {
            const fraction = slice.value / total;
            const dash = Math.max(0, fraction * circumference - 4);
            const dashArray = `${dash} ${circumference}`;
            const dashOffset = -offset;
            offset += fraction * circumference;
            return (
              <circle
                key={slice.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={strokeWidth}
                strokeDasharray={dashArray}
                strokeDashoffset={dashOffset}
                strokeLinecap="round"
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
            {centerLabel}
          </span>
          <span className="text-[16px] font-semibold tabular-nums mt-0.5">{centerValue}</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2.5">
        {slices.slice(0, 6).map((slice) => (
          <div key={slice.label} className="flex items-center justify-between text-[13px] gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: slice.color }}
              />
              <div className="min-w-0">
                <div className="truncate" style={{ color: 'var(--muted)' }}>
                  {slice.label}
                </div>
                {slice.sublabel && (
                  <div className="text-[11.5px] font-medium tabular-nums" style={{ color: 'var(--text)' }}>
                    {slice.sublabel}
                  </div>
                )}
              </div>
            </div>
            <span className="font-medium tabular-nums shrink-0">{slice.percentage}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SingleSeriesAreaChart({
  points,
  color = '#A791FF',
  height = 170,
}: {
  points: { label: string; value: number }[];
  color?: string;
  height?: number;
}) {
  const width = 560;
  const padX = 24;
  const padTop = 18;
  const padBottom = 28;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const values = points.map((p) => p.value);
  const minVal = Math.min(...values, 0);
  const maxVal = Math.max(...values, 1);
  const range = Math.max(1, maxVal - minVal);

  const coords = points.map((p, i) => ({
    x: points.length <= 1 ? padX + innerW / 2 : padX + (i / (points.length - 1)) * innerW,
    y: padTop + innerH - ((p.value - minVal) / range) * (innerH * 0.8) - innerH * 0.1,
    label: p.label,
  }));

  const linePath = buildSmoothPath(coords);
  const baseline = padTop + innerH;
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x} ${baseline} L ${coords[0].x} ${baseline} Z`
      : '';

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
      <defs>
        <linearGradient id="single-area-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75, 1].map((t) => (
        <line
          key={t}
          x1={padX}
          x2={width - padX}
          y1={padTop + innerH * t}
          y2={padTop + innerH * t}
          stroke="var(--edge)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
      ))}
      {areaPath && <path d={areaPath} fill="url(#single-area-grad)" />}
      {linePath && <path d={linePath} fill="none" stroke={color} strokeWidth="2.2" />}
      {coords.map((c) => (
        <g key={c.label}>
          <circle cx={c.x} cy={c.y} r="4" fill={color} stroke="var(--panel)" strokeWidth="1.5" />
          <text x={c.x} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">
            {c.label}
          </text>
        </g>
      ))}
    </svg>
  );
}
