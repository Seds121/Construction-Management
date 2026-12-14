'use client';
import { CONTRACT_TYPE_LABELS } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { STATUS_TONE } from '@/components/sales/lines';
import { QuotationForm } from '@/components/sales/quotation-form';
import { Alert, Badge, Button, Card, PageHeader, Spinner, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function QuotationPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const can = useCan();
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
        <Card title="Quotation">
          <Table head={['Description', 'Calculation', 'PKR']}>
            <tr>
              <td className="px-2 py-2">{CONTRACT_TYPE_LABELS[d.contractType]} construction</td>
              <td className="px-2 py-2">{isArea ? `${Number(d.coveredArea).toLocaleString('en-PK')} sq. ft. x ${formatPKR(d.rate!)}` : 'Fixed'}</td>
              <td className="px-2 py-2">{formatPKR(d.baseValue)}</td>
            </tr>
            {d.lines.map((l) => (
              <tr key={l.id}>
                <td className="px-2 py-2">{l.description}</td>
                <td className="px-2 py-2">{l.calcType === 'qty_rate' ? `${l.qty} x ${formatPKR(l.rate!)}` : 'Fixed'}</td>
                <td className="px-2 py-2">{formatPKR(l.amount)}</td>
              </tr>
            ))}
            {d.discount !== '0.00' && (
              <tr>
                <td className="px-2 py-2">Discount</td>
                <td />
                <td className="px-2 py-2">-{formatPKR(d.discount)}</td>
              </tr>
            )}
            <tr className="font-semibold">
              <td className="px-2 py-2">Total quotation</td>
              <td />
              <td className="px-2 py-2">{formatPKR(d.total)}</td>
            </tr>
          </Table>
          {d.terms && <p className="mt-4 whitespace-pre-line text-sm text-slate-600">{d.terms}</p>}
        </Card>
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
