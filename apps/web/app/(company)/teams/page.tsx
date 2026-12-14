'use client';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { LinkButton } from '@/components/ops/common';
import { Alert, Button, Card, Field, Input, PageHeader, Select, Spinner, Table } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function TeamsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['teams', q], queryFn: () => api.teams.list({ q, limit: 100 }) });
  const trades = useQuery({ queryKey: ['trades'], queryFn: api.teams.trades });
  const empty = { name: '', categoryId: '', leader: '', phone: '', address: '', bankDetails: '' };
  const [f, setF] = useState(empty);
  const [open, setOpen] = useState(false);
  const create = useMutation({
    mutationFn: () => api.teams.create({ name: f.name, categoryId: f.categoryId || null, leader: f.leader || null, phone: f.phone || null, address: f.address || null, bankDetails: f.bankDetails || null }),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['teams'] }), setF(empty), setOpen(false)),
  });
  const errs = fieldErrors(create.error);
  const showBalance = list.data?.items.some((t) => t.balance);
  return (
    <>
      <PageHeader
        title="Teams"
        subtitle="Subcontractors and work teams. Each project assignment keeps its own agreed rate."
        actions={
          <div className="flex gap-2">
            {can('team_payment.create') && <LinkButton href="/work/new" secondary>Record work</LinkButton>}
            {can('team_payment.create') && <LinkButton href="/team-payments/new">Pay a team</LinkButton>}
            {can('team.manage') && <Button onClick={() => setOpen(!open)} variant="secondary">New team</Button>}
          </div>
        }
      />
      {open && (
        <Card title="New team" className="mb-6">
          <form
            className="grid gap-4 sm:grid-cols-3"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <Field label="Team name" error={errs.name}>
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
            </Field>
            <Field label="Trade">
              <Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
                <option value="">Choose…</option>
                {trades.data?.filter((t) => t.status === 'active').map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </Field>
            <Field label="Team leader">
              <Input value={f.leader} onChange={(e) => setF({ ...f, leader: e.target.value })} />
            </Field>
            <Field label="Phone" error={errs.phone}>
              <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
            </Field>
            <Field label="Address (optional)">
              <Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
            </Field>
            <Field label="Bank details (optional)">
              <Input value={f.bankDetails} onChange={(e) => setF({ ...f, bankDetails: e.target.value })} />
            </Field>
            <div className="sm:col-span-3">
              {create.error && <Alert>{errorMessage(create.error)}</Alert>}
              <Button type="submit" className="mt-2" disabled={create.isPending}>Save team</Button>
            </div>
          </form>
        </Card>
      )}
      <Card actions={<Input placeholder="Name, ID, leader or phone" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />}>
        {list.isLoading ? (
          <Spinner />
        ) : (
          <Table head={['ID', 'Team', 'Trade', 'Leader', 'Phone', ...(showBalance ? ['Work value', 'Paid', 'Balance'] : [])]} empty={list.data?.items.length ? undefined : 'No teams yet.'}>
            {list.data?.items.map((t) => (
              <tr key={t.id}>
                <td className="px-2 py-2 text-slate-500">{t.code}</td>
                <td className="px-2 py-2">
                  <Link className="text-brand-700 hover:underline" href={`/teams/${t.id}`}>{t.name}</Link>
                </td>
                <td className="px-2 py-2">{t.category?.name}</td>
                <td className="px-2 py-2">{t.leader}</td>
                <td className="px-2 py-2">{t.phone}</td>
                {showBalance && t.balance && (
                  <>
                    <td className="px-2 py-2">{formatPKR(t.balance.workValue)}</td>
                    <td className="px-2 py-2">{formatPKR(t.balance.paid)}</td>
                    <td className={`px-2 py-2 font-medium ${Number(t.balance.balance) > 0 ? 'text-red-700' : ''}`}>{formatPKR(t.balance.balance)}</td>
                  </>
                )}
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
