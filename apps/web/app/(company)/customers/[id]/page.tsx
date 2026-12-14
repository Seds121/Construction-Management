'use client';
import { formatPKR } from '@seds/domain';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { STATUS_TONE } from '@/components/sales/lines';
import { Alert, Badge, Card, PageHeader, Select, Spinner, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function CustomerPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const c = useQuery({ queryKey: ['customer', id], queryFn: () => api.customers.get(id) });
  const [projectId, setProjectId] = useState<string>('');
  const pid = projectId || c.data?.projects[0]?.id;
  const statement = useQuery({
    queryKey: ['statement', id, pid],
    queryFn: () => api.customers.statement(id, pid),
    enabled: !!pid && can('party.read_balance'),
  });
  if (c.isLoading) return <Spinner />;
  if (c.error || !c.data) return <Alert>{errorMessage(c.error)}</Alert>;
  const cu = c.data;
  return (
    <>
      <PageHeader title={cu.name} subtitle={`${cu.code} · ${cu.phone ?? 'no phone'} · ${cu.address ?? ''}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Projects">
          <Table head={['ID', 'Project', 'Status']} empty={cu.projects.length ? undefined : 'No projects yet.'}>
            {cu.projects.map((p) => (
              <tr key={p.id}>
                <td className="px-2 py-2 font-mono text-xs">{p.code}</td>
                <td className="px-2 py-2">
                  <Link className="text-brand-700 hover:underline" href={`/projects/${p.id}`}>
                    {p.name}
                  </Link>
                </td>
                <td className="px-2 py-2">
                  <Badge tone={STATUS_TONE[p.status]}>{p.status.replace('_', ' ')}</Badge>
                </td>
              </tr>
            ))}
          </Table>
        </Card>
        {can('quotation.create') && (
          <Card title="Quotation history" actions={<Link className="text-sm text-brand-700 hover:underline" href={`/quotations/new?customerId=${cu.id}`}>New quotation</Link>}>
            <Table head={['No.', 'Status', 'Total']} empty={cu.quotations.length ? undefined : 'No quotations yet.'}>
              {cu.quotations.map((q) => (
                <tr key={q.id}>
                  <td className="px-2 py-2">
                    <Link className="text-brand-700 hover:underline" href={`/quotations/${q.id}`}>
                      {q.number}
                      {q.version > 1 ? ` rev ${q.version}` : ''}
                    </Link>
                  </td>
                  <td className="px-2 py-2">
                    <Badge tone={STATUS_TONE[q.status]}>{q.status}</Badge>
                  </td>
                  <td className="px-2 py-2">{formatPKR(q.total)}</td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
        {can('party.read_balance') && pid && (
          <Card
            title="Payment statement"
            className="lg:col-span-2"
            actions={
              <div className="flex items-center gap-3">
                {cu.projects.length > 1 && (
                  <Select value={pid} onChange={(e) => setProjectId(e.target.value)}>
                    {cu.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                )}
                <a className="text-sm text-brand-700 hover:underline" href={api.url(api.customers.statementPath(cu.id, pid))} target="_blank" rel="noreferrer">
                  PDF for WhatsApp
                </a>
              </div>
            }
          >
            {statement.error && <Alert>{errorMessage(statement.error)}</Alert>}
            {statement.data && (
              <>
                <p className="mb-3 text-sm text-slate-600">Contract value {formatPKR(statement.data.contract.contractValue)}</p>
                <Table head={['Date', 'Payment', 'Receipt', 'Amount']}>
                  {statement.data.payments.map((p) => (
                    <tr key={p.receiptNumber}>
                      <td className="px-2 py-2">{p.date}</td>
                      <td className="px-2 py-2">{p.description}</td>
                      <td className="px-2 py-2 font-mono text-xs">{p.receiptNumber}</td>
                      <td className="px-2 py-2">{formatPKR(p.amount)}</td>
                    </tr>
                  ))}
                  <tr className="font-semibold">
                    <td className="px-2 py-2" colSpan={3}>
                      Total received
                    </td>
                    <td className="px-2 py-2">{formatPKR(statement.data.totalReceived)}</td>
                  </tr>
                  <tr className="font-semibold">
                    <td className="px-2 py-2" colSpan={3}>
                      Remaining balance
                    </td>
                    <td className="px-2 py-2">{formatPKR(statement.data.remainingBalance)}</td>
                  </tr>
                </Table>
              </>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
