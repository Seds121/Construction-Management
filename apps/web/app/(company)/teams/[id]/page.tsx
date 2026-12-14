'use client';
import type { Unit } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Details, LinkButton, qtyText, unitLabel, UnitSelect } from '@/components/ops/common';
import { STATUS_TONE } from '@/components/sales/lines';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Spinner, Stat, Table } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function TeamPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const qc = useQueryClient();
  const team = useQuery({ queryKey: ['team', id], queryFn: () => api.teams.get(id) });
  const ledger = useQuery({ queryKey: ['team-ledger', id], queryFn: () => api.teams.ledger(id), enabled: can('party.read_balance') });
  const assignments = useQuery({ queryKey: ['assignments', id], queryFn: () => api.teams.assignments({ teamId: id, status: 'all' }) });
  const projects = useQuery({ queryKey: ['projects', 'options'], queryFn: () => api.projects.options({}), enabled: can('team.manage') });
  const [a, setA] = useState({ projectId: '', unit: 'tonne' as Unit, rate: '', estimatedQty: '', scope: '' });
  const assign = useMutation({
    mutationFn: () =>
      api.teams.assign({ teamId: id, projectId: a.projectId, categoryId: team.data?.category?.id ?? null, unit: a.unit, rate: a.unit === 'fixed' ? null : a.rate, estimatedQty: a.estimatedQty || null, scope: a.scope || null }),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['assignments', id] }), setA({ ...a, projectId: '', rate: '', estimatedQty: '', scope: '' })),
  });
  const close = useMutation({ mutationFn: (aid: string) => api.teams.updateAssignment(aid, { status: 'closed' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['assignments', id] }) });
  const errs = fieldErrors(assign.error);
  if (team.isLoading) return <Spinner />;
  if (!team.data) return <Alert>{errorMessage(team.error)}</Alert>;
  const t = team.data;
  const l = ledger.data;
  return (
    <>
      <PageHeader
        title={t.name}
        subtitle={`${t.code}${t.category ? ` · ${t.category.name}` : ''}`}
        actions={
          can('team_payment.create') && (
            <div className="flex gap-2">
              <LinkButton href={`/work/new?teamId=${t.id}`} secondary>Record work</LinkButton>
              <LinkButton href={`/team-payments/new?teamId=${t.id}`}>Pay team</LinkButton>
            </div>
          )
        }
      />
      {l && (
        <div className="mb-6 grid gap-3 sm:grid-cols-4">
          <Stat label="Work value" value={formatPKR(l.total.workValue)} />
          <Stat label="Paid" value={formatPKR(l.total.paid)} />
          <Stat label="Advance held" value={formatPKR(l.total.advance)} />
          <Stat label="Balance owed" value={formatPKR(l.total.balance)} tone={Number(l.total.balance) > 0 ? 'red' : undefined} />
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Team profile">
          <Details rows={[['Leader', t.leader ?? '—'], ['Phone', t.phone ?? '—'], ['Address', t.address ?? '—'], ['Bank details', t.bankDetails ?? '—'], ['Status', t.status]]} />
        </Card>
        {l && (
          <Card title="By project" className="lg:col-span-2">
            <Table head={['Project', 'Work value', 'Paid', 'Balance']} empty={l.projects.length ? undefined : 'No work or payments yet.'}>
              {l.projects.map((p) => (
                <tr key={p.project.id}>
                  <td className="px-2 py-2"><Link className="text-brand-700 hover:underline" href={`/projects/${p.project.id}`}>{p.project.name}</Link></td>
                  <td className="px-2 py-2">{formatPKR(p.workValue)}</td>
                  <td className="px-2 py-2">{formatPKR(p.paid)}</td>
                  <td className="px-2 py-2 font-medium">{formatPKR(p.balance)}</td>
                </tr>
              ))}
              {l.projects.length > 1 && (
                <tr className="font-semibold">
                  <td className="px-2 py-2">Total</td>
                  <td className="px-2 py-2">{formatPKR(l.total.workValue)}</td>
                  <td className="px-2 py-2">{formatPKR(l.total.paid)}</td>
                  <td className="px-2 py-2">{formatPKR(l.total.balance)}</td>
                </tr>
              )}
            </Table>
          </Card>
        )}
      </div>
      <Card title="Jobs (project assignments)" className="mt-6">
        <Table head={['Project', 'Unit', 'Agreed rate', 'Estimated', 'Completed', 'Work value', 'Status', '']} empty={assignments.data?.length ? undefined : 'Not assigned to a project yet.'}>
          {assignments.data?.map((x) => (
            <tr key={x.id}>
              <td className="px-2 py-2">{x.project.name}</td>
              <td className="px-2 py-2">{unitLabel(x.unit)}</td>
              <td className="px-2 py-2">{x.rate ? formatPKR(x.rate) : 'Per job'}</td>
              <td className="px-2 py-2">{qtyText(x.estimatedQty)}</td>
              <td className="px-2 py-2">{x.unit === 'fixed' ? '' : qtyText(x.measuredQty)}</td>
              <td className="px-2 py-2">{formatPKR(x.workValue)}</td>
              <td className="px-2 py-2"><Badge tone={x.status === 'active' ? 'green' : 'slate'}>{x.status}</Badge></td>
              <td className="px-2 py-2 text-right">
                {x.status === 'active' && can('team_payment.create') && <Link className="text-sm text-brand-700 hover:underline" href={`/work/new?assignmentId=${x.id}`}>Record work</Link>}
                {x.status === 'active' && can('team.manage') && <button className="ml-3 text-sm text-slate-500 hover:underline" onClick={() => close.mutate(x.id)}>Close</button>}
              </td>
            </tr>
          ))}
        </Table>
        {can('team.manage') && t.status === 'active' && (
          <form
            className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-6"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              assign.mutate();
            }}
          >
            <div className="sm:col-span-2">
              <Field label="Assign to project" error={errs.projectId}>
                <Select value={a.projectId} onChange={(e) => setA({ ...a, projectId: e.target.value })} required>
                  <option value="">Choose…</option>
                  {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Unit"><UnitSelect value={a.unit} onChange={(u) => setA({ ...a, unit: u })} /></Field>
            <Field label="Agreed rate" error={errs.rate} hint={a.unit === 'fixed' ? 'Enter the value with the work' : undefined}>
              <Input inputMode="decimal" value={a.rate} onChange={(e) => setA({ ...a, rate: e.target.value })} disabled={a.unit === 'fixed'} required={a.unit !== 'fixed'} />
            </Field>
            <Field label="Estimated qty">
              <Input inputMode="decimal" value={a.estimatedQty} onChange={(e) => setA({ ...a, estimatedQty: e.target.value })} />
            </Field>
            <div className="flex items-end"><Button type="submit" disabled={assign.isPending}>Assign</Button></div>
            {assign.error && <div className="sm:col-span-6"><Alert>{errorMessage(assign.error)}</Alert></div>}
          </form>
        )}
      </Card>
      {l && (
        <Card title="Ledger" className="mt-6">
          <Table head={['Date', 'Reference', 'Project', 'Description', 'Work value', 'Paid', '']} empty={l.entries.length ? undefined : 'Nothing recorded yet.'}>
            {l.entries.map((e) => (
              <tr key={e.id} className={e.status === 'reversed' ? 'text-slate-400 line-through' : ''}>
                <td className="px-2 py-2">{e.date}</td>
                <td className="px-2 py-2">{e.kind === 'payment' ? <Link className="text-brand-700 hover:underline" href={`/team-payments/${e.id}`}>{e.reference}</Link> : e.reference}</td>
                <td className="px-2 py-2">{e.project.name}</td>
                <td className="px-2 py-2">{e.description}</td>
                <td className="px-2 py-2">{e.kind === 'work' ? formatPKR(e.workValue) : ''}</td>
                <td className="px-2 py-2">{e.kind === 'payment' ? formatPKR(e.paid) : ''}</td>
                <td className="px-2 py-2">{e.status === 'reversed' && <Badge tone={STATUS_TONE.reversed}>reversed</Badge>}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}
