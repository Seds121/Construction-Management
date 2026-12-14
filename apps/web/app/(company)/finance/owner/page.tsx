'use client';
import { newIdempotencyKey } from '@seds/api-client';
import type { PaymentMethod } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { MethodSelect, today } from '@/components/ops/common';
import { METHOD_LABELS } from '@/components/sales/lines';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Spinner, Table } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function OwnerTransactionsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const [f, setF] = useState({ kind: 'deposit' as 'deposit' | 'withdrawal', date: today(), amount: '', method: 'transfer' as PaymentMethod, reference: '', description: '' });
  const [key, setKey] = useState(newIdempotencyKey);
  const list = useQuery({ queryKey: ['owner-transactions'], queryFn: () => api.owner.list({ limit: 100 }) });
  const save = useMutation({
    mutationFn: () => api.owner.create({ ...f, reference: f.reference || null, description: f.description || null }, key),
    onSuccess: () => {
      setKey(newIdempotencyKey());
      setF({ ...f, amount: '', reference: '', description: '' });
      void qc.invalidateQueries({ queryKey: ['owner-transactions'] });
      void qc.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
  const reverse = useMutation({
    mutationFn: (id: string) => api.owner.reverse(id, { reason: 'Corrected by owner' }, newIdempotencyKey()),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['owner-transactions'] }),
  });
  const errs = fieldErrors(save.error);
  return (
    <>
      <PageHeader title="Owner funding and withdrawals" subtitle="Money the owner puts in or takes out. It changes the company account and owner equity, never sales income." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Transactions" className="lg:col-span-2">
          {list.isLoading ? (
            <Spinner />
          ) : (
            <Table head={['No.', 'Date', 'Type', 'Description', 'Method', 'Amount', 'Status', '']} empty={list.data?.items.length ? undefined : 'No owner transactions yet.'}>
              {list.data?.items.map((o) => (
                <tr key={o.id}>
                  <td className="px-2 py-2">{o.number}</td>
                  <td className="px-2 py-2">{o.date}</td>
                  <td className="px-2 py-2">{o.kind === 'deposit' ? 'Owner funding' : 'Withdrawal'}</td>
                  <td className="px-2 py-2">{o.description}</td>
                  <td className="px-2 py-2">{METHOD_LABELS[o.method]}</td>
                  <td className="px-2 py-2">{o.kind === 'withdrawal' ? '−' : '+'}{formatPKR(o.amount)}</td>
                  <td className="px-2 py-2"><Badge tone={o.status === 'posted' ? 'green' : 'red'}>{o.status}</Badge></td>
                  <td className="px-2 py-2">
                    {can('entry.reverse') && o.status === 'posted' && (
                      <button type="button" className="text-xs text-red-700 hover:underline" onClick={() => reverse.mutate(o.id)}>Reverse</button>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        {can('account.manage') && (
          <Card title="Record">
            <form
              className="space-y-3"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                save.mutate();
              }}
            >
              <Field label="Type">
                <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'deposit' | 'withdrawal' })}>
                  <option value="deposit">Owner funding (money in)</option>
                  <option value="withdrawal">Owner withdrawal (money out)</option>
                </Select>
              </Field>
              <Field label="Amount (PKR)" error={errs.amount}><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required /></Field>
              <Field label="Date" error={errs.date}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></Field>
              <Field label="Payment method"><MethodSelect value={f.method} onChange={(m) => setF({ ...f, method: m })} /></Field>
              <Field label="Reference"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
              <Field label="Description"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
              {save.error && <Alert>{errorMessage(save.error)}</Alert>}
              <Button type="submit" disabled={save.isPending}>Save</Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
