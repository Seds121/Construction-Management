'use client';
import { newIdempotencyKey } from '@seds/api-client';
import type { PaymentMethod, Unit } from '@seds/contracts';
import { Decimal, formatPKR, money, sumMoney } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { MethodSelect, today, UnitSelect } from '@/components/ops/common';
import { Alert, Button, Card, Field, Input, PageHeader, Select } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

interface Line {
  materialId: string;
  unit: Unit;
  qty: string;
  unitRate: string;
}
const num = (s: string) => /^\d+(\.\d+)?$/.test(s.trim());

function NewPurchase() {
  const router = useRouter();
  const params = useSearchParams();
  const [f, setF] = useState({ supplierId: params.get('supplierId') ?? '', projectId: params.get('projectId') ?? '', date: today(), invoiceRef: '', deliveryCharge: '', paidNow: '', method: 'cash' as PaymentMethod });
  const [lines, setLines] = useState<Line[]>([{ materialId: '', unit: 'bag', qty: '', unitRate: '' }]);
  const [file, setFile] = useState<File | null>(null);
  const [key] = useState(newIdempotencyKey);
  const suppliers = useQuery({ queryKey: ['suppliers', 'picker'], queryFn: () => api.suppliers.list({ limit: 100 }) });
  const projects = useQuery({ queryKey: ['projects', 'options', 'purchase'], queryFn: () => api.projects.options({ permission: 'purchase.create' }) });
  const materials = useQuery({ queryKey: ['materials'], queryFn: api.suppliers.materials });
  const lineValue = (l: Line) => (num(l.qty) && num(l.unitRate) ? money(new Decimal(l.qty).times(l.unitRate)) : new Decimal(0));
  const subtotal = sumMoney(lines.map(lineValue));
  const total = subtotal.plus(num(f.deliveryCharge) ? f.deliveryCharge : 0);
  const balance = total.minus(num(f.paidNow) ? f.paidNow : 0);
  const filled = lines.filter((l) => l.materialId);
  const save = useMutation({
    mutationFn: async () => {
      const attachmentId = file ? (await api.attachments.upload(file, file.name)).id : null;
      return api.purchases.create(
        {
          supplierId: f.supplierId,
          projectId: f.projectId,
          date: f.date,
          invoiceRef: f.invoiceRef || null,
          lines: filled,
          deliveryCharge: f.deliveryCharge || '0',
          paidNow: f.paidNow || '0',
          method: num(f.paidNow) && Number(f.paidNow) > 0 ? f.method : null,
          attachmentId,
        },
        key,
      );
    },
    onSuccess: (p) => router.push(`/purchases/${p.id}`),
  });
  const errs = fieldErrors(save.error);
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <>
      <PageHeader title="Record material purchase" subtitle="One supplier invoice, delivered to one site. Several materials per invoice; pay all, part or nothing now." />
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Card>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Supplier" error={errs.supplierId}>
              <Select value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })} required>
                <option value="">Choose…</option>
                {suppliers.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
              </Select>
            </Field>
            <Field label="Project (delivered to)" error={errs.projectId}>
              <Select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })} required>
                <option value="">Choose…</option>
                {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
              </Select>
            </Field>
            <Field label="Date" error={errs.date}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></Field>
            <Field label="Invoice / challan no."><Input value={f.invoiceRef} onChange={(e) => setF({ ...f, invoiceRef: e.target.value })} /></Field>
            <Field label="Bill attachment (optional)">
              <Input type="file" accept="application/pdf,image/*" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
          </div>
          <h3 className="mt-6 mb-2 text-sm font-semibold text-slate-700">Materials</h3>
          {errs.lines && <Alert>{errs.lines.join(' ')}</Alert>}
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto] sm:items-end">
                <Field label={i === 0 ? 'Material' : ''}>
                  <Select
                    value={l.materialId}
                    onChange={(e) => {
                      const m = materials.data?.find((x) => x.id === e.target.value);
                      set(i, { materialId: e.target.value, unit: m?.defaultUnit ?? l.unit });
                    }}
                  >
                    <option value="">Choose…</option>
                    {materials.data?.filter((m) => m.status === 'active').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </Select>
                </Field>
                <Field label={i === 0 ? 'Unit' : ''}><UnitSelect value={l.unit} onChange={(u) => set(i, { unit: u })} /></Field>
                <Field label={i === 0 ? 'Quantity' : ''}><Input inputMode="decimal" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} required={!!l.materialId} /></Field>
                <Field label={i === 0 ? 'Unit rate' : ''}><Input inputMode="decimal" value={l.unitRate} onChange={(e) => set(i, { unitRate: e.target.value })} required={!!l.materialId} /></Field>
                <div className="pb-2 text-sm font-medium">{formatPKR(lineValue(l))}</div>
                <Button type="button" variant="secondary" onClick={() => setLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : lines)}>Remove</Button>
              </div>
            ))}
          </div>
          <Button type="button" variant="secondary" className="mt-2" onClick={() => setLines([...lines, { materialId: '', unit: 'bag', qty: '', unitRate: '' }])}>
            Add material
          </Button>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <Field label="Delivery charges (same supplier)" error={errs.deliveryCharge} hint="Transport from a separate provider: record it as a purchase from that provider.">
              <Input inputMode="decimal" value={f.deliveryCharge} onChange={(e) => setF({ ...f, deliveryCharge: e.target.value })} />
            </Field>
            <Field label="Paid now (PKR)" error={errs.paidNow}><Input inputMode="decimal" value={f.paidNow} onChange={(e) => setF({ ...f, paidNow: e.target.value })} /></Field>
            <Field label="Payment method" error={errs.method}><MethodSelect value={f.method} onChange={(m) => setF({ ...f, method: m })} /></Field>
          </div>
          <dl className="mt-4 grid max-w-sm grid-cols-2 gap-y-1 text-sm">
            <dt className="text-slate-500">Materials</dt><dd className="text-right">{formatPKR(subtotal)}</dd>
            <dt className="text-slate-500">Total purchase cost</dt><dd className="text-right font-semibold">{formatPKR(total)}</dd>
            <dt className="text-slate-500">Supplier balance</dt><dd className="text-right font-semibold">{formatPKR(balance)}</dd>
          </dl>
          {save.error && <div className="mt-4"><Alert>{errorMessage(save.error)}</Alert></div>}
          <Button type="submit" className="mt-4" disabled={save.isPending}>Save purchase</Button>
        </Card>
      </form>
    </>
  );
}

export default function NewPurchasePage() {
  return (
    <Suspense>
      <NewPurchase />
    </Suspense>
  );
}
