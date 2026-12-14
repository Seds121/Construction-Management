'use client';
import { formatPKR } from '@seds/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { LinkButton, qtyText, unitLabel } from '@/components/ops/common';
import { STATUS_TONE } from '@/components/sales/lines';
import { Alert, Badge, Card, Input, PageHeader, Spinner, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';
import { newIdempotencyKey } from '@seds/api-client';
import { useMutation } from '@tanstack/react-query';

export default function TransfersPage() {
  const can = useCan();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['transfers', q], queryFn: () => api.transfers.list({ q, limit: 100 }) });
  const [key] = useState(newIdempotencyKey);
  const reverse = useMutation({
    mutationFn: (id: string) => api.transfers.reverse(id, { reason: 'Transfer entered in error' }, `${key}-${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['transfers'] }),
  });
  return (
    <>
      <PageHeader title="Material transfers" subtitle="Leftover material moved between sites at its original recorded cost." actions={can('transfer.create') && <LinkButton href="/transfers/new">New transfer</LinkButton>} />
      <Card actions={<Input placeholder="Transfer no., material or project" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />}>
        {list.isLoading ? (
          <Spinner />
        ) : (
          <Table head={['Transfer', 'Date', 'Material', 'Quantity', 'From', 'To', 'Value', 'Purchase', 'Status', '']} empty={list.data?.items.length ? undefined : 'No transfers yet.'}>
            {list.data?.items.map((t) => (
              <tr key={t.id}>
                <td className="px-2 py-2">{t.number}</td>
                <td className="px-2 py-2">{t.date}</td>
                <td className="px-2 py-2">{t.material.name}</td>
                <td className="px-2 py-2">{qtyText(t.qty)} {unitLabel(t.unit)}</td>
                <td className="px-2 py-2">{t.fromProject.name}</td>
                <td className="px-2 py-2">{t.toProject.name}</td>
                <td className="px-2 py-2">{formatPKR(t.value)}</td>
                <td className="px-2 py-2">{t.purchase.number}</td>
                <td className="px-2 py-2"><Badge tone={STATUS_TONE[t.status]}>{t.status}</Badge></td>
                <td className="px-2 py-2 text-right">
                  {t.status === 'posted' && can('entry.reverse') && <button className="text-sm text-red-700 hover:underline" onClick={() => reverse.mutate(t.id)}>Reverse</button>}
                </td>
              </tr>
            ))}
          </Table>
        )}
        {reverse.error && <Alert>{errorMessage(reverse.error)}</Alert>}
      </Card>
    </>
  );
}
