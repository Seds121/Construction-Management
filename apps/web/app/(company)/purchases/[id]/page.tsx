'use client';
import { newIdempotencyKey } from '@seds/api-client';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Details, LinkButton, qtyText, ReverseCard, today, unitLabel } from '@/components/ops/common';
import { METHOD_LABELS, STATUS_TONE } from '@/components/sales/lines';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Spinner, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function PurchasePage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const qc = useQueryClient();
  const r = useQuery({ queryKey: ['purchase', id], queryFn: () => api.purchases.get(id) });
  const [ret, setRet] = useState({ purchaseLineId: '', qty: '', reason: '', date: today() });
  const [retKey, setRetKey] = useState(newIdempotencyKey);
  const addReturn = useMutation({
    mutationFn: () => api.purchases.addReturn(ret, retKey),
    onSuccess: (next) => (qc.setQueryData(['purchase', id], next), setRet({ ...ret, qty: '', reason: '' }), setRetKey(newIdempotencyKey())),
  });
  const [revKey] = useState(newIdempotencyKey);
  const reverseReturn = useMutation({ mutationFn: (rid: string) => api.purchases.reverseReturn(rid, { reason: 'Return entered in error' }, `${revKey}-${rid}`), onSuccess: (next) => qc.setQueryData(['purchase', id], next) });
  if (r.isLoading) return <Spinner />;
  if (!r.data) return <Alert>{errorMessage(r.error)}</Alert>;
  const p = r.data;
  return (
    <>
      <PageHeader
        title={`Purchase ${p.number}`}
        subtitle={`${p.supplier.name} · ${p.project.name}`}
        actions={
          p.status === 'posted' && Number(p.outstanding) > 0 && can('supplier_payment.create') && <LinkButton href={`/supplier-payments/new?supplierId=${p.supplier.id}&invoiceId=${p.id}`}>Pay this invoice</LinkButton>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Invoice">
          <Details
            rows={[
              ['Supplier', <Link key="s" className="text-brand-700 hover:underline" href={`/suppliers/${p.supplier.id}`}>{p.supplier.name}</Link>],
              ['Project', <Link key="p" className="text-brand-700 hover:underline" href={`/projects/${p.project.id}`}>{p.project.code} {p.project.name}</Link>],
              ['Date', p.date],
              ['Invoice / challan', p.invoiceRef ?? '—'],
              ['Entered by', p.enteredBy.name],
              ['Status', <Badge key="st" tone={STATUS_TONE[p.status]}>{p.status}</Badge>],
            ]}
          />
          {p.attachment && <a className="mt-3 block text-sm text-brand-700 hover:underline" href={p.attachment.url} target="_blank" rel="noreferrer">Bill: {p.attachment.filename}</a>}
        </Card>
        <Card title="Amounts" className="lg:col-span-2">
          <Details
            rows={[
              ['Materials', formatPKR(p.subtotal)],
              ['Delivery', formatPKR(p.deliveryCharge)],
              ['Total purchase cost', <strong key="t">{formatPKR(p.total)}</strong>],
              ['Paid at purchase', `${formatPKR(p.paidNow)}${p.method ? ` · ${METHOD_LABELS[p.method]}` : ''}`],
              ['Later payments applied', formatPKR(p.allocated)],
              ['Returns', formatPKR(p.returned)],
              ['Outstanding', <strong key="o">{formatPKR(p.outstanding)}</strong>],
            ]}
          />
        </Card>
      </div>
      <Card title="Materials" className="mt-6">
        <Table head={['Material', 'Quantity', 'Unit rate', 'Amount', 'Returned', 'Transferred out']}>
          {p.lines.map((l) => (
            <tr key={l.id}>
              <td className="px-2 py-2">{l.material.name}</td>
              <td className="px-2 py-2">{qtyText(l.qty)} {unitLabel(l.unit)}</td>
              <td className="px-2 py-2">{formatPKR(l.unitRate)}</td>
              <td className="px-2 py-2">{formatPKR(l.amount)}</td>
              <td className="px-2 py-2">{Number(l.returnedQty) ? qtyText(l.returnedQty) : ''}</td>
              <td className="px-2 py-2">{Number(l.transferredOutQty) ? qtyText(l.transferredOutQty) : ''}</td>
            </tr>
          ))}
        </Table>
      </Card>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Returns and credit notes">
          <Table head={['Date', 'Material', 'Qty', 'Amount', 'Reason', '']} empty={p.returns.length ? undefined : 'No returns.'}>
            {p.returns.map((x) => (
              <tr key={x.id} className={x.status === 'reversed' ? 'text-slate-400 line-through' : ''}>
                <td className="px-2 py-2">{x.date}</td>
                <td className="px-2 py-2">{x.material}</td>
                <td className="px-2 py-2">{qtyText(x.qty)}</td>
                <td className="px-2 py-2">{formatPKR(x.amount)}</td>
                <td className="px-2 py-2">{x.reason}</td>
                <td className="px-2 py-2 text-right">
                  {x.status === 'posted' && can('entry.reverse') && <button className="text-sm text-red-700 hover:underline" onClick={() => reverseReturn.mutate(x.id)}>Reverse</button>}
                </td>
              </tr>
            ))}
          </Table>
          {p.status === 'posted' && can('purchase.create') && p.lines.length > 0 && (
            <form
              className="mt-3 grid gap-2 sm:grid-cols-2"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                addReturn.mutate();
              }}
            >
              <Field label="Material">
                <Select value={ret.purchaseLineId} onChange={(e) => setRet({ ...ret, purchaseLineId: e.target.value })} required>
                  <option value="">Choose…</option>
                  {p.lines.map((l) => <option key={l.id} value={l.id}>{l.material.name} · {qtyText(l.qty)} {unitLabel(l.unit)}</option>)}
                </Select>
              </Field>
              <Field label="Quantity returned"><Input inputMode="decimal" value={ret.qty} onChange={(e) => setRet({ ...ret, qty: e.target.value })} required /></Field>
              <Field label="Reason"><Input value={ret.reason} onChange={(e) => setRet({ ...ret, reason: e.target.value })} required /></Field>
              <Field label="Date"><Input type="date" value={ret.date} onChange={(e) => setRet({ ...ret, date: e.target.value })} required /></Field>
              <div className="sm:col-span-2">
                {addReturn.error && <Alert>{errorMessage(addReturn.error)}</Alert>}
                <Button type="submit" variant="secondary" disabled={addReturn.isPending}>Record return</Button>
              </div>
            </form>
          )}
          {reverseReturn.error && <Alert>{errorMessage(reverseReturn.error)}</Alert>}
        </Card>
        {can('entry.reverse') && p.status === 'posted' && (
          <ReverseCard what="purchase" run={(reason, key) => api.purchases.reverse(id, { reason }, key)} onDone={(next) => qc.setQueryData(['purchase', id], next)} note="Reverses the whole invoice, including any amount paid at purchase. Payments, returns or transfers against it must be reversed first." />
        )}
      </div>
    </>
  );
}
