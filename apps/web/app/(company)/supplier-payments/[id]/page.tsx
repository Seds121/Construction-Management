'use client';
import { newIdempotencyKey } from '@seds/api-client';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Details, ReverseCard } from '@/components/ops/common';
import { METHOD_LABELS, STATUS_TONE } from '@/components/sales/lines';
import { Alert, Badge, Button, Card, Input, PageHeader, Select, Spinner, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function SupplierPaymentPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const qc = useQueryClient();
  const r = useQuery({ queryKey: ['supplier-payment', id], queryFn: () => api.supplierPayments.get(id) });
  const hasAdvance = !!r.data && r.data.status === 'posted' && Number(r.data.unallocated) > 0;
  const open = useQuery({ queryKey: ['purchases', 'open', r.data?.supplier.id], queryFn: () => api.purchases.list({ supplierId: r.data!.supplier.id, outstanding: true, limit: 100 }), enabled: hasAdvance && can('supplier_payment.create') });
  const [a, setA] = useState({ invoiceId: '', amount: '' });
  const [key, setKey] = useState(newIdempotencyKey);
  const apply = useMutation({
    mutationFn: () => api.supplierPayments.apply(id, { allocations: [a] }, key),
    onSuccess: (next) => (qc.setQueryData(['supplier-payment', id], next), setA({ invoiceId: '', amount: '' }), setKey(newIdempotencyKey())),
  });
  if (r.isLoading) return <Spinner />;
  if (!r.data) return <Alert>{errorMessage(r.error)}</Alert>;
  const p = r.data;
  return (
    <>
      <PageHeader
        title={`Supplier payment ${p.number}`}
        subtitle={p.supplier.name}
        actions={
          <a className="rounded-md border border-slate-300 bg-surface px-3.5 py-2 text-sm font-medium" href={api.url(api.supplierPayments.documentPath(p.id))} target="_blank" rel="noreferrer">
            Voucher PDF
          </a>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Payment">
          <Details
            rows={[
              ['Amount', <strong key="a">{formatPKR(p.amount)}</strong>],
              ['Supplier', <Link key="s" className="text-brand-700 hover:underline" href={`/suppliers/${p.supplier.id}`}>{p.supplier.name}</Link>],
              ['Date', p.date],
              ['Method', `${METHOD_LABELS[p.method]}${p.reference ? ` · ${p.reference}` : ''}`],
              ['Paid from', p.moneyAccount.name],
              ['Entered by', p.enteredBy.name],
              ['Status', <Badge key="st" tone={STATUS_TONE[p.status]}>{p.status}</Badge>],
            ]}
          />
          {p.attachment && <a className="mt-3 block text-sm text-brand-700 hover:underline" href={p.attachment.url} target="_blank" rel="noreferrer">Attachment: {p.attachment.filename}</a>}
        </Card>
        <Card title="Applied to invoices">
          <Table head={['Invoice', 'Project', 'Amount']}>
            {p.allocations.map((x) => (
              <tr key={x.invoiceId + x.amount}>
                <td className="px-2 py-2"><Link className="text-brand-700 hover:underline" href={`/purchases/${x.invoiceId}`}>{x.invoiceNumber}</Link>{x.appliedLater ? ' (applied later)' : ''}</td>
                <td className="px-2 py-2">{x.project.name}</td>
                <td className="px-2 py-2">{formatPKR(x.amount)}</td>
              </tr>
            ))}
            <tr>
              <td className="px-2 py-2" colSpan={2}>Advance not yet applied</td>
              <td className="px-2 py-2">{formatPKR(p.unallocated)}</td>
            </tr>
          </Table>
          {hasAdvance && can('supplier_payment.create') && (
            <form
              className="mt-3 grid gap-2 sm:grid-cols-[2fr_1fr_auto]"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                apply.mutate();
              }}
            >
              <Select value={a.invoiceId} onChange={(e) => setA({ ...a, invoiceId: e.target.value })} required>
                <option value="">Apply advance to invoice…</option>
                {open.data?.items.map((i) => <option key={i.id} value={i.id}>{i.number} · {i.project.name} · owes {formatPKR(i.outstanding)}</option>)}
              </Select>
              <Input inputMode="decimal" placeholder="Amount" value={a.amount} onChange={(e) => setA({ ...a, amount: e.target.value })} required />
              <Button type="submit" disabled={apply.isPending}>Apply</Button>
              {apply.error && <div className="sm:col-span-3"><Alert>{errorMessage(apply.error)}</Alert></div>}
            </form>
          )}
        </Card>
        {can('entry.reverse') && p.status === 'posted' && (
          <ReverseCard what="payment" run={(reason, k) => api.supplierPayments.reverse(id, { reason }, k)} onDone={(next) => qc.setQueryData(['supplier-payment', id], next)} />
        )}
      </div>
    </>
  );
}
