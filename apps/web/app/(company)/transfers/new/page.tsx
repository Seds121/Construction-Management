'use client';
import { newIdempotencyKey } from '@seds/api-client';
import { Decimal, formatPKR, money } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { qtyText, today, unitLabel } from '@/components/ops/common';
import { Alert, Button, Card, Field, Input, PageHeader, Select } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

export default function NewTransferPage() {
  const router = useRouter();
  const [f, setF] = useState({ fromProjectId: '', toProjectId: '', purchaseLineId: '', qty: '', date: today(), remarks: '' });
  const [confirmed, setConfirmed] = useState(false);
  const [key] = useState(newIdempotencyKey);
  const projects = useQuery({ queryKey: ['projects', 'options', 'transfer'], queryFn: () => api.projects.options({ permission: 'transfer.create' }) });
  const sources = useQuery({ queryKey: ['transfer-sources', f.fromProjectId], queryFn: () => api.transfers.sources(f.fromProjectId), enabled: !!f.fromProjectId });
  const src = sources.data?.find((s) => s.purchaseLineId === f.purchaseLineId);
  const value = src && /^\d+(\.\d+)?$/.test(f.qty) ? money(new Decimal(f.qty).times(src.unitRate)) : null;
  const save = useMutation({ mutationFn: () => api.transfers.create({ ...f, remarks: f.remarks || null }, key), onSuccess: () => router.push('/transfers') });
  const errs = fieldErrors(save.error);
  return (
    <>
      <PageHeader title="Transfer material between projects" subtitle="Moves the original recorded cost from the sending project to the receiving one. No purchase, payment or expense is created." />
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Sending project" error={errs.fromProjectId}>
              <Select value={f.fromProjectId} onChange={(e) => setF({ ...f, fromProjectId: e.target.value, purchaseLineId: '' })} required>
                <option value="">Choose…</option>
                {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
              </Select>
            </Field>
            <Field label="Receiving project" error={errs.toProjectId}>
              <Select value={f.toProjectId} onChange={(e) => setF({ ...f, toProjectId: e.target.value })} required>
                <option value="">Choose…</option>
                {projects.data?.filter((p) => p.id !== f.fromProjectId).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
              </Select>
            </Field>
            <Field label="Material and original purchase" error={errs.purchaseLineId} hint={f.fromProjectId && sources.data?.length === 0 ? 'No purchased material is recorded on this project.' : undefined}>
              <Select value={f.purchaseLineId} onChange={(e) => setF({ ...f, purchaseLineId: e.target.value })} required disabled={!f.fromProjectId}>
                <option value="">Choose…</option>
                {sources.data?.map((s) => (
                  <option key={s.purchaseLineId} value={s.purchaseLineId}>
                    {s.material.name} · {s.purchaseNumber} ({s.date}) · {formatPKR(s.unitRate)} / {unitLabel(s.unit)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={`Quantity${src ? ` (${unitLabel(src.unit)})` : ''}`} error={errs.qty} hint={src ? `Recorded quantity available: ${qtyText(src.recordedAvailable)} ${unitLabel(src.unit)}. This is not physical stock.` : undefined}>
              <Input inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} required />
            </Field>
            <Field label="Date" error={errs.date}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></Field>
            <Field label="Remarks"><Input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
          </div>
          {value && <p className="mt-4 text-sm">Transferred value: <strong>{formatPKR(value)}</strong> at the original unit cost of {formatPKR(src!.unitRate)}.</p>}
          <label className="mt-4 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>I confirm this material physically exists at the sending site. The system cannot check stock because daily consumption is not tracked.</span>
          </label>
          {save.error && <div className="mt-4"><Alert>{errorMessage(save.error)}</Alert></div>}
          <Button type="submit" className="mt-4" disabled={save.isPending || !confirmed}>Save transfer</Button>
        </Card>
      </form>
    </>
  );
}
