'use client';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Details } from '@/components/ops/common';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Spinner, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

const nextMonth = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
};

export default function EmployeePage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const qc = useQueryClient();
  const r = useQuery({ queryKey: ['employee', id], queryFn: () => api.salaries.employee(id) });
  const payments = useQuery({ queryKey: ['salary-payments', id], queryFn: () => api.salaries.payments({ employeeId: id, limit: 50 }) });
  const [change, setChange] = useState({ effectiveMonth: nextMonth().slice(0, 7), amount: '' });
  const update = (next: Awaited<ReturnType<typeof api.salaries.employee>>) => qc.setQueryData(['employee', id], next);
  const salary = useMutation({ mutationFn: () => api.salaries.changeSalary(id, { effectiveMonth: `${change.effectiveMonth}-01`, amount: change.amount }), onSuccess: update });
  const status = useMutation({ mutationFn: (s: 'active' | 'inactive') => api.salaries.updateEmployee(id, { status: s }), onSuccess: update });
  if (r.isLoading) return <Spinner />;
  if (!r.data) return <Alert>{errorMessage(r.error)}</Alert>;
  const e = r.data;
  return (
    <>
      <PageHeader title={e.name} subtitle={`${e.code}${e.designation ? ` · ${e.designation}` : ''}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Profile">
          <Details
            rows={[
              ['Monthly salary', e.monthlySalary ? <strong key="s">{formatPKR(e.monthlySalary)}</strong> : '—'],
              ['Unpaid salary', formatPKR(e.due)],
              ['Phone', e.phone ?? '—'],
              ['Joining date', e.joiningDate ?? '—'],
              ['Status', <Badge key="st" tone={e.status === 'active' ? 'green' : 'slate'}>{e.status}</Badge>],
            ]}
          />
          {can('salary.manage') && (
            <Button variant="secondary" className="mt-4" disabled={status.isPending} onClick={() => status.mutate(e.status === 'active' ? 'inactive' : 'active')}>
              {e.status === 'active' ? 'Mark inactive' : 'Mark active'}
            </Button>
          )}
        </Card>
        <Card title="Salary history">
          <Table head={['From month', 'Monthly salary']}>
            {e.salaryHistory.map((h) => (
              <tr key={h.effectiveMonth}>
                <td className="px-2 py-2">{h.effectiveMonth.slice(0, 7)}</td>
                <td className="px-2 py-2">{formatPKR(h.amount)}</td>
              </tr>
            ))}
          </Table>
          {can('salary.manage') && (
            <form
              className="mt-4 grid gap-2 sm:grid-cols-3"
              onSubmit={(ev: FormEvent) => {
                ev.preventDefault();
                salary.mutate();
              }}
            >
              <Field label="From month"><Input type="month" value={change.effectiveMonth} onChange={(ev) => setChange({ ...change, effectiveMonth: ev.target.value })} required /></Field>
              <Field label="New salary"><Input inputMode="decimal" value={change.amount} onChange={(ev) => setChange({ ...change, amount: ev.target.value })} required /></Field>
              <div className="flex items-end"><Button type="submit" disabled={salary.isPending}>Change salary</Button></div>
              {salary.error && <div className="sm:col-span-3"><Alert>{errorMessage(salary.error)}</Alert></div>}
              <p className="text-xs text-slate-500 sm:col-span-3">Months already generated keep the salary they were recorded with.</p>
            </form>
          )}
        </Card>
        <Card title="Salary payments" className="lg:col-span-2">
          <Table head={['Voucher', 'Date', 'For month', 'Amount', 'Status']} empty={payments.data?.items.length ? undefined : 'No salary paid yet.'}>
            {payments.data?.items.map((p) => (
              <tr key={p.id}>
                <td className="px-2 py-2"><a className="text-brand-700 hover:underline" href={`/salary-payments/${p.id}`}>{p.number}</a></td>
                <td className="px-2 py-2">{p.date}</td>
                <td className="px-2 py-2">{p.month.slice(0, 7)}</td>
                <td className="px-2 py-2">{formatPKR(p.amount)}</td>
                <td className="px-2 py-2"><Badge tone={p.status === 'posted' ? 'green' : 'red'}>{p.status}</Badge></td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
