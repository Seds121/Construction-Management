'use client';
import type { PaymentStageInput } from '@seds/contracts';
import { Button, Input } from '@/components/ui';

export type StageRow = { id?: string; name: string; percent: string; amount: string; dueDate: string };

export const SAMPLE_STAGES: StageRow[] = [
  ['Advance', '10'],
  ['Excavation / foundation', '15'],
  ['Ground-floor roof', '20'],
  ['First-floor roof', '20'],
  ['Brickwork', '15'],
  ['Plaster', '15'],
  ['Final handover', '5'],
].map(([name, percent]) => ({ name: name!, percent: percent!, amount: '', dueDate: '' }));

export function stagePayload(rows: StageRow[]): PaymentStageInput[] {
  return rows
    .filter((r) => r.name.trim())
    .map((r) => ({ ...(r.id ? { id: r.id } : {}), name: r.name, percent: r.percent || null, amount: r.amount || null, dueDate: r.dueDate || null }));
}

/** Payment schedule rows: a percentage of the contract value, or a fixed amount. */
export function StageEditor({ rows, onChange }: { rows: StageRow[]; onChange: (rows: StageRow[]) => void }) {
  const set = (i: number, patch: Partial<StageRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-2">
      <div className="hidden grid-cols-[2fr_1fr_1fr_1fr_auto] gap-2 text-xs uppercase text-slate-500 sm:grid">
        <span>Stage</span>
        <span>Share %</span>
        <span>or amount (PKR)</span>
        <span>Due date (optional)</span>
        <span />
      </div>
      {rows.map((r, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
          <Input value={r.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Stage name" />
          <Input inputMode="decimal" value={r.percent} onChange={(e) => set(i, { percent: e.target.value, amount: '' })} placeholder="%" />
          <Input inputMode="decimal" value={r.amount} onChange={(e) => set(i, { amount: e.target.value, percent: '' })} placeholder="Amount" />
          <Input type="date" value={r.dueDate} onChange={(e) => set(i, { dueDate: e.target.value })} />
          <Button type="button" variant="secondary" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            Remove
          </Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Button type="button" variant="secondary" onClick={() => onChange([...rows, { name: '', percent: '', amount: '', dueDate: '' }])}>
          Add stage
        </Button>
        {!rows.length && (
          <Button type="button" variant="secondary" onClick={() => onChange(SAMPLE_STAGES)}>
            Use sample schedule
          </Button>
        )}
      </div>
    </div>
  );
}
