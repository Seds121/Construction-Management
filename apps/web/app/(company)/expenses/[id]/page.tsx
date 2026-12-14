'use client';
import { formatPKR } from '@seds/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Details, ReverseCard } from '@/components/ops/common';
import { METHOD_LABELS, STATUS_TONE } from '@/components/sales/lines';
import { Alert, Badge, Card, PageHeader, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function ExpensePage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const qc = useQueryClient();
  const r = useQuery({ queryKey: ['expense', id], queryFn: () => api.expenses.get(id) });
  if (r.isLoading) return <Spinner />;
  if (!r.data) return <Alert>{errorMessage(r.error)}</Alert>;
  const e = r.data;
  return (
    <>
      <PageHeader
        title={`Expense ${e.number}`}
        subtitle={`${e.category.name} · ${e.project ? e.project.name : 'Company overhead'}`}
        actions={
          <a className="rounded-md border border-slate-300 bg-surface px-3.5 py-2 text-sm font-medium" href={api.url(api.expenses.documentPath(e.id))} target="_blank" rel="noreferrer">
            Voucher PDF
          </a>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Expense">
          <Details
            rows={[
              ['Amount', <strong key="a">{formatPKR(e.amount)}</strong>],
              ['Category', e.category.name],
              ['Description', e.description],
              ['Allocation', e.project ? <Link key="p" className="text-brand-700 hover:underline" href={`/projects/${e.project.id}`}>{e.project.code} {e.project.name}</Link> : 'Company overhead'],
              ['Date', e.date],
              ['Method', `${METHOD_LABELS[e.method]}${e.reference ? ` · ${e.reference}` : ''}`],
              ['Paid from', e.moneyAccount.name],
              ['Entered by', e.enteredBy.name],
              ['Status', <Badge key="s" tone={STATUS_TONE[e.status]}>{e.status}</Badge>],
            ]}
          />
          {e.attachment && (
            <a className="mt-3 block text-sm text-brand-700 hover:underline" href={e.attachment.url} target="_blank" rel="noreferrer">
              Receipt: {e.attachment.filename}
            </a>
          )}
        </Card>
        {can('entry.reverse') && e.status === 'posted' && (
          <ReverseCard what="expense" run={(reason, key) => api.expenses.reverse(id, { reason }, key)} onDone={(next) => qc.setQueryData(['expense', id], next)} />
        )}
      </div>
    </>
  );
}
