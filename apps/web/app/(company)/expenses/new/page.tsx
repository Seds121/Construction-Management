'use client';
import { newIdempotencyKey } from '@seds/api-client';
import type { ExpenseAllocation, PaymentMethod } from '@seds/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { MethodSelect, today } from '@/components/ops/common';
import { Alert, Button, Card, Field, Input, PageHeader, Select } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

function NewExpense() {
  const router = useRouter();
  const params = useSearchParams();
  const [f, setF] = useState({
    categoryId: '',
    date: today(),
    amount: '',
    method: 'cash' as PaymentMethod,
    reference: '',
    description: '',
    allocation: (params.get('projectId') ? 'project' : 'company') as ExpenseAllocation,
    projectId: params.get('projectId') ?? '',
  });
  const [file, setFile] = useState<File | null>(null);
  const [key] = useState(newIdempotencyKey);
  const cats = useQuery({ queryKey: ['expense-categories'], queryFn: () => api.expenses.categories() });
  const projects = useQuery({ queryKey: ['projects', 'options'], queryFn: () => api.projects.options({}), enabled: f.allocation === 'project' });
  const save = useMutation({
    mutationFn: async () => {
      const attachmentId = file ? (await api.attachments.upload(file, file.name)).id : null;
      return api.expenses.create(
        {
          categoryId: f.categoryId,
          date: f.date,
          amount: f.amount,
          method: f.method,
          reference: f.reference || null,
          description: f.description,
          allocation: f.allocation,
          projectId: f.allocation === 'project' ? f.projectId : null,
          attachmentId,
        },
        key,
      );
    },
    onSuccess: (e) => router.push(`/expenses/${e.id}`),
  });
  const errs = fieldErrors(save.error);
  return (
    <>
      <PageHeader title="Record expense" subtitle="Record a cost once: as company overhead, or against the one project it is for." />
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" error={errs.categoryId}>
              <Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })} required>
                <option value="">Choose…</option>
                {cats.data?.filter((c) => c.status === 'active').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Amount (PKR)" error={errs.amount}>
              <Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
            </Field>
            <Field label="Date" error={errs.date}>
              <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
            </Field>
            <Field label="Payment method"><MethodSelect value={f.method} onChange={(m) => setF({ ...f, method: m })} /></Field>
            <Field label="Description" error={errs.description}>
              <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Daily fuel expense" required />
            </Field>
            <Field label="Reference (optional)"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="Bill or cheque number" /></Field>
            <Field label="Allocation" error={errs.allocation}>
              <Select value={f.allocation} onChange={(e) => setF({ ...f, allocation: e.target.value as ExpenseAllocation })}>
                <option value="company">Company overhead</option>
                <option value="project">Direct project expense</option>
              </Select>
            </Field>
            {f.allocation === 'project' && (
              <Field label="Project" error={errs.projectId}>
                <Select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })} required>
                  <option value="">Choose…</option>
                  {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                </Select>
              </Field>
            )}
            <Field label="Receipt (optional)">
              <Input type="file" accept="application/pdf,image/*" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
          </div>
          {save.error && <div className="mt-4"><Alert>{errorMessage(save.error)}</Alert></div>}
          <Button type="submit" className="mt-4" disabled={save.isPending}>Save expense</Button>
        </Card>
      </form>
    </>
  );
}

export default function NewExpensePage() {
  return (
    <Suspense>
      <NewExpense />
    </Suspense>
  );
}
