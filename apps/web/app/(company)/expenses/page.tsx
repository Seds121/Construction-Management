'use client';
import { formatPKR } from '@seds/domain';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { LinkButton } from '@/components/ops/common';
import { METHOD_LABELS, STATUS_TONE } from '@/components/sales/lines';
import { Badge, Card, Input, PageHeader, Select, Spinner, Stat, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function ExpensesPage() {
  const can = useCan();
  const [f, setF] = useState({ q: '', categoryId: '', allocation: '', from: '', to: '' });
  const cats = useQuery({ queryKey: ['expense-categories'], queryFn: () => api.expenses.categories() });
  const list = useQuery({ queryKey: ['expenses', f], queryFn: () => api.expenses.list({ ...f, limit: 100 }) });
  return (
    <>
      <PageHeader
        title="Company expenses"
        subtitle="Overheads and direct project costs paid from the company account. Each is recorded once."
        actions={can('expense.create') && <LinkButton href="/expenses/new">Record expense</LinkButton>}
      />
      <Card>
        <div className="mb-4 grid gap-2 sm:grid-cols-5">
          <Input placeholder="Voucher or description" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          <Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
            <option value="">All categories</option>
            {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select value={f.allocation} onChange={(e) => setF({ ...f, allocation: e.target.value })}>
            <option value="">Company and project</option>
            <option value="company">Company overhead</option>
            <option value="project">Project expenses</option>
          </Select>
          <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="From" />
          <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="To" />
        </div>
        {list.data && (
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Total (posted)" value={formatPKR(list.data.totalAmount)} />
            <Stat label="Records" value={list.data.total} />
          </div>
        )}
        {list.isLoading ? (
          <Spinner />
        ) : (
          <Table head={['Voucher', 'Date', 'Category', 'Description', 'Allocation', 'Method', 'Amount', 'Status']} empty={list.data?.items.length ? undefined : 'No expenses for this selection.'}>
            {list.data?.items.map((e) => (
              <tr key={e.id}>
                <td className="px-2 py-2"><Link className="text-brand-700 hover:underline" href={`/expenses/${e.id}`}>{e.number}</Link></td>
                <td className="px-2 py-2">{e.date}</td>
                <td className="px-2 py-2">{e.category.name}</td>
                <td className="px-2 py-2">{e.description}</td>
                <td className="px-2 py-2">{e.project ? e.project.name : 'Company overhead'}</td>
                <td className="px-2 py-2">{METHOD_LABELS[e.method]}</td>
                <td className="px-2 py-2">{formatPKR(e.amount)}</td>
                <td className="px-2 py-2"><Badge tone={STATUS_TONE[e.status]}>{e.status}</Badge></td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
