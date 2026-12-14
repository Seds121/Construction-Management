'use client';
import { formatPKR } from '@seds/domain';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Details, LinkButton } from '@/components/ops/common';
import { Alert, Card, Field, Input, PageHeader, Spinner, Stat, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

const KIND_LABEL: Record<string, string> = { purchase: 'Purchase', paid_at_purchase: 'Paid at purchase', payment: 'Payment', return: 'Return', advance_applied: 'Advance applied' };

export default function SupplierPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const [range, setRange] = useState({ from: '', to: '' });
  const s = useQuery({ queryKey: ['supplier', id], queryFn: () => api.suppliers.get(id) });
  const st = useQuery({ queryKey: ['supplier-statement', id, range], queryFn: () => api.suppliers.statement(id, { from: range.from || undefined, to: range.to || undefined }), enabled: can('party.read_balance') });
  if (s.isLoading) return <Spinner />;
  if (!s.data) return <Alert>{errorMessage(s.error)}</Alert>;
  const sup = s.data;
  const b = st.data?.balance;
  return (
    <>
      <PageHeader
        title={sup.name}
        subtitle={sup.code}
        actions={
          <div className="flex gap-2">
            {st.data && (
              <a className="rounded-md border border-slate-300 bg-surface px-3.5 py-2 text-sm font-medium" href={api.url(api.suppliers.statementPath(id, { from: range.from || undefined, to: range.to || undefined }))} target="_blank" rel="noreferrer">
                Statement PDF
              </a>
            )}
            {can('purchase.create') && <LinkButton href={`/purchases/new?supplierId=${id}`} secondary>Record purchase</LinkButton>}
            {can('supplier_payment.create') && <LinkButton href={`/supplier-payments/new?supplierId=${id}`}>Pay supplier</LinkButton>}
          </div>
        }
      />
      {b && (
        <div className="mb-6 grid gap-3 sm:grid-cols-4">
          <Stat label="Total purchases" value={formatPKR(b.purchases)} />
          <Stat label="Total payments" value={formatPKR(b.paid)} />
          <Stat label="Outstanding" value={formatPKR(b.outstanding)} tone={Number(b.outstanding) > 0 ? 'red' : undefined} />
          <Stat label="Advance held" value={formatPKR(b.advance)} />
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Supplier profile">
          <Details rows={[['Phone', sup.phone ?? '—'], ['Address', sup.address ?? '—'], ['Bank details', sup.bankDetails ?? '—'], ['Status', sup.status]]} />
        </Card>
        {st.data && (
          <Card title="Open invoices" className="lg:col-span-2">
            <Table head={['Purchase', 'Date', 'Project', 'Total', 'Outstanding']} empty={st.data.openInvoices.length ? undefined : 'Nothing outstanding.'}>
              {st.data.openInvoices.map((i) => (
                <tr key={i.id}>
                  <td className="px-2 py-2"><Link className="text-brand-700 hover:underline" href={`/purchases/${i.id}`}>{i.number}</Link>{i.invoiceRef ? ` · ${i.invoiceRef}` : ''}</td>
                  <td className="px-2 py-2">{i.date}</td>
                  <td className="px-2 py-2">{i.project.name}</td>
                  <td className="px-2 py-2">{formatPKR(i.total)}</td>
                  <td className="px-2 py-2 font-medium">{formatPKR(i.outstanding)}</td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
      </div>
      {st.data && (
        <Card
          title="Purchase and payment statement"
          className="mt-6"
          actions={
            <div className="flex gap-2">
              <Field label="From"><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
              <Field label="To"><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
            </div>
          }
        >
          <Table head={['Date', 'Type', 'Reference', 'Project', 'Description', 'Purchases', 'Payments / returns', 'Balance']} empty={st.data.rows.length ? undefined : 'No transactions in this period.'}>
            {st.data.rows.map((r, i) => (
              <tr key={i}>
                <td className="px-2 py-2">{r.date}</td>
                <td className="px-2 py-2">{KIND_LABEL[r.kind]}</td>
                <td className="px-2 py-2">{r.reference}</td>
                <td className="px-2 py-2">{r.project?.name}</td>
                <td className="px-2 py-2">{r.description}</td>
                <td className="px-2 py-2">{Number(r.credit) ? formatPKR(r.credit) : ''}</td>
                <td className="px-2 py-2">{Number(r.debit) ? formatPKR(r.debit) : ''}</td>
                <td className="px-2 py-2 font-medium">{formatPKR(r.balance)}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}
