'use client';
import { CONTRACT_TYPE_LABELS } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { STATUS_TONE } from '@/components/sales/lines';
import { Badge, Card, Input, PageHeader, Spinner, Table } from '@/components/ui';
import { api } from '@/lib/api';

export default function QuotationsPage() {
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['quotations', q], queryFn: () => api.quotations.list({ q, limit: 100 }) });
  return (
    <>
      <PageHeader
        title="Quotations"
        actions={
          <Link href="/quotations/new" className="rounded-md bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700">
            New quotation
          </Link>
        }
      />
      <Card actions={<Input placeholder="Search number, customer or location" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />}>
        {list.isLoading ? (
          <Spinner />
        ) : (
          <Table head={['No.', 'Customer', 'Location', 'Type', 'Total', 'Status']} empty={list.data?.items.length ? undefined : 'No quotations yet.'}>
            {list.data?.items.map((r) => (
              <tr key={r.id}>
                <td className="px-2 py-2">
                  <Link className="text-brand-700 hover:underline" href={`/quotations/${r.id}`}>
                    {r.number}
                    {r.version > 1 ? ` rev ${r.version}` : ''}
                  </Link>
                </td>
                <td className="px-2 py-2">{r.customer.name}</td>
                <td className="px-2 py-2">{r.location}</td>
                <td className="px-2 py-2">{CONTRACT_TYPE_LABELS[r.contractType]}</td>
                <td className="px-2 py-2">{formatPKR(r.total)}</td>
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
