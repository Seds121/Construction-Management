'use client';
import { newIdempotencyKey } from '@seds/api-client';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { METHOD_LABELS, STATUS_TONE } from '@/components/sales/lines';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Spinner, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function ReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const qc = useQueryClient();
  const r = useQuery({ queryKey: ['receipt', id], queryFn: () => api.receipts.get(id) });
  const [reason, setReason] = useState('');
  const [reverseKey] = useState(newIdempotencyKey);
  const reverse = useMutation({ mutationFn: () => api.receipts.reverse(id, { reason }, reverseKey), onSuccess: (next) => qc.setQueryData(['receipt', id], next) });
  const stages = useQuery({ queryKey: ['payment-stages', r.data?.project.id], queryFn: () => api.projects.paymentStages(r.data!.project.id), enabled: !!r.data && r.data.unallocated !== '0.00' && can('receipt.create') });
  const [alloc, setAlloc] = useState({ stageId: '', amount: '' });
  const allocate = useMutation({
    mutationFn: () => api.receipts.allocate(id, { allocations: [{ paymentStageId: alloc.stageId, amount: alloc.amount }] }),
    onSuccess: (next) => (qc.setQueryData(['receipt', id], next), setAlloc({ stageId: '', amount: '' })),
  });
  if (r.isLoading) return <Spinner />;
  if (!r.data) return <Alert>{errorMessage(r.error)}</Alert>;
  const d = r.data;
  return (
    <>
      <PageHeader
        title={`Receipt ${d.number}`}
        subtitle={`${d.customer.name} · ${d.project.name}`}
        actions={
          <a className="rounded-md border border-slate-300 bg-surface px-3.5 py-2 text-sm font-medium" href={api.url(api.receipts.documentPath(d.id))} target="_blank" rel="noreferrer">
            Receipt PDF
          </a>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Payment">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-500">Amount</dt>
            <dd className="font-semibold">{formatPKR(d.amount)}</dd>
            <dt className="text-slate-500">Date</dt>
            <dd>{d.date}</dd>
            <dt className="text-slate-500">Method</dt>
            <dd>
              {METHOD_LABELS[d.method]}
              {d.reference ? ` · ${d.reference}` : ''}
            </dd>
            <dt className="text-slate-500">Received into</dt>
            <dd>{d.moneyAccount.name}</dd>
            <dt className="text-slate-500">Entered by</dt>
            <dd>{d.enteredBy.name}</dd>
            <dt className="text-slate-500">Project</dt>
            <dd>
              <Link className="text-brand-700 hover:underline" href={`/projects/${d.project.id}`}>
                {d.project.code} {d.project.name}
              </Link>
            </dd>
            <dt className="text-slate-500">Status</dt>
            <dd>
              <Badge tone={STATUS_TONE[d.status]}>{d.status}</Badge>
            </dd>
          </dl>
          {d.attachment && (
            <a className="mt-3 block text-sm text-brand-700 hover:underline" href={d.attachment.url} target="_blank" rel="noreferrer">
              Attachment: {d.attachment.filename}
            </a>
          )}
        </Card>
        <Card title="Applied to stages">
          <Table head={['Stage', 'Amount']}>
            {d.allocations.map((a) => (
              <tr key={a.paymentStageId}>
                <td className="px-2 py-2">{a.stageName}</td>
                <td className="px-2 py-2">{formatPKR(a.amount)}</td>
              </tr>
            ))}
            <tr>
              <td className="px-2 py-2">Advance not yet applied</td>
              <td className="px-2 py-2">{formatPKR(d.unallocated)}</td>
            </tr>
          </Table>
          {d.status === 'posted' && d.unallocated !== '0.00' && can('receipt.create') && (
            <form
              className="mt-3 grid gap-2 sm:grid-cols-[2fr_1fr_auto]"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                allocate.mutate();
              }}
            >
              <Select value={alloc.stageId} onChange={(e) => setAlloc({ ...alloc, stageId: e.target.value })} required>
                <option value="">Apply to stage…</option>
                {stages.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <Input inputMode="decimal" placeholder="Amount" value={alloc.amount} onChange={(e) => setAlloc({ ...alloc, amount: e.target.value })} required />
              <Button type="submit" disabled={allocate.isPending}>
                Apply
              </Button>
              {allocate.error && <div className="sm:col-span-3"><Alert>{errorMessage(allocate.error)}</Alert></div>}
            </form>
          )}
        </Card>
        {can('entry.reverse') && d.status === 'posted' && (
          <Card title="Correct this payment">
            <p className="mb-3 text-sm text-slate-600">A correction posts a reversal. The original receipt stays visible, marked reversed. Then record the correct payment.</p>
            <form
              className="space-y-3"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                reverse.mutate();
              }}
            >
              <Field label="Reason">
                <Input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} />
              </Field>
              <Button type="submit" variant="danger" disabled={reverse.isPending}>
                Reverse receipt
              </Button>
              {reverse.error && <Alert>{errorMessage(reverse.error)}</Alert>}
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
