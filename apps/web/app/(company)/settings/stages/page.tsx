'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Alert, Badge, Button, Card, Input, PageHeader, Spinner, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

/** Simple, configurable construction stages. They may overlap and have no financial effect. */
export default function StagesPage() {
  const qc = useQueryClient();
  const stages = useQuery({ queryKey: ['stages'], queryFn: api.projects.stages });
  const [name, setName] = useState('');
  const done = () => void qc.invalidateQueries({ queryKey: ['stages'] });
  const add = useMutation({ mutationFn: () => api.projects.addStage({ name, sequence: ((stages.data?.at(-1)?.sequence ?? 0) + 10) }), onSuccess: () => (setName(''), done()) });
  const toggle = useMutation({ mutationFn: (s: { id: string; status: 'active' | 'archived' }) => api.projects.updateStage(s.id, { status: s.status }), onSuccess: done });
  if (stages.isLoading) return <Spinner />;
  return (
    <>
      <PageHeader title="Project stages" subtitle="The list staff choose from when they update a project’s current stage." />
      <Card>
        <Table head={['Order', 'Stage', 'Status', '']}>
          {stages.data?.map((s) => (
            <tr key={s.id}>
              <td className="px-2 py-2 text-slate-500">{s.sequence}</td>
              <td className="px-2 py-2">{s.name}</td>
              <td className="px-2 py-2">
                <Badge tone={s.status === 'active' ? 'green' : 'slate'}>{s.status}</Badge>
              </td>
              <td className="px-2 py-2 text-right">
                <Button variant="secondary" className="py-1" onClick={() => toggle.mutate({ id: s.id, status: s.status === 'active' ? 'archived' : 'active' })}>
                  {s.status === 'active' ? 'Hide' : 'Show'}
                </Button>
              </td>
            </tr>
          ))}
        </Table>
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Input placeholder="New stage name" value={name} onChange={(e) => setName(e.target.value)} required className="max-w-xs" />
          <Button type="submit" disabled={add.isPending}>
            Add stage
          </Button>
        </form>
        {(add.error || toggle.error) && <Alert>{errorMessage(add.error ?? toggle.error)}</Alert>}
      </Card>
    </>
  );
}
