'use client';
import { CONTRACT_TYPE_LABELS, type ProjectDetail } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { METHOD_LABELS, STATUS_TONE } from '@/components/sales/lines';
import { StageEditor, type StageRow, stagePayload } from '@/components/sales/stage-editor';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Spinner, Stat, Table } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useCan } from '@/lib/session';

/** "2000.00" -> "2,000 sq. ft." */
const sqft = (v: string | null) => `${Number(v ?? 0).toLocaleString('en-PK', { maximumFractionDigits: 2 })} sq. ft.`;

const today = () => new Date().toISOString().slice(0, 10);

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const qc = useQueryClient();
  const project = useQuery({ queryKey: ['project', id], queryFn: () => api.projects.get(id) });
  const stages = useQuery({ queryKey: ['stages'], queryFn: api.projects.stages });
  const receipts = useQuery({
    queryKey: ['receipts', { projectId: id }],
    queryFn: () => api.receipts.list({ projectId: id, limit: 100 }),
    enabled: can('receipt.create') || can('party.read_balance') || can('ledger.read'),
  });
  const set = (p: ProjectDetail) => {
    qc.setQueryData(['project', id], p);
    void qc.invalidateQueries({ queryKey: ['projects'] });
  };

  const [stage, setStage] = useState({ stageId: '', date: today(), note: '' });
  const stageMut = useMutation({ mutationFn: () => api.projects.setStage(id, { ...stage, note: stage.note || null }), onSuccess: (p) => (set(p), setStage({ stageId: '', date: today(), note: '' })) });
  const [variation, setVariation] = useState({ date: today(), description: '', kind: 'addition' as 'addition' | 'reduction', amount: '' });
  const varMut = useMutation({ mutationFn: () => api.contracts.addVariation(project.data!.contract!.id, variation), onSuccess: (p) => (set(p), setVariation({ ...variation, description: '', amount: '' })) });
  const [schedule, setSchedule] = useState<StageRow[] | null>(null);
  const schedMut = useMutation({ mutationFn: () => api.contracts.setPaymentStages(project.data!.contract!.id, { stages: stagePayload(schedule!) }), onSuccess: (p) => (set(p), setSchedule(null)) });
  const dueMut = useMutation({ mutationFn: ({ stageId, due }: { stageId: string; due: boolean }) => api.contracts.markDue(stageId, due), onSuccess: set });
  const statusMut = useMutation({ mutationFn: (status: ProjectDetail['status']) => api.projects.update(id, { status }), onSuccess: set });
  const [budget, setBudget] = useState<Record<string, string> | null>(null);
  const budgetMut = useMutation({
    mutationFn: () => api.projects.setBudget(id, { lines: Object.entries(budget!).filter(([, v]) => v).map(([category, amount]) => ({ category: category as 'material', amount })) }),
    onSuccess: (p) => (set(p), setBudget(null)),
  });

  if (project.isLoading) return <Spinner />;
  if (!project.data) return <Alert>{errorMessage(project.error)}</Alert>;
  const p = project.data;
  const c = p.contract;
  const fin = p.financials;
  // Labour-only projects hide material cards unless material was actually recorded.
  const showMaterial = !!fin && (p.contract?.contractType !== 'without_material' || fin.materialCost !== '0.00' || fin.materialPaid !== '0.00');

  return (
    <>
      <PageHeader
        title={p.name}
        subtitle={`${p.code} · ${p.customer.name} · ${p.siteAddress ?? ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[p.status]}>{p.status.replace('_', ' ')}</Badge>
            {can('project.create') && (
              <div className="w-36">
                <Select value={p.status} onChange={(e) => statusMut.mutate(e.target.value as ProjectDetail['status'])} aria-label="Project status">
                  <option value="active">Active</option>
                  <option value="on_hold">On hold</option>
                  <option value="completed">Completed</option>
                </Select>
              </div>
            )}
            {can('receipt.create') && (
              <Link className="rounded-md bg-brand-600 px-3.5 py-2 text-sm font-medium text-white" href={`/receipts/new?projectId=${p.id}`}>
                Record client payment
              </Link>
            )}
            {fin && can('report.export') && (
              <a className="rounded-md border border-slate-300 bg-surface px-3.5 py-2 text-sm font-medium" href={api.url(api.reports.exportPath('project-costs', 'pdf', { projectId: p.id }))} target="_blank" rel="noreferrer">
                Project cost report
              </a>
            )}
            {can('party.read_balance') && c && (
              <a className="rounded-md border border-slate-300 bg-surface px-3.5 py-2 text-sm font-medium" href={api.url(api.customers.statementPath(p.customer.id, p.id))} target="_blank" rel="noreferrer">
                Client statement PDF
              </a>
            )}
          </div>
        }
      />
      {fin && (
        <div className="mb-6 space-y-3">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Contract value" value={formatPKR(fin.contractValue)} />
            <Stat label="Received" value={formatPKR(fin.clientReceipts)} tone="green" />
            <Stat label="Remaining" value={formatPKR(fin.remainingBalance)} />
            <Stat label="Amount currently due" value={formatPKR(fin.amountDue)} tone={fin.amountDue !== '0.00' ? 'amber' : undefined} />
          </div>
          <p className="text-xs uppercase tracking-wide text-slate-500">Payments made (money paid out, not total cost)</p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {showMaterial && <Stat label="Material payments" value={formatPKR(fin.materialPaid)} />}
            <Stat label="Team payments" value={formatPKR(fin.teamPaid)} />
            <Stat label="Other project payments" value={formatPKR(fin.otherPaid)} />
            <Stat label="Total paid out" value={formatPKR(fin.totalPaidOut)} />
            <Stat label="Net project cash flow" value={formatPKR(fin.netCashFlow)} tone={fin.netCashFlow.startsWith('-') ? 'red' : 'green'} />
          </div>
          <p className="text-xs uppercase tracking-wide text-slate-500">Costs incurred and unpaid liabilities</p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {showMaterial && <Stat label="Material allocated" value={formatPKR(fin.materialCost)} />}
            <Stat label="Team work" value={formatPKR(fin.teamCost)} />
            <Stat label="Other costs" value={formatPKR(fin.otherCost)} />
            {showMaterial && <Stat label="Unpaid suppliers" value={formatPKR(fin.supplierPayable)} tone={fin.supplierPayable === '0.00' ? undefined : 'red'} />}
            <Stat label="Unpaid teams" value={formatPKR(fin.teamPayable)} tone={fin.teamPayable === '0.00' ? undefined : 'red'} />
          </div>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Construction stage">
          <p className="text-sm">
            Current stage: <strong>{p.currentStage ?? 'not set'}</strong>
          </p>
          <p className="mt-1 text-xs text-slate-500">Changing the stage has no financial effect and does not make a payment due.</p>
          {can('project.update_stage') && (
            <form
              className="mt-3 grid gap-2 sm:grid-cols-[2fr_1fr]"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                stageMut.mutate();
              }}
            >
              <Select value={stage.stageId} onChange={(e) => setStage({ ...stage, stageId: e.target.value })} required>
                <option value="">Choose stage…</option>
                {stages.data?.filter((s) => s.status === 'active').map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <Input type="date" value={stage.date} onChange={(e) => setStage({ ...stage, date: e.target.value })} />
              <Input className="sm:col-span-2" placeholder="Note (optional)" value={stage.note} onChange={(e) => setStage({ ...stage, note: e.target.value })} />
              <Button type="submit" disabled={stageMut.isPending}>
                Update stage
              </Button>
              {stageMut.error && <Alert>{errorMessage(stageMut.error)}</Alert>}
            </form>
          )}
          <ul className="mt-4 space-y-1 text-sm text-slate-600">
            {p.stageLog.map((l) => (
              <li key={l.id}>
                {l.date} · {l.stage}
                {l.note ? ` · ${l.note}` : ''}
              </li>
            ))}
          </ul>
        </Card>

        {c && (
          <Card title="Contract">
            <Table head={['Item', 'PKR']}>
              <tr>
                <td className="px-2 py-2">
                  {CONTRACT_TYPE_LABELS[c.contractType]}
                  {c.coveredArea && c.rate ? ` · ${sqft(c.coveredArea)} x ${formatPKR(c.rate)}` : ''}
                </td>
                <td className="px-2 py-2">{formatPKR(c.baseValue)}</td>
              </tr>
              {c.floors.map((f) => (
                <tr key={f.id} className="text-slate-500">
                  <td className="px-2 py-1 pl-6">
                    {f.description}: {sqft(f.area)}
                  </td>
                  <td className="px-2 py-1">{formatPKR(f.amount)}</td>
                </tr>
              ))}
              {c.services.map((s) => (
                <tr key={s.id}>
                  <td className="px-2 py-2">{s.description}</td>
                  <td className="px-2 py-2">{formatPKR(s.amount)}</td>
                </tr>
              ))}
              {c.discount !== '0.00' && (
                <tr>
                  <td className="px-2 py-2">Discount</td>
                  <td className="px-2 py-2">-{formatPKR(c.discount)}</td>
                </tr>
              )}
              <tr className="font-semibold">
                <td className="px-2 py-2">Original contract value</td>
                <td className="px-2 py-2">{formatPKR(c.originalValue)}</td>
              </tr>
              {c.variations.map((v) => (
                <tr key={v.id}>
                  <td className="px-2 py-2">
                    {v.date} · {v.description}
                  </td>
                  <td className="px-2 py-2">
                    {v.kind === 'reduction' ? '-' : '+'}
                    {formatPKR(v.amount)}
                  </td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="px-2 py-2">Revised contract value</td>
                <td className="px-2 py-2">{formatPKR(c.revisedValue)}</td>
              </tr>
            </Table>
            {c.signedRef && <p className="mt-2 text-sm">Signed contract: {c.signedRef}</p>}
            {c.attachment && (
              <a className="text-sm text-brand-700 hover:underline" href={c.attachment.url} target="_blank" rel="noreferrer">
                {c.attachment.filename}
              </a>
            )}
            {can('contract.create') && (
              <form
                className="mt-4 grid gap-2 sm:grid-cols-4"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  varMut.mutate();
                }}
              >
                <Input type="date" value={variation.date} onChange={(e) => setVariation({ ...variation, date: e.target.value })} />
                <Select value={variation.kind} onChange={(e) => setVariation({ ...variation, kind: e.target.value as 'addition' })}>
                  <option value="addition">Addition</option>
                  <option value="reduction">Reduction</option>
                </Select>
                <Input inputMode="decimal" placeholder="Amount" value={variation.amount} onChange={(e) => setVariation({ ...variation, amount: e.target.value })} required />
                <Input className="sm:col-span-3" placeholder="Agreed change" value={variation.description} onChange={(e) => setVariation({ ...variation, description: e.target.value })} required />
                <Button type="submit" disabled={varMut.isPending}>
                  Add variation
                </Button>
                {varMut.error && <div className="sm:col-span-4"><Alert>{errorMessage(varMut.error)}</Alert></div>}
              </form>
            )}
          </Card>
        )}

        {c && (
          <Card
            title="Payment schedule"
            className="lg:col-span-2"
            actions={
              can('contract.create') &&
              !schedule && (
                <Button
                  variant="secondary"
                  onClick={() => setSchedule(c.stages.map((s) => ({ id: s.id, name: s.name, percent: s.percent ?? '', amount: s.percent ? '' : s.amount, dueDate: s.dueDate ?? '' })))}
                >
                  Edit schedule
                </Button>
              )
            }
          >
            {schedule ? (
              <form
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  schedMut.mutate();
                }}
              >
                <StageEditor rows={schedule} onChange={setSchedule} />
                <p className="mt-2 text-xs text-slate-500">Percentages apply to the revised contract value {formatPKR(c.revisedValue)}. Past payments are never rewritten.</p>
                <div className="mt-3 flex gap-2">
                  <Button type="submit" disabled={schedMut.isPending}>
                    Save schedule
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setSchedule(null)}>
                    Cancel
                  </Button>
                </div>
                {schedMut.error && <Alert>{errorMessage(schedMut.error)}</Alert>}
              </form>
            ) : (
              <>
                <Table head={['Stage', 'Share', 'Scheduled', 'Received', 'Outstanding', 'Due']} empty={c.stages.length ? undefined : 'No payment stages yet.'}>
                  {c.stages.map((s) => (
                    <tr key={s.id}>
                      <td className="px-2 py-2">{s.name}</td>
                      <td className="px-2 py-2">{s.percent ? `${Number(s.percent)}%` : ''}</td>
                      <td className="px-2 py-2">{formatPKR(s.amount)}</td>
                      <td className="px-2 py-2">{formatPKR(s.received)}</td>
                      <td className="px-2 py-2">{formatPKR(s.outstanding)}</td>
                      <td className="px-2 py-2">
                        {s.becameDueAt ? <Badge tone={s.outstanding === '0.00' ? 'green' : 'amber'}>Due</Badge> : <span className="text-xs text-slate-500">Not yet due</span>}
                        {can('contract.create') && s.outstanding !== '0.00' && (
                          <button className="ml-2 text-xs text-brand-700 hover:underline" onClick={() => dueMut.mutate({ stageId: s.id, due: !s.becameDueAt })}>
                            {s.becameDueAt ? 'Undo' : 'Mark due'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
                <div className="mt-3 flex flex-wrap gap-4 text-sm text-slate-600">
                  <span>Received {formatPKR(c.summary.received)}</span>
                  <span>Advance not yet applied {formatPKR(c.summary.unallocated)}</span>
                  {c.summary.unscheduled !== '0.00' && <span className="text-amber-700">Not in the schedule {formatPKR(c.summary.unscheduled)}</span>}
                </div>
              </>
            )}
          </Card>
        )}

        {receipts.data && (
          <Card title="Client payments" className="lg:col-span-2">
            <Table head={['Receipt', 'Date', 'Method', 'Amount', 'Status']} empty={receipts.data.items.length ? undefined : 'No payments yet.'}>
              {receipts.data.items.map((r) => (
                <tr key={r.id}>
                  <td className="px-2 py-2">
                    <Link className="text-brand-700 hover:underline" href={`/receipts/${r.id}`}>
                      {r.number}
                    </Link>
                  </td>
                  <td className="px-2 py-2">{r.date}</td>
                  <td className="px-2 py-2">{METHOD_LABELS[r.method]}</td>
                  <td className="px-2 py-2">{formatPKR(r.amount)}</td>
                  <td className="px-2 py-2">
                    <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>
                  </td>
                </tr>
              ))}
            </Table>
          </Card>
        )}

        {fin && can('project.create') && (
          <Card title="Estimated budget (optional)" actions={!budget && <Button variant="secondary" onClick={() => setBudget(Object.fromEntries(fin.budget.map((b) => [b.category, b.amount])))}>Edit budget</Button>}>
            {budget ? (
              <form
                className="space-y-2"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  budgetMut.mutate();
                }}
              >
                {(['material', 'team', 'other'] as const).map((k) => (
                  <Field key={k} label={`${k[0]!.toUpperCase()}${k.slice(1)} costs (PKR)`} error={fieldErrors(budgetMut.error)[k]}>
                    <Input inputMode="decimal" value={budget[k] ?? ''} onChange={(e) => setBudget({ ...budget, [k]: e.target.value })} />
                  </Field>
                ))}
                <Button type="submit" disabled={budgetMut.isPending}>
                  Save budget
                </Button>
              </form>
            ) : fin.budget.length ? (
              <Table head={['Category', 'Budget', 'Actual']}>
                {fin.budget.map((b) => (
                  <tr key={b.category}>
                    <td className="px-2 py-2 capitalize">{b.category}</td>
                    <td className="px-2 py-2">{formatPKR(b.amount)}</td>
                    <td className="px-2 py-2">{formatPKR(b.actual)}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p className="text-sm text-slate-500">No budget set.</p>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
