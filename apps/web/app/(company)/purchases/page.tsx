'use client';
import { formatPKR } from '@seds/domain';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { LinkButton } from '@/components/ops/common';
import { STATUS_TONE } from '@/components/sales/lines';
import { Badge, Card, Field, Input, PageHeader, Select, Spinner, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { useCan } from '@/lib/session';

/** Purchase register with the report filters from requirements 08B: dates, supplier, project, material, cash or credit. */
export default function PurchasesPage() {
  const can = useCan();
  const [f, setF] = useState({ q: '', supplierId: '', projectId: '', materialId: '', from: '', to: '', payment: '', outstanding: '' });
  const query = Object.fromEntries(Object.entries({ ...f, limit: 100 }).filter(([, v]) => v !== ''));
  const list = useQuery({ queryKey: ['purchases', query], queryFn: () => api.purchases.list(query) });
  const suppliers = useQuery({ queryKey: ['suppliers', 'picker'], queryFn: () => api.suppliers.list({ limit: 100 }) });
  const projects = useQuery({ queryKey: ['projects', 'options'], queryFn: () => api.projects.options({}) });
  const materials = useQuery({ queryKey: ['materials'], queryFn: api.suppliers.materials });
  return (
    <>
      <PageHeader
        title="Material purchases"
        subtitle="Bought for and delivered to each site. No warehouse stock is kept."
        actions={
          <div className="flex gap-2">
            {can('transfer.create') && <LinkButton href="/transfers" secondary>Transfers</LinkButton>}
            {can('purchase.create') && <LinkButton href="/purchases/new">Record purchase</LinkButton>}
          </div>
        }
      />
      <Card className="mb-6">
        <div className="grid gap-3 sm:grid-cols-4 lg:grid-cols-8">
          <Field label="Search"><Input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="No. or invoice" /></Field>
          <Field label="Supplier">
            <Select value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })}>
              <option value="">All</option>
              {suppliers.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Project">
            <Select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}>
              <option value="">All</option>
              {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Material">
            <Select value={f.materialId} onChange={(e) => setF({ ...f, materialId: e.target.value })}>
              <option value="">All</option>
              {materials.data?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          <Field label="From"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="To"><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          <Field label="Paid">
            <Select value={f.payment} onChange={(e) => setF({ ...f, payment: e.target.value })}>
              <option value="">Cash and credit</option>
              <option value="cash">Cash (paid in full)</option>
              <option value="credit">Credit</option>
            </Select>
          </Field>
          <Field label="Show">
            <Select value={f.outstanding} onChange={(e) => setF({ ...f, outstanding: e.target.value })}>
              <option value="">All</option>
              <option value="true">Outstanding only</option>
            </Select>
          </Field>
        </div>
      </Card>
      <Card>
        {list.isLoading ? (
          <Spinner />
        ) : (
          <Table head={['Purchase', 'Date', 'Supplier', 'Project', 'Invoice', 'Total', 'Paid at purchase', 'Outstanding', 'Status']} empty={list.data?.items.length ? undefined : 'No purchases match.'}>
            {list.data?.items.map((p) => (
              <tr key={p.id}>
                <td className="px-2 py-2"><Link className="text-brand-700 hover:underline" href={`/purchases/${p.id}`}>{p.number}</Link></td>
                <td className="px-2 py-2">{p.date}</td>
                <td className="px-2 py-2">{p.supplier.name}</td>
                <td className="px-2 py-2">{p.project.name}</td>
                <td className="px-2 py-2">{p.invoiceRef}</td>
                <td className="px-2 py-2">{formatPKR(p.total)}</td>
                <td className="px-2 py-2">{formatPKR(p.paidNow)}</td>
                <td className="px-2 py-2">{formatPKR(p.outstanding)}</td>
                <td className="px-2 py-2"><Badge tone={STATUS_TONE[p.status]}>{p.status}</Badge></td>
              </tr>
            ))}
            {list.data && list.data.items.length > 0 && (
              <tr className="font-semibold">
                <td className="px-2 py-2" colSpan={5}>Total shown</td>
                <td className="px-2 py-2">{formatPKR(list.data.totals.total)}</td>
                <td />
                <td className="px-2 py-2">{formatPKR(list.data.totals.outstanding)}</td>
                <td />
              </tr>
            )}
          </Table>
        )}
      </Card>
    </>
  );
}
