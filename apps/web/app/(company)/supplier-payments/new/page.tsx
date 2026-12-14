'use client';
import { newIdempotencyKey } from '@seds/api-client';
import type { PaymentMethod } from '@seds/contracts';
import { Decimal, formatPKR, sumMoney } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { MethodSelect, today } from '@/components/ops/common';
import { Alert, Button, Card, Field, Input, PageHeader, Select, Table } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

const num = (s: string) => /^\d+(\.\d+)?$/.test(s.trim());

function NewSupplierPayment() {
  const router = useRouter();
  const params = useSearchParams();
  const [f, setF] = useState({ supplierId: params.get('supplierId') ?? '', date: today(), amount: '', method: 'cash' as PaymentMethod, reference: '' });
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const [key] = useState(newIdempotencyKey);
  const suppliers = useQuery({ queryKey: ['suppliers', 'picker'], queryFn: () => api.suppliers.list({ limit: 100 }) });
  const open = useQuery({ queryKey: ['purchases', 'open', f.supplierId], queryFn: () => api.purchases.list({ supplierId: f.supplierId, outstanding: true, limit: 100 }), enabled: !!f.supplierId });
  const invoices = [...(open.data?.items ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  useEffect(() => {
    const id = params.get('invoiceId');
    const inv = invoices.find((i) => i.id === id);
    if (inv && !Object.keys(alloc).length) {
      setAlloc({ [inv.id]: inv.outstanding });
      setF((x) => ({ ...x, amount: inv.outstanding }));
    }
  }, [open.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const allocated = sumMoney(Object.values(alloc).filter(num));
  const advance = num(f.amount) ? new Decimal(f.amount).minus(allocated) : new Decimal(0);
  /** Applies the amount to the oldest invoices first. */
  function oldestFirst() {
    let left = num(f.amount) ? new Decimal(f.amount) : new Decimal(0);
    const next: Record<string, string> = {};
    for (const i of invoices) {
      if (left.lte(0)) break;
      const take = Decimal.min(left, i.outstanding);
      next[i.id] = take.toFixed(2);
      left = left.minus(take);
    }
    setAlloc(next);
  }
  const save = useMutation({
    mutationFn: async () => {
      const attachmentId = file ? (await api.attachments.upload(file, file.name)).id : null;
      const allocations = Object.entries(alloc)
        .filter(([, v]) => num(v) && Number(v) > 0)
        .map(([invoiceId, amount]) => ({ invoiceId, amount }));
      return api.supplierPayments.create({ supplierId: f.supplierId, date: f.date, amount: f.amount, method: f.method, reference: f.reference || null, attachmentId, allocations }, key);
    },
    onSuccess: (p) => router.push(`/supplier-payments/${p.id}`),
  });
  const errs = fieldErrors(save.error);
  return (
    <>
      <PageHeader title="Pay a supplier" subtitle="Apply one payment to several invoices. Anything not applied is kept as a supplier advance. No new material cost is recorded." />
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Card>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Supplier" error={errs.supplierId}>
              <Select value={f.supplierId} onChange={(e) => (setF({ ...f, supplierId: e.target.value }), setAlloc({}))} required>
                <option value="">Choose…</option>
                {suppliers.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
              </Select>
            </Field>
            <Field label="Amount (PKR)" error={errs.amount}><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required /></Field>
            <Field label="Date" error={errs.date}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></Field>
            <Field label="Payment method"><MethodSelect value={f.method} onChange={(m) => setF({ ...f, method: m })} /></Field>
            <Field label="Transaction reference"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="Cheque or transfer number" /></Field>
            <Field label="Attachment (optional)"><Input type="file" accept="application/pdf,image/*" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          </div>
          {f.supplierId && (
            <>
              <div className="mt-6 mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-700">Open invoices</h3>
                <Button type="button" variant="secondary" onClick={oldestFirst} disabled={!invoices.length}>Apply oldest first</Button>
              </div>
              {errs.allocations && <Alert>{errs.allocations.join(' ')}</Alert>}
              <Table head={['Purchase', 'Date', 'Project', 'Outstanding', 'Pay now']} empty={invoices.length ? undefined : 'No open invoices. The whole payment will be held as an advance.'}>
                {invoices.map((i) => (
                  <tr key={i.id}>
                    <td className="px-2 py-2">{i.number}{i.invoiceRef ? ` · ${i.invoiceRef}` : ''}</td>
                    <td className="px-2 py-2">{i.date}</td>
                    <td className="px-2 py-2">{i.project.name}</td>
                    <td className="px-2 py-2">{formatPKR(i.outstanding)}</td>
                    <td className="px-2 py-2 w-40"><Input inputMode="decimal" value={alloc[i.id] ?? ''} onChange={(e) => setAlloc({ ...alloc, [i.id]: e.target.value })} /></td>
                  </tr>
                ))}
              </Table>
              <dl className="mt-3 grid max-w-sm grid-cols-2 gap-y-1 text-sm">
                <dt className="text-slate-500">Applied to invoices</dt><dd className="text-right">{formatPKR(allocated)}</dd>
                <dt className="text-slate-500">Held as advance</dt><dd className={`text-right font-semibold ${advance.lt(0) ? 'text-red-700' : ''}`}>{formatPKR(advance)}</dd>
              </dl>
            </>
          )}
          {save.error && <div className="mt-4"><Alert>{errorMessage(save.error)}</Alert></div>}
          <Button type="submit" className="mt-4" disabled={save.isPending || advance.lt(0)}>Save payment</Button>
        </Card>
      </form>
    </>
  );
}

export default function NewSupplierPaymentPage() {
  return (
    <Suspense>
      <NewSupplierPayment />
    </Suspense>
  );
}
