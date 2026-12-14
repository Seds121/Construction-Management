'use client';
import { newIdempotencyKey } from '@seds/api-client';
import type { PaymentMethod } from '@seds/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { Alert, Button, Card, Field, Input, PageHeader, Select } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

function NewReceipt() {
  const router = useRouter();
  const params = useSearchParams();
  const [f, setF] = useState({
    projectId: params.get('projectId') ?? '',
    date: new Date().toISOString().slice(0, 10),
    amount: '',
    method: 'cash' as PaymentMethod,
    reference: '',
    description: '',
    stageId: '',
  });
  const [file, setFile] = useState<File | null>(null);
  // Generated when the form opens: a double click or a retry posts once.
  const [key] = useState(newIdempotencyKey);
  const projects = useQuery({ queryKey: ['projects', 'options', 'receipt'], queryFn: () => api.projects.options({ permission: 'receipt.create' }) });
  const stages = useQuery({ queryKey: ['payment-stages', f.projectId], queryFn: () => api.projects.paymentStages(f.projectId), enabled: !!f.projectId });
  const save = useMutation({
    mutationFn: async () => {
      const attachmentId = file ? (await api.attachments.upload(file, file.name)).id : null;
      return api.receipts.create(
        {
          projectId: f.projectId,
          date: f.date,
          amount: f.amount,
          method: f.method,
          reference: f.reference || null,
          description: f.description || null,
          attachmentId,
          allocations: f.stageId ? [{ paymentStageId: f.stageId, amount: f.amount }] : [],
        },
        key,
      );
    },
    onSuccess: (r) => router.push(`/receipts/${r.id}`),
  });
  const errs = fieldErrors(save.error);
  return (
    <>
      <PageHeader title="Record client payment" subtitle="The receipt number and your name are recorded automatically." />
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Project" error={errs.projectId}>
              <Select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value, stageId: '' })} required>
                <option value="">Choose…</option>
                {projects.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.customerName} ({p.code})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Payment stage" hint="Leave as advance if it is not for a particular stage yet." error={errs.allocations}>
              <Select value={f.stageId} onChange={(e) => setF({ ...f, stageId: e.target.value })} disabled={!f.projectId}>
                <option value="">Advance (not yet applied)</option>
                {stages.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Amount (PKR)" error={errs.amount}>
              <Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
            </Field>
            <Field label="Date" error={errs.date}>
              <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
            </Field>
            <Field label="Payment method">
              <Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as PaymentMethod })}>
                <option value="cash">Cash</option>
                <option value="transfer">Bank transfer</option>
                <option value="cheque">Cheque</option>
              </Select>
            </Field>
            <Field label="Transaction reference" error={errs.reference}>
              <Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="Cheque or transfer number" />
            </Field>
            <Field label="Description (optional)">
              <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
            </Field>
            <Field label="Receipt attachment (optional)">
              <Input type="file" accept="application/pdf,image/*" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
          </div>
          {save.error && (
            <div className="mt-4">
              <Alert>{errorMessage(save.error)}</Alert>
            </div>
          )}
          <Button type="submit" className="mt-4" disabled={save.isPending}>
            Save payment
          </Button>
        </Card>
      </form>
    </>
  );
}

export default function NewReceiptPage() {
  return (
    <Suspense>
      <NewReceipt />
    </Suspense>
  );
}
