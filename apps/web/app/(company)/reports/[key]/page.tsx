'use client';
import { REPORT_LABELS, type Report, type ReportKey } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Alert, Card, Field, Input, PageHeader, Select, Spinner, Stat, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

const DATED: ReportKey[] = ['cash-ledger', 'income-expenditure', 'overheads'];

function cell(kind: string, v: string | null | undefined) {
  if (v === null || v === undefined || v === '') return '';
  if (kind === 'money') return formatPKR(v);
  if (kind === 'percent') return `${v}%`;
  return v;
}

function ReportView() {
  const { key } = useParams<{ key: ReportKey }>();
  const params = useSearchParams();
  const can = useCan();
  const [f, setF] = useState({
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    month: (params.get('month') ?? new Date().toISOString().slice(0, 7)).slice(0, 7),
    status: params.get('status') ?? '',
    projectId: params.get('projectId') ?? '',
  });
  const query = {
    from: DATED.includes(key) ? f.from || undefined : undefined,
    to: DATED.includes(key) ? f.to || undefined : undefined,
    month: key === 'salaries' ? `${f.month}-01` : undefined,
    status: key === 'project-costs' && !f.projectId ? f.status || undefined : undefined,
    projectId: key === 'project-costs' ? f.projectId || undefined : undefined,
  };
  const r = useQuery({ queryKey: ['report', key, query], queryFn: () => api.reports.get(key, query) });
  const projects = useQuery({ queryKey: ['projects', 'options'], queryFn: () => api.projects.options({}), enabled: key === 'project-costs' });
  const rep: Report | undefined = r.data;
  const exportLink = (format: 'pdf' | 'xlsx' | 'csv', label: string) => (
    <a key={format} className="rounded-md border border-slate-300 bg-surface px-3.5 py-2 text-sm font-medium hover:bg-slate-50" href={api.url(api.reports.exportPath(key, format, query))} target="_blank" rel="noreferrer">
      {label}
    </a>
  );
  return (
    <>
      <PageHeader
        title={rep?.title ?? REPORT_LABELS[key] ?? 'Report'}
        subtitle={rep?.subtitle}
        actions={can('report.export') && <div className="flex gap-2">{[exportLink('pdf', 'PDF'), exportLink('xlsx', 'Excel'), exportLink('csv', 'CSV')]}</div>}
      />
      {(DATED.includes(key) || key === 'salaries' || key === 'project-costs') && (
        <Card className="mb-6">
          <div className="grid gap-3 sm:grid-cols-4">
            {DATED.includes(key) && (
              <>
                <Field label="From"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
                <Field label="To"><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
              </>
            )}
            {key === 'salaries' && <Field label="Month"><Input type="month" value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} /></Field>}
            {key === 'project-costs' && (
              <>
                <Field label="Project">
                  <Select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}>
                    <option value="">All projects</option>
                    {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                  </Select>
                </Field>
                {!f.projectId && (
                  <Field label="Status">
                    <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                      <option value="">All</option>
                      <option value="active">Active</option>
                      <option value="on_hold">On hold</option>
                      <option value="completed">Completed</option>
                    </Select>
                  </Field>
                )}
              </>
            )}
          </div>
        </Card>
      )}
      {r.isLoading && <Spinner />}
      {r.error && <Alert>{errorMessage(r.error)}</Alert>}
      {rep && (
        <>
          {rep.summary.length > 0 && (
            <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
              {rep.summary.map((s) => <Stat key={s.label} label={s.label} value={cell(s.kind, s.value)} tone={s.value.startsWith('-') ? 'red' : undefined} />)}
            </div>
          )}
          <Card>
            <Table head={rep.columns.map((c) => <span key={c.key} className={c.kind === 'money' || c.kind === 'percent' ? 'block text-right' : undefined}>{c.label}</span>)} empty={rep.rows.length ? undefined : 'No records for this selection.'}>
              {rep.rows.map((row, i) => (
                <tr key={i}>
                  {rep.columns.map((c) => (
                    <td key={c.key} className={`px-2 py-2 ${c.kind === 'money' || c.kind === 'percent' ? 'text-right whitespace-nowrap' : ''}`}>{cell(c.kind, row[c.key])}</td>
                  ))}
                </tr>
              ))}
              {rep.totals && rep.rows.length > 0 && (
                <tr className="border-t-2 border-slate-300 font-semibold">
                  {rep.columns.map((c) => (
                    <td key={c.key} className={`px-2 py-2 ${c.kind === 'money' || c.kind === 'percent' ? 'text-right whitespace-nowrap' : ''}`}>{cell(c.kind, rep.totals![c.key])}</td>
                  ))}
                </tr>
              )}
            </Table>
            {rep.notes.map((n) => <p key={n} className="mt-3 text-xs text-slate-500">{n}</p>)}
          </Card>
        </>
      )}
    </>
  );
}

export default function ReportPage() {
  return (
    <Suspense>
      <ReportView />
    </Suspense>
  );
}
