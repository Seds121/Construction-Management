'use client';
import type { ContractType, ServiceLineInput } from '@seds/contracts';
import { CONTRACT_TYPE_LABELS } from '@seds/contracts';
import { computeValue, formatPKR } from '@seds/domain';
import { Button, Field, Input, Select, Textarea } from '@/components/ui';
import type { ReactNode } from 'react';

export interface ValueState {
  contractType: ContractType;
  coveredArea: string;
  rate: string;
  baseValue: string;
  discount: string;
  services: ServiceLineInput[];
}

export const emptyValue = (): ValueState => ({ contractType: 'without_material', coveredArea: '', rate: '', baseValue: '', discount: '', services: [] });

export const isArea = (t: ContractType) => t === 'without_material' || t === 'with_material';

/** Converts the form state to the API shape (empty strings become null). */
export function valuePayload(v: ValueState) {
  const n = (s: string) => (s.trim() === '' ? null : s.trim());
  return {
    contractType: v.contractType,
    coveredArea: isArea(v.contractType) ? n(v.coveredArea) : null,
    rate: isArea(v.contractType) ? n(v.rate) : null,
    baseValue: isArea(v.contractType) ? null : n(v.baseValue),
    discount: n(v.discount),
    services: v.services,
  };
}

/** Same calculation the server runs, so the total on screen is the total that is saved. */
export function previewTotal(v: ValueState, floors?: { area: string; rate?: string | null }[]): string | null {
  try {
    const p = valuePayload(v);
    return formatPKR(computeValue({ ...p, floors: floors?.filter((f) => f.area) }).total);
  } catch {
    return null;
  }
}

export function ValueFields({
  value,
  onChange,
  errors,
  hideArea,
  detailed,
  linesTitle = 'Separate services (optional)',
  addLine,
}: {
  value: ValueState;
  onChange: (v: ValueState) => void;
  errors: Record<string, string[]>;
  hideArea?: boolean;
  /** Quotations: show unit and full work description on each line. */
  detailed?: boolean;
  linesTitle?: string;
  /** Extra control next to "Add service" (e.g. pick from the catalog). */
  addLine?: ReactNode;
}) {
  const set = (patch: Partial<ValueState>) => onChange({ ...value, ...patch });
  const setLine = (i: number, patch: Partial<ServiceLineInput>) => set({ services: value.services.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Contract type">
          <Select value={value.contractType} onChange={(e) => set({ contractType: e.target.value as ContractType })}>
            {Object.entries(CONTRACT_TYPE_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        {isArea(value.contractType) ? (
          <>
            {!hideArea && (
              <Field label="Covered area (sq. ft.)" error={errors.coveredArea}>
                <Input inputMode="decimal" value={value.coveredArea} onChange={(e) => set({ coveredArea: e.target.value })} placeholder="2000" />
              </Field>
            )}
            <Field label="Rate per sq. ft. (PKR)" error={errors.rate}>
              <Input inputMode="decimal" value={value.rate} onChange={(e) => set({ rate: e.target.value })} placeholder="600" />
            </Field>
          </>
        ) : (
          <Field label={value.contractType === 'custom' ? 'Main price (PKR, optional if priced by items)' : 'Contract price (PKR)'} error={errors.baseValue}>
            <Input inputMode="decimal" value={value.baseValue} onChange={(e) => set({ baseValue: e.target.value })} />
          </Field>
        )}
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-medium text-slate-700">{linesTitle}</span>
          <div className="flex flex-wrap items-center gap-2">
            {addLine}
            <Button type="button" variant="secondary" onClick={() => set({ services: [...value.services, { description: '', calcType: 'fixed', amount: '' }] })}>
              {detailed ? 'Add blank line' : 'Add service'}
            </Button>
          </div>
        </div>
        <p className="mb-2 text-xs text-slate-500">Only add work that is not already included in the rate, so it is not charged twice.</p>
        {value.services.map((l, i) => (
          <div key={i} className={detailed ? 'mb-3 rounded-md border border-slate-200 p-2' : ''}>
          <div className="mb-2 grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
            <Input placeholder="Electrical work" value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
            <Select value={l.calcType} onChange={(e) => setLine(i, { calcType: e.target.value as 'fixed' | 'qty_rate' })}>
              <option value="fixed">Fixed amount</option>
              <option value="qty_rate">Quantity x rate</option>
            </Select>
            {l.calcType === 'fixed' ? (
              <Input className="sm:col-span-2" inputMode="decimal" placeholder="Amount" value={l.amount ?? ''} onChange={(e) => setLine(i, { amount: e.target.value })} />
            ) : (
              <>
                <Input inputMode="decimal" placeholder="Quantity" value={l.qty ?? ''} onChange={(e) => setLine(i, { qty: e.target.value })} />
                <Input inputMode="decimal" placeholder="Rate" value={l.rate ?? ''} onChange={(e) => setLine(i, { rate: e.target.value })} />
              </>
            )}
            <Button type="button" variant="secondary" onClick={() => set({ services: value.services.filter((_, j) => j !== i) })}>
              Remove
            </Button>
          </div>
          {detailed && (
            <div className="grid gap-2 sm:grid-cols-[1fr_4fr]">
              <Input placeholder="Unit (SFT, RFT, Lump sum)" value={l.unit ?? ''} onChange={(e) => setLine(i, { unit: e.target.value || null })} />
              <Textarea rows={2} placeholder="Work description / specification" value={l.details ?? ''} onChange={(e) => setLine(i, { details: e.target.value || null })} />
            </div>
          )}
          </div>
        ))}
        {errors.services && <p className="text-xs text-red-600">{errors.services[0]}</p>}
      </div>
      <Field label="Discount (PKR, optional)" error={errors.discount}>
        <Input inputMode="decimal" value={value.discount} onChange={(e) => set({ discount: e.target.value })} className="sm:max-w-xs" />
      </Field>
    </div>
  );
}

export const STATUS_TONE: Record<string, 'slate' | 'green' | 'red' | 'amber'> = {
  draft: 'slate',
  sent: 'amber',
  accepted: 'green',
  declined: 'red',
  superseded: 'slate',
  active: 'green',
  on_hold: 'amber',
  completed: 'slate',
  posted: 'green',
  reversed: 'red',
};

export const METHOD_LABELS: Record<string, string> = { cash: 'Cash', transfer: 'Bank transfer', cheque: 'Cheque' };
