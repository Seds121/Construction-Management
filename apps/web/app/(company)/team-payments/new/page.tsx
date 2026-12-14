'use client';
import { newIdempotencyKey } from '@seds/api-client';
import type { PaymentMethod } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { MethodSelect, today } from '@/components/ops/common';
import { Alert, Button, Card, Field, Input, PageHeader, Select } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useCan } from '@/lib/session';

function NewTeamPayment() {
  const router = useRouter();
  const params = useSearchParams();
  const can = useCan();
  const [f, setF] = useState({ teamId: params.get('teamId') ?? '', projectId: params.get('projectId') ?? '', date: today(), amount: '', method: 'cash' as PaymentMethod, reference: '', workReference: '' });
  const [file, setFile] = useState<File | null>(null);
  const [key] = useState(newIdempotencyKey);
  const teams = useQuery({ queryKey: ['teams', 'picker'], queryFn: () => api.teams.list({ limit: 100 }) });
  const jobs = useQuery({ queryKey: ['assignments', 'active', f.teamId], queryFn: () => api.teams.assignments({ teamId: f.teamId, status: 'all' }), enabled: !!f.teamId });
  const projects = useQuery({ queryKey: ['projects', 'options', 'team_payment'], queryFn: () => api.projects.options({ permission: 'team_payment.create' }) });
  const ledger = useQuery({ queryKey: ['team-ledger', f.teamId], queryFn: () => api.teams.ledger(f.teamId), enabled: !!f.teamId && can('party.read_balance') });
  const here = ledger.data?.projects.find((p) => p.project.id === f.projectId);
  // Projects where this team has a job come first.
  const jobProjects = new Set(jobs.data?.map((j) => j.project.id));
  const sorted = [...(projects.data ?? [])].sort((a, b) => Number(jobProjects.has(b.id)) - Number(jobProjects.has(a.id)));
  const save = useMutation({
    mutationFn: async () => {
      const attachmentId = file ? (await api.attachments.upload(file, file.name)).id : null;
      return api.teams.pay({ teamId: f.teamId, projectId: f.projectId, date: f.date, amount: f.amount, method: f.method, reference: f.reference || null, workReference: f.workReference || null, attachmentId }, key);
    },
    onSuccess: (p) => router.push(`/team-payments/${p.id}`),
  });
  const errs = fieldErrors(save.error);
  return (
    <>
      <PageHeader title="Pay a team" subtitle="Settles unpaid work on the project first; anything more is kept as an advance, not a second cost." />
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Team" error={errs.teamId}>
              <Select value={f.teamId} onChange={(e) => setF({ ...f, teamId: e.target.value })} required>
                <option value="">Choose…</option>
                {teams.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.code})</option>)}
              </Select>
            </Field>
            <Field label="Project" error={errs.projectId} hint={here ? `Unpaid work ${formatPKR(here.payable)} · advance held ${formatPKR(here.advance)}` : undefined}>
              <Select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })} required>
                <option value="">Choose…</option>
                {sorted.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code}){jobProjects.has(p.id) ? ' · has a job' : ''}</option>)}
              </Select>
            </Field>
            <Field label="Amount (PKR)" error={errs.amount}>
              <Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
            </Field>
            <Field label="Date" error={errs.date}>
              <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
            </Field>
            <Field label="Payment method"><MethodSelect value={f.method} onChange={(m) => setF({ ...f, method: m })} /></Field>
            <Field label="Transaction reference"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="Cheque or transfer number" /></Field>
            <Field label="Work reference"><Input value={f.workReference} onChange={(e) => setF({ ...f, workReference: e.target.value })} placeholder="e.g. Ground-floor slab steel" /></Field>
            <Field label="Attachment (optional)">
              <Input type="file" accept="application/pdf,image/*" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
          </div>
          {save.error && <div className="mt-4"><Alert>{errorMessage(save.error)}</Alert></div>}
          <Button type="submit" className="mt-4" disabled={save.isPending}>Save payment</Button>
        </Card>
      </form>
    </>
  );
}

export default function NewTeamPaymentPage() {
  return (
    <Suspense>
      <NewTeamPayment />
    </Suspense>
  );
}
