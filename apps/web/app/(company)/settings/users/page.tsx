'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Spinner } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useMe } from '@/lib/session';
import { AssignProjects } from '@/components/sales/assign-projects';

export default function UsersPage() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const users = useQuery({ queryKey: ['users'], queryFn: api.users.list });
  const roles = useQuery({ queryKey: ['roles'], queryFn: api.roles.list });
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', roleId: '' });
  const [assigning, setAssigning] = useState<{ id: string; name: string } | null>(null);

  const create = useMutation({
    mutationFn: () =>
      api.users.create({
        name: form.name,
        email: form.email || undefined,
        phone: form.phone || undefined,
        password: form.password || undefined,
        roleId: form.roleId,
      }),
    onSuccess: () => {
      setForm({ name: '', email: '', phone: '', password: '', roleId: '' });
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: ['roles'] });
    },
  });
  const update = useMutation({
    mutationFn: (v: { id: string; roleId?: string; status?: 'active' | 'inactive' }) => api.users.update(v.id, { roleId: v.roleId, status: v.status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
  });

  if (users.isLoading || roles.isLoading) return <Spinner />;
  const errs = fieldErrors(create.error);

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate();
  }

  const projectsOn = me?.modules.includes('projects') ?? false;

  return (
    <>
      <PageHeader title="Users" subtitle="Employees who can sign in to this company, and their roles." />
      <div className="grid gap-6 xl:grid-cols-3">
        {assigning && <AssignProjects userId={assigning.id} name={assigning.name} onClose={() => setAssigning(null)} />}
        <Card className="xl:col-span-2">
          {update.error && <Alert>{errorMessage(update.error)}</Alert>}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2">Name</th>
                  <th>Sign-in</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.data?.map((u) => {
                  const self = u.id === me?.user.id;
                  return (
                    <tr key={u.id}>
                      <td className="py-2 font-medium">{u.name}</td>
                      <td className="text-slate-600">{u.email ?? u.phone}</td>
                      <td>
                        <Select value={u.roleId} disabled={self} onChange={(e) => update.mutate({ id: u.id, roleId: e.target.value })} className="py-1">
                          {roles.data?.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td>{u.status === 'active' ? <Badge tone="green">Active</Badge> : <Badge tone="red">Inactive</Badge>}</td>
                      <td className="text-right">
                        {projectsOn && (
                          <Button variant="secondary" className="mr-2 py-1" onClick={() => setAssigning({ id: u.id, name: u.name })}>
                            Projects
                          </Button>
                        )}
                        {!self && (
                          <Button variant="secondary" className="py-1" onClick={() => update.mutate({ id: u.id, status: u.status === 'active' ? 'inactive' : 'active' })}>
                            {u.status === 'active' ? 'Deactivate' : 'Reactivate'}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Add a user">
          <form onSubmit={submit} className="space-y-3">
            {create.error && <Alert>{errorMessage(create.error)}</Alert>}
            <Field label="Name" error={errs.name}>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </Field>
            <Field label="Email" error={errs.email}>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Phone" hint="Email or phone is used to sign in" error={errs.phone}>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="Initial password" hint="Not needed if the person already has an account" error={errs.password}>
              <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
            <Field label="Role" error={errs.roleId}>
              <Select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })} required>
                <option value="">Choose…</option>
                {roles.data?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" disabled={create.isPending}>
              Add user
            </Button>
          </form>
        </Card>
      </div>
    </>
  );
}
