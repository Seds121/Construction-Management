'use client';
import { newIdempotencyKey } from '@seds/api-client';
import { type PaymentMethod, UNIT_LABELS, type Unit, UNITS } from '@seds/contracts';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Alert, Button, Card, Field, Input, Select } from '@/components/ui';
import { errorMessage } from '@/lib/api';

export const unitLabel = (u: string) => UNIT_LABELS[u as Unit] ?? u;
/** Quantities are stored to three decimals; show them without trailing zeros. */
export const qtyText = (v: string | null | undefined) => (v ? v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') : '');
export const today = () => new Date().toISOString().slice(0, 10);

export function LinkButton({ href, children, secondary }: { href: string; children: ReactNode; secondary?: boolean }) {
  return (
    <Link
      href={href}
      className={
        secondary
          ? 'rounded-md border border-slate-300 bg-surface px-3.5 py-2 text-sm font-medium hover:bg-slate-50'
          : 'rounded-md bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700'
      }
    >
      {children}
    </Link>
  );
}

export function UnitSelect({ value, onChange, required }: { value: string; onChange: (u: Unit) => void; required?: boolean }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value as Unit)} required={required}>
      {UNITS.map((u) => (
        <option key={u} value={u}>
          {UNIT_LABELS[u]}
        </option>
      ))}
    </Select>
  );
}

export function MethodSelect({ value, onChange }: { value: PaymentMethod; onChange: (m: PaymentMethod) => void }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value as PaymentMethod)}>
      <option value="cash">Cash</option>
      <option value="transfer">Bank transfer</option>
      <option value="cheque">Cheque</option>
    </Select>
  );
}

/** Label/value rows for a record's details. */
export function Details({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-y-2 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-slate-500">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Correction by reversal: the original stays visible, marked reversed. */
export function ReverseCard<T>({ what, run, onDone, note }: { what: string; run: (reason: string, key: string) => Promise<T>; onDone: (r: T) => void; note?: string }) {
  const [reason, setReason] = useState('');
  const [key] = useState(newIdempotencyKey);
  const m = useMutation({ mutationFn: () => run(reason, key), onSuccess: onDone });
  return (
    <Card title={`Correct this ${what}`}>
      <p className="mb-3 text-sm text-slate-600">{note ?? `A correction posts a reversal. The original ${what} stays visible, marked reversed. Then enter the correct one.`}</p>
      <form
        className="space-y-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label="Reason">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} />
        </Field>
        <Button type="submit" variant="danger" disabled={m.isPending}>
          Reverse {what}
        </Button>
        {m.error && <Alert>{errorMessage(m.error)}</Alert>}
      </form>
    </Card>
  );
}
