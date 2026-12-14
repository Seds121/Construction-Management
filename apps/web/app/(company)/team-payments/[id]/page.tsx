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

export default function TeamPaymentPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const qc = useQueryClient();
  const r = useQuery({ queryKey: ['team-payment', id], queryFn: () => api.teams.payment(id) });
  if (r.isLoading) return <Spinner />;
  if (!r.data) return <Alert>{errorMessage(r.error)}</Alert>;
  const p = r.data;
  return (
    <>
      <PageHeader
        title={`Team payment ${p.number}`}
        subtitle={`${p.team.name} · ${p.project.name}`}
        actions={
          <a className="rounded-md border border-slate-300 bg-surface px-3.5 py-2 text-sm font-medium" href={api.url(api.teams.paymentDocumentPath(p.id))} target="_blank" rel="noreferrer">
            Voucher PDF
          </a>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Payment">
          <Details
            rows={[
              ['Amount', <strong key="a">{formatPKR(p.amount)}</strong>],
              ['Settled unpaid work', formatPKR(p.appliedToPayable)],
              ['Held as advance', formatPKR(p.advance)],
              ['Date', p.date],
              ['Method', `${METHOD_LABELS[p.method]}${p.reference ? ` · ${p.reference}` : ''}`],
              ['Work reference', p.workReference ?? '—'],
              ['Paid from', p.moneyAccount.name],
              ['Team', <Link key="t" className="text-brand-700 hover:underline" href={`/teams/${p.team.id}`}>{p.team.name}</Link>],
              ['Project', <Link key="p" className="text-brand-700 hover:underline" href={`/projects/${p.project.id}`}>{p.project.code} {p.project.name}</Link>],
              ['Entered by', p.enteredBy.name],
              ['Status', <Badge key="s" tone={STATUS_TONE[p.status]}>{p.status}</Badge>],
            ]}
          />
          {p.attachment && (
            <a className="mt-3 block text-sm text-brand-700 hover:underline" href={p.attachment.url} target="_blank" rel="noreferrer">
              Attachment: {p.attachment.filename}
            </a>
          )}
        </Card>
        {can('entry.reverse') && p.status === 'posted' && (
          <ReverseCard what="payment" run={(reason, key) => api.teams.reversePayment(id, { reason }, key)} onDone={(next) => qc.setQueryData(['team-payment', id], next)} />
        )}
      </div>
    </>
  );
}
