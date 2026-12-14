'use client';
import { newIdempotencyKey } from '@seds/api-client';
import { Decimal, formatPKR, money } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { qtyText, today, unitLabel } from '@/components/ops/common';
import { STATUS_TONE } from '@/components/sales/lines';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Table } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useCan } from '@/lib/session';

function NewWork() {
  const params = useSearchParams();
  const can = useCan();
  const qc = useQueryClient();
  const [f, setF] = useState({ assignmentId: params.get('assignmentId') ?? '', date: today(), qty: '', amount: '', description: '' });
  const [key, setKey] = useState(newIdempotencyKey);
  const [saved, setSaved] = useState<string | null>(null);
  const teamId = params.get('teamId') ?? undefined;
  const jobs = useQuery({ queryKey: ['assignments', 'active', teamId], queryFn: () => api.teams.assignments({ teamId, status: 'active' }) });
  const job = jobs.data?.find((j) => j.id === f.assignmentId);
  const fixed = job?.unit === 'fixed';
  const value = job && !fixed && f.qty && job.rate && /^\d+(\.\d+)?$/.test(f.qty) ? money(new Decimal(f.qty).times(job.rate)) : null;
  const recent = useQuery({ queryKey: ['work', f.assignmentId], queryFn: () => api.teams.work({ assignmentId: f.assignmentId }), enabled: !!f.assignmentId });
  const save = useMutation({
    mutationFn: () => api.teams.addWork({ assignmentId: f.assignmentId, date: f.date, qty: fixed ? null : f.qty, amount: fixed ? f.amount : null, description: f.description || null }, key),
    onSuccess: (m) => {
      setSaved(`Saved: ${formatPKR(m.amount)} of work${Number(m.advanceApplied) > 0 ? `, of which ${formatPKR(m.advanceApplied)} was covered by the advance` : ''}.`);
      setF({ ...f, qty: '', amount: '', description: '' });
      setKey(newIdempotencyKey());
      qc.invalidateQueries({ queryKey: ['work', f.assignmentId] });
    },
  });
  const [revKey] = useState(newIdempotencyKey);
  const reverse = useMutation({
    mutationFn: (id: string) => api.teams.reverseWork(id, { reason: 'Entered in error' }, `${revKey}-${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['work', f.assignmentId] }),
  });
  const errs = fieldErrors(save.error);
  return (
    <>
      <PageHeader title="Record completed work" subtitle="Quantity × the job's agreed rate, or the value of a fixed job. Any advance already paid is applied automatically." />
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setSaved(null);
          save.mutate();
        }}
      >
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Team and project" error={errs.assignmentId}>
              <Select value={f.assignmentId} onChange={(e) => setF({ ...f, assignmentId: e.target.value })} required>
                <option value="">Choose…</option>
                {jobs.data?.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.team.name} · {j.project.name} · {j.rate ? `${formatPKR(j.rate)} / ${unitLabel(j.unit)}` : 'fixed job'}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Date" error={errs.date}>
              <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
            </Field>
            {fixed ? (
              <Field label="Value of the job (PKR)" error={errs.amount ?? errs.qty}>
                <Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
              </Field>
            ) : (
              <Field label={`Completed quantity${job ? ` (${unitLabel(job.unit)})` : ''}`} error={errs.qty} hint={value ? `Work value ${formatPKR(value)}` : undefined}>
                <Input inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} required />
              </Field>
            )}
            <Field label="Description (optional)">
              <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Ground-floor slab steel" />
            </Field>
          </div>
          {save.error && <div className="mt-4"><Alert>{errorMessage(save.error)}</Alert></div>}
          {saved && <div className="mt-4"><Alert tone="success">{saved}</Alert></div>}
          <Button type="submit" className="mt-4" disabled={save.isPending || !f.assignmentId}>Save work</Button>
        </Card>
      </form>
      {recent.data && recent.data.length > 0 && (
        <Card title="Work recorded on this job" className="mt-6">
          <Table head={['Date', 'Quantity', 'Value', 'Advance applied', 'Entered by', 'Status', '']}>
            {recent.data.map((m) => (
              <tr key={m.id}>
                <td className="px-2 py-2">{m.date}</td>
                <td className="px-2 py-2">{m.qty ? `${qtyText(m.qty)} ${unitLabel(m.unit)}` : 'Fixed'}</td>
                <td className="px-2 py-2">{formatPKR(m.amount)}</td>
                <td className="px-2 py-2">{formatPKR(m.advanceApplied)}</td>
                <td className="px-2 py-2">{m.enteredBy.name}</td>
                <td className="px-2 py-2"><Badge tone={STATUS_TONE[m.status]}>{m.status}</Badge></td>
                <td className="px-2 py-2 text-right">
                  {m.status === 'posted' && can('entry.reverse') && (
                    <button className="text-sm text-red-700 hover:underline" disabled={reverse.isPending} onClick={() => reverse.mutate(m.id)}>
                      Reverse
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
          {reverse.error && <Alert>{errorMessage(reverse.error)}</Alert>}
        </Card>
      )}
    </>
  );
}

export default function NewWorkPage() {
  return (
    <Suspense>
      <NewWork />
    </Suspense>
  );
}
