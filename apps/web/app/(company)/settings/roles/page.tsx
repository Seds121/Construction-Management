'use client';
import type { Role } from '@seds/contracts';
import { MODULE_LABELS, type PermissionKey, PERMISSIONS } from '@seds/permissions';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Input, PageHeader, Select, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

type Level = 'none' | 'all' | 'assigned';

function levels(role: Role | undefined): Record<string, Level> {
  const out: Record<string, Level> = {};
  for (const p of PERMISSIONS) out[p.key] = 'none';
  for (const g of role?.grants ?? []) out[g.key] = g.projectScoped ? 'assigned' : 'all';
  return out;
}

export default function RolesPage() {
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ['roles'], queryFn: api.roles.list });
  const [selected, setSelected] = useState<string | 'new'>('');
  const [name, setName] = useState('');
  const [grants, setGrants] = useState<Record<string, Level>>(levels(undefined));

  const current = roles.data?.find((r) => r.id === selected);
  useEffect(() => {
    if (!selected && roles.data?.[0]) setSelected(roles.data[0].id);
  }, [roles.data, selected]);
  useEffect(() => {
    setName(current?.name ?? '');
    setGrants(levels(current));
  }, [current]);

  const save = useMutation({
    mutationFn: () => {
      const input = {
        name,
        grants: Object.entries(grants)
          .filter(([, l]) => l !== 'none')
          .map(([key, l]) => ({ key: key as PermissionKey, projectScoped: l === 'assigned' })),
      };
      return selected === 'new' ? api.roles.create(input) : api.roles.update(selected, input);
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['roles'] });
      setSelected(r.id);
    },
  });

  if (roles.isLoading) return <Spinner />;
  const locked = current?.systemKey === 'owner';

  return (
    <>
      <PageHeader title="Roles" subtitle="What each role may do. The server enforces these on every request." />
      <div className="grid gap-6 lg:grid-cols-4">
        <Card>
          <ul className="space-y-1">
            {roles.data?.map((r) => (
              <li key={r.id}>
                <button
                  onClick={() => setSelected(r.id)}
                  className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm ${selected === r.id ? 'bg-brand-50 font-medium text-brand-700' : 'hover:bg-slate-100'}`}
                >
                  {r.name}
                  <Badge>{r.userCount}</Badge>
                </button>
              </li>
            ))}
          </ul>
          <Button variant="secondary" className="mt-3 w-full" onClick={() => setSelected('new')}>
            New role
          </Button>
        </Card>
        <Card className="lg:col-span-3" title={selected === 'new' ? 'New role' : current?.name}>
          {locked && <Alert tone="info">The Owner role always holds every permission, so the company can never lock itself out.</Alert>}
          {save.error && <Alert>{errorMessage(save.error)}</Alert>}
          <div className="my-4 max-w-sm">
            <Input value={name} onChange={(e) => setName(e.target.value)} disabled={locked} placeholder="Role name" />
          </div>
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2">Permission</th>
                <th>Module</th>
                <th className="w-48">Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {PERMISSIONS.map((p) => (
                <tr key={p.key}>
                  <td className="py-2">{p.label}</td>
                  <td className="text-slate-500">{p.module === 'core' ? 'Core' : MODULE_LABELS[p.module]}</td>
                  <td>
                    <Select
                      className="py-1"
                      disabled={locked}
                      value={grants[p.key]}
                      onChange={(e) => setGrants({ ...grants, [p.key]: e.target.value as Level })}
                    >
                      <option value="none">No</option>
                      <option value="all">Yes</option>
                      {p.scopable && <option value="assigned">Assigned projects only</option>}
                    </Select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!locked && (
            <Button className="mt-4" onClick={() => save.mutate()} disabled={save.isPending || name.trim().length < 2}>
              Save role
            </Button>
          )}
        </Card>
      </div>
    </>
  );
}
