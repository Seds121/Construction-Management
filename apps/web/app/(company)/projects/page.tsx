'use client';
import { formatPKR } from '@seds/domain';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { STATUS_TONE } from '@/components/sales/lines';
import { Badge, Card, Input, PageHeader, Select, Spinner, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function ProjectsPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const list = useQuery({ queryKey: ['projects', q, status], queryFn: () => api.projects.list({ q, status, limit: 100 }) });
  return (
    <>
      <PageHeader
        title="Projects"
        subtitle="Most recently updated first."
        actions={
          can('project.create') && (
            <Link href="/projects/new" className="rounded-md bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700">
              New project
            </Link>
          )
        }
      />
      <Card
        actions={
          <div className="flex gap-2">
            <Input placeholder="Plot number, client or location" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
            <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="on_hold">On hold</option>
              <option value="completed">Completed</option>
            </Select>
          </div>
        }
      >
        {list.isLoading ? (
          <Spinner />
        ) : (
          <Table head={['ID', 'Project', 'Client', 'Stage', 'Contract value', 'Status']} empty={list.data?.items.length ? undefined : 'No projects found.'}>
            {list.data?.items.map((p) => (
              <tr key={p.id}>
                <td className="px-2 py-2 font-mono text-xs">{p.code}</td>
                <td className="px-2 py-2">
                  <Link className="text-brand-700 hover:underline" href={`/projects/${p.id}`}>
                    {p.name}
                  </Link>
                </td>
                <td className="px-2 py-2">{p.customerName}</td>
                <td className="px-2 py-2">{p.currentStage ?? '—'}</td>
                <td className="px-2 py-2">{p.contractValue ? formatPKR(p.contractValue) : '—'}</td>
                <td className="px-2 py-2">
                  <Badge tone={STATUS_TONE[p.status]}>{p.status.replace('_', ' ')}</Badge>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
