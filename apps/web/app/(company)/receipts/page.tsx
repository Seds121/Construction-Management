'use client';
import { formatPKR } from '@seds/domain';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { METHOD_LABELS, STATUS_TONE } from '@/components/sales/lines';
import { Badge, Card, Input, PageHeader, Spinner, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function ReceiptsPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['receipts', q], queryFn: () => api.receipts.list({ q, limit: 100 }) });
  return (
    <>
      <PageHeader
        title="Client payments"
        actions={
          can('receipt.create') && (
            <Link href="/receipts/new" className="rounded-md bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700">
              Record payment
            </Link>
          )
        }
      />
      <Card actions={<Input placeholder="Receipt no., customer, project or reference" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />}>
        {list.isLoading ? (
          <Spinner />
        ) : (
          <Table head={['Receipt', 'Date', 'Customer', 'Project', 'Method', 'Amount', 'Status']} empty={list.data?.items.length ? undefined : 'No payments yet.'}>
            {list.data?.items.map((r) => (
              <tr key={r.id}>
                <td className="px-2 py-2">
                  <Link className="text-brand-700 hover:underline" href={`/receipts/${r.id}`}>
                    {r.number}
                  </Link>
                </td>
                <td className="px-2 py-2">{r.date}</td>
                <td className="px-2 py-2">{r.customer.name}</td>
                <td className="px-2 py-2">{r.project.name}</td>
                <td className="px-2 py-2">{METHOD_LABELS[r.method]}</td>
                <td className="px-2 py-2">{formatPKR(r.amount)}</td>
                <td className="px-2 py-2">
                  <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
