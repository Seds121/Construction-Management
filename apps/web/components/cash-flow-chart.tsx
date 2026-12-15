'use client';
import { formatPKR } from '@seds/domain';
import { type CSSProperties, useState } from 'react';
import { useColorTheme } from '@/lib/theme';

/** Hue in degrees of a #rrggbb colour. */
function hue(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return -1;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const clashesWithOrange = (hex: string) => {
  const h = hue(hex);
  return h >= 0 && (h < 50 || h > 330);
};

export interface CashFlowMonth {
  /** First day of the month, YYYY-MM-01. */
  month: string;
  moneyIn: string;
  moneyOut: string;
}

/**
 * Money in follows the theme's main colour; money out stays orange. If a company's
 * main colour is itself orange or red, money in falls back to blue so the two stay apart.
 */
const SERIES = [
  { key: 'moneyIn' as const, label: 'Money in', className: 'fill-[var(--chart-in)]', swatch: 'bg-[var(--chart-in)]' },
  { key: 'moneyOut' as const, label: 'Money out', className: 'fill-[#ea580c]', swatch: 'bg-[#ea580c]' },
];

const W = 640;
const H = 240;
const PAD = { top: 12, right: 8, bottom: 28, left: 56 };

/** Compact axis label in lakh / crore, the way amounts are read in Pakistan. */
function short(v: number) {
  if (v >= 1e7) return `${+(v / 1e7).toFixed(1)} Cr`;
  if (v >= 1e5) return `${+(v / 1e5).toFixed(1)} L`;
  if (v >= 1e3) return `${+(v / 1e3).toFixed(0)}K`;
  return String(v);
}

function niceMax(v: number) {
  if (v <= 0) return 100_000;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((n) => n >= v)!;
}

const monthLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });

/** Grouped bars of money in and out per month, with a hover tooltip and a table for screen readers. */
export function CashFlowChart({ months }: { months: CashFlowMonth[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...months.flatMap((m) => [Number(m.moneyIn), Number(m.moneyOut)])));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / Math.max(months.length, 1);
  const bar = Math.min(26, (slot - 18) / 2);
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const h = hover === null ? null : months[hover];
  const { theme } = useColorTheme();
  const moneyIn = clashesWithOrange(theme.primary) ? '#2563eb' : theme.primary;

  return (
    <div style={{ '--chart-in': moneyIn } as CSSProperties}>
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-slate-500" aria-hidden>
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className={`size-2.5 rounded-[3px] ${s.swatch}`} />
            {s.label}
          </span>
        ))}
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Money in and money out by month" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="stroke-slate-200" strokeWidth={1} />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-500 text-[11px]">
                {short(t)}
              </text>
            </g>
          ))}
          {months.map((m, i) => {
            const cx = PAD.left + slot * i + slot / 2;
            return (
              <g key={m.month} onMouseEnter={() => setHover(i)}>
                <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={plotH} className={hover === i ? 'fill-slate-100' : 'fill-transparent'} />
                {SERIES.map((s, j) => {
                  const v = Number(m[s.key]);
                  const top = y(v);
                  const hgt = Math.max(PAD.top + plotH - top, v > 0 ? 2 : 0);
                  const x = cx + (j === 0 ? -bar - 1 : 1);
                  // Rounded data end, square baseline.
                  const r = Math.min(4, hgt, bar / 2);
                  const d = `M${x},${top + hgt} V${top + r} q0,-${r} ${r},-${r} H${x + bar - r} q${r},0 ${r},${r} V${top + hgt} Z`;
                  return hgt > 0 ? <path key={s.key} d={d} className={s.className} /> : null;
                })}
                <text x={cx} y={H - 8} textAnchor="middle" className="fill-slate-500 text-[12px]">
                  {monthLabel(m.month)}
                </text>
              </g>
            );
          })}
        </svg>
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-44 -translate-x-1/2 rounded-xl border border-slate-200 bg-surface px-3 py-2 text-xs shadow-lg"
            style={{ left: `${((PAD.left + slot * hover + slot / 2) / W) * 100}%` }}
          >
            <div className="mb-1 font-semibold">{new Date(`${h.month}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</div>
            {SERIES.map((s) => (
              <div key={s.key} className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 text-slate-500">
                  <span className={`size-2 rounded-[2px] ${s.swatch}`} />
                  {s.label}
                </span>
                <span className="font-semibold">{formatPKR(h[s.key])}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>Money in and out by month</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Money in</th>
            <th scope="col">Money out</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month}>
              <th scope="row">{monthLabel(m.month)}</th>
              <td>{formatPKR(m.moneyIn)}</td>
              <td>{formatPKR(m.moneyOut)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The last `n` calendar months (oldest first), filling months with no movement with zero. */
export function lastMonths(n: number, data: CashFlowMonth[]): CashFlowMonth[] {
  const now = new Date();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - (n - 1 - i), 1));
    const key = d.toISOString().slice(0, 10);
    return data.find((m) => m.month === key) ?? { month: key, moneyIn: '0', moneyOut: '0' };
  });
}
