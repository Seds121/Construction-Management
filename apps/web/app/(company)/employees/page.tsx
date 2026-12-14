'use client';
import type { EmployeeInput } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { LinkButton } from '@/components/ops/common';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Spinner, Table } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useCan } from '@/lib/session';

const blank = { name: '', designation: '', phone: '', joiningDate: '', monthlySalary: '' };

export default function EmployeesPage() {
  const can = useCan();
  const qc = useQueryClient();
  const [status, setStatus] = useState('active');
  const [f, setF] = useState(blank);
  const list = useQuery({ queryKey: ['employees', status], queryFn: () => api.salaries.employees({ status }) });
  const save = useMutation({
    mutationFn: () => {
      const input: EmployeeInput = { name: f.name, designation: f.designation || null, phone: f.phone || null, joiningDate: f.joiningDate || null, monthlySalary: f.monthlySalary };
      return api.salaries.createEmployee(input);
    },
    onSuccess: () => {
      setF(blank);
      void qc.invalidateQueries({ queryKey: ['employees'] });
    },
  });
  const errs = fieldErrors(save.error);
  return (
    <>
      <PageHeader title="Employees" subtitle="Basic profiles with a fixed monthly salary. No attendance, leave or payroll." actions={<LinkButton href="/salaries" secondary>Monthly salaries</LinkButton>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card
          title="Staff"
          className="lg:col-span-2"
          actions={
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="max-w-40">
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="all">All</option>
            </Select>
          }
        >
          {list.isLoading ? (
            <Spinner />
          ) : (
            <Table head={['ID', 'Name', 'Designation', 'Phone', 'Monthly salary', 'Unpaid', 'Status']} empty={list.data?.length ? undefined : 'No employees yet.'}>
              {list.data?.map((e) => (
                <tr key={e.id}>
                  <td className="px-2 py-2">{e.code}</td>
                  <td className="px-2 py-2"><Link className="text-brand-700 hover:underline" href={`/employees/${e.id}`}>{e.name}</Link></td>
                  <td className="px-2 py-2">{e.designation}</td>
                  <td className="px-2 py-2">{e.phone}</td>
                  <td className="px-2 py-2">{e.monthlySalary ? formatPKR(e.monthlySalary) : '—'}</td>
                  <td className="px-2 py-2">{e.due !== '0.00' ? <span className="text-red-700">{formatPKR(e.due)}</span> : '—'}</td>
                  <td className="px-2 py-2"><Badge tone={e.status === 'active' ? 'green' : 'slate'}>{e.status}</Badge></td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        {can('salary.manage') && (
          <Card title="Add employee">
            <form
              className="space-y-3"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                save.mutate();
              }}
            >
              <Field label="Name" error={errs.name}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
              <Field label="Designation" error={errs.designation}><Input value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} placeholder="e.g. Site supervisor" /></Field>
              <Field label="Phone" error={errs.phone}><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
              <Field label="Joining date" error={errs.joiningDate}><Input type="date" value={f.joiningDate} onChange={(e) => setF({ ...f, joiningDate: e.target.value })} /></Field>
              <Field label="Fixed monthly salary (PKR)" error={errs.monthlySalary}><Input inputMode="decimal" value={f.monthlySalary} onChange={(e) => setF({ ...f, monthlySalary: e.target.value })} required /></Field>
              {save.error && <Alert>{errorMessage(save.error)}</Alert>}
              <Button type="submit" disabled={save.isPending}>Add employee</Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
