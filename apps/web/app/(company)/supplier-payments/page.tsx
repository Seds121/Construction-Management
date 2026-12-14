'use client';
import { formatPKR } from '@seds/domain';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { LinkButton } from '@/components/ops/common';
import { METHOD_LABELS, STATUS_TONE } from '@/components/sales/lines';
import { Badge, Card, Input, PageHeader, Spinner, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function SupplierPaymentsPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['supplier-payments', q], queryFn: () => api.supplierPayments.list({ q, limit: 100 }) });
  return (
    <>
      <PageHeader title="Supplier payments" actions={can('supplier_payment.create') && <LinkButton href="/supplier-payments/new">Pay a supplier</LinkButton>} />
      <Card actions={<Input placeholder="Voucher, supplier or reference" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />}>
        {list.isLoading ? (
          <Spinner />
        ) : (
          <Table head={['Voucher', 'Date', 'Supplier', 'Method', 'Reference', 'Amount', 'Status']} empty={list.data?.items.length ? undefined : 'No supplier payments yet.'}>
            {list.data?.items.map((p) => (
              <tr key={p.id}>
                <td className="px-2 py-2"><Link className="text-brand-700 hover:underline" href={`/supplier-payments/${p.id}`}>{p.number}</Link></td>
                <td className="px-2 py-2">{p.date}</td>
                <td className="px-2 py-2">{p.supplier.name}</td>
                <td className="px-2 py-2">{METHOD_LABELS[p.method]}</td>
                <td className="px-2 py-2">{p.reference}</td>
                <td className="px-2 py-2">{formatPKR(p.amount)}</td>
                <td className="px-2 py-2"><Badge tone={STATUS_TONE[p.status]}>{p.status}</Badge></td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
