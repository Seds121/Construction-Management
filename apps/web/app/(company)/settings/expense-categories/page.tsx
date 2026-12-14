'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Alert, Badge, Button, Card, Input, PageHeader, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export default function ExpenseCategoriesPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const list = useQuery({ queryKey: ['expense-categories'], queryFn: () => api.expenses.categories() });
  const done = () => void qc.invalidateQueries({ queryKey: ['expense-categories'] });
  const add = useMutation({ mutationFn: () => api.expenses.createCategory({ name }), onSuccess: () => { setName(''); done(); } });
  const toggle = useMutation({ mutationFn: (c: { id: string; status: string }) => api.expenses.updateCategory(c.id, { status: c.status === 'active' ? 'archived' : 'active' }), onSuccess: done });
  return (
    <>
      <PageHeader title="Expense categories" subtitle="Rename, archive or add categories. Salaries are recorded under Employees." />
      <Card>
        <form
          className="mb-4 flex gap-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New category" required className="max-w-xs" />
          <Button type="submit" disabled={add.isPending}>Add</Button>
        </form>
        {add.error && <Alert>{errorMessage(add.error)}</Alert>}
        <Table head={['Category', 'Status', '']}>
          {list.data?.map((c) => (
            <tr key={c.id}>
              <td className="px-2 py-2">{c.name}</td>
              <td className="px-2 py-2"><Badge tone={c.status === 'active' ? 'green' : 'slate'}>{c.status}</Badge></td>
              <td className="px-2 py-2">
                <button type="button" className="text-xs text-brand-700 hover:underline" onClick={() => toggle.mutate(c)}>{c.status === 'active' ? 'Archive' : 'Restore'}</button>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}
