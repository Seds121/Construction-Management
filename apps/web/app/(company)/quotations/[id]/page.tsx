'use client';
import { CONTRACT_TYPE_LABELS } from '@seds/contracts';
import { fillPlaceholders, formatPKR, rupeesInWords } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { STATUS_TONE } from '@/components/sales/lines';
import { QuotationForm } from '@/components/sales/quotation-form';
import { Alert, Badge, Button, Card, PageHeader, Spinner, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan, useMe } from '@/lib/session';

export default function QuotationPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const can = useCan();
  const me = useMe().data;
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const q = useQuery({ queryKey: ['quotation', id], queryFn: () => api.quotations.get(id) });
  const act = useMutation({
    mutationFn: (a: 'send' | 'accept' | 'decline' | 'revise') => api.quotations[a](id),
    onSuccess: (next) => {
      void qc.invalidateQueries({ queryKey: ['quotations'] });
      if (next.id !== id) router.push(`/quotations/${next.id}`);
      else qc.setQueryData(['quotation', id], next);
    },
  });
  if (q.isLoading) return <Spinner />;
  if (!q.data) return <Alert>{errorMessage(q.error)}</Alert>;
  const d = q.data;
  const isArea = d.contractType === 'without_material' || d.contractType === 'with_material';
  const fill = (text: string) => fillPlaceholders(text, { rate: d.rate, area: d.coveredArea, baseValue: d.baseValue, total: d.total, validUntil: d.validUntil, company: me?.company?.name, customer: d.customer.name, location: d.location });

  if (editing) {
    return (
      <>
        <PageHeader title={`Edit ${d.number}`} />
        <QuotationForm
          initial={d}
          onSaved={(next) => {
            qc.setQueryData(['quotation', id], next);
            setEditing(false);
          }}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={`${d.number}${d.version > 1 ? ` · revision ${d.version}` : ''}`}
        subtitle={`${d.customer.name} · ${d.location}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <a className="rounded-md border border-slate-300 bg-surface px-3.5 py-2 text-sm font-medium" href={api.url(api.quotations.documentPath(d.id))} target="_blank" rel="noreferrer">
              Quotation PDF
            </a>
            {d.status === 'draft' && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
            {(d.status === 'draft' || d.status === 'sent') && (
              <>
                {d.status === 'draft' && <Button onClick={() => act.mutate('send')}>Mark sent</Button>}
                <Button onClick={() => act.mutate('accept')}>Customer accepted</Button>
                <Button variant="secondary" onClick={() => act.mutate('decline')}>
                  Declined
                </Button>
              </>
            )}
            {d.status !== 'accepted' && d.status !== 'superseded' && (
              <Button variant="secondary" onClick={() => act.mutate('revise')}>
                Revise
              </Button>
            )}
            {d.status === 'accepted' && !d.projectId && can('project.create') && (
              <Link className="rounded-md bg-brand-600 px-3.5 py-2 text-sm font-medium text-white" href={`/projects/new?fromQuotationId=${d.id}`}>
                Create project
              </Link>
            )}
            {d.projectId && (
              <Link className="rounded-md bg-brand-600 px-3.5 py-2 text-sm font-medium text-white" href={`/projects/${d.projectId}`}>
                Open project
              </Link>
            )}
          </div>
        }
      />
      {act.error && <Alert>{errorMessage(act.error)}</Alert>}
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <Card title="Bill of quantities">
            <Table head={['Description of work', 'Unit', 'Calculation', 'PKR']}>
              {isArea &&
                d.floors.map((f, i) => (
                  <tr key={`f${i}`}>
                    <td className="px-2 py-2 font-medium">{f.description}</td>
                    <td className="px-2 py-2">SFT</td>
                    <td className="px-2 py-2">{`${Number(f.area).toLocaleString('en-PK')} sq. ft. x ${formatPKR(f.rate ?? d.rate!)}`}</td>
                    <td className="px-2 py-2">{formatPKR(f.amount)}</td>
                  </tr>
                ))}
              {(isArea || Number(d.baseValue) > 0) && !(isArea && d.floors.length) && (
                <tr>
                  <td className="px-2 py-2">
                    <div className="font-medium">{CONTRACT_TYPE_LABELS[d.contractType]} construction</div>
                    {d.baseDescription && <div className="mt-1 whitespace-pre-line text-xs text-slate-500">{fill(d.baseDescription)}</div>}
                  </td>
                  <td className="px-2 py-2">{isArea ? 'SFT' : 'Lump sum'}</td>
                  <td className="px-2 py-2">{isArea ? `${Number(d.coveredArea).toLocaleString('en-PK')} sq. ft. x ${formatPKR(d.rate!)}` : 'Fixed'}</td>
                  <td className="px-2 py-2">{formatPKR(d.baseValue)}</td>
                </tr>
              )}
              {d.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-2 py-2">
                    <div className="font-medium">{l.description}</div>
                    {l.details && <div className="mt-1 whitespace-pre-line text-xs text-slate-500">{fill(l.details)}</div>}
                  </td>
                  <td className="px-2 py-2">{l.unit ?? (l.calcType === 'fixed' ? 'Lump sum' : '')}</td>
                  <td className="px-2 py-2">{l.calcType === 'qty_rate' ? `${Number(l.qty)} x ${formatPKR(l.rate!)}` : 'Fixed'}</td>
                  <td className="px-2 py-2">{formatPKR(l.amount)}</td>
                </tr>
              ))}
              {d.discount !== '0.00' && (
                <tr>
                  <td className="px-2 py-2">Discount</td>
                  <td />
                  <td />
                  <td className="px-2 py-2">-{formatPKR(d.discount)}</td>
                </tr>
              )}
              <tr className="font-semibold">
                <td className="px-2 py-2">Total quotation</td>
                <td />
                <td />
                <td className="px-2 py-2">{formatPKR(d.total)}</td>
              </tr>
            </Table>
            <p className="mt-2 text-sm italic text-slate-600">{rupeesInWords(d.total)}</p>
          </Card>
          {d.paymentSchedule.length > 0 && (
            <Card title="Payment schedule">
              <Table head={['#', 'Milestone', '%', 'PKR', 'Days', 'Time line']}>
                {d.paymentSchedule.map((m, i) => {
                  const upto = d.paymentSchedule.slice(0, i + 1);
                  const elapsed = upto.every((x) => x.days !== null) ? upto.reduce((a, x) => a + (x.days ?? 0), 0) : null;
                  return (
                    <tr key={i}>
                      <td className="px-2 py-2">{i + 1}</td>
                      <td className="px-2 py-2">{m.milestone}</td>
                      <td className="px-2 py-2">{Number(m.percent)}%</td>
                      <td className="px-2 py-2">{formatPKR(m.amount)}</td>
                      <td className="px-2 py-2">{m.days ?? ''}</td>
                      <td className="px-2 py-2">{elapsed === null ? '' : elapsed === 0 ? 'To' : `To+${elapsed} days`}</td>
                    </tr>
                  );
                })}
              </Table>
            </Card>
          )}
          {(d.sections.length > 0 || d.terms) && (
            <Card title="Scope, terms and conditions">
              <div className="space-y-4">
                {(() => {
                  let n = 0;
                  return d.sections.map((s, i) => (
                    <div key={i} className={s.level === 2 ? 'ml-6' : ''}>
                      <h3 className="text-sm font-semibold text-slate-800">{s.level === 2 ? s.heading : `${++n}. ${s.heading}`}</h3>
                      <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{fill(s.body).replace(/^\s*\{\{\s*(value_table|payment_schedule|bank_details)\s*\}\}\s*$/gm, '[table in the PDF]')}</p>
                    </div>
                  ));
                })()}
                {d.terms && (
                  <div>
                    <h3 className="text-sm font-semibold text-slate-800">{d.sections.length ? 'Other terms' : 'Terms'}</h3>
                    <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{fill(d.terms)}</p>
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>
        <Card title="Status">
          <Badge tone={STATUS_TONE[d.status]}>{d.status}</Badge>
          {d.validUntil && <p className="mt-2 text-sm text-slate-600">Valid until {d.validUntil}</p>}
          <h3 className="mt-4 text-sm font-medium">Versions</h3>
          <ul className="mt-1 space-y-1 text-sm">
            {d.versions.map((v) => (
              <li key={v.id} className="flex justify-between">
                <Link className={v.id === d.id ? 'font-semibold' : 'text-brand-700 hover:underline'} href={`/quotations/${v.id}`}>
                  Version {v.version}
                </Link>
                <span>
                  {formatPKR(v.total)} · {v.status}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
