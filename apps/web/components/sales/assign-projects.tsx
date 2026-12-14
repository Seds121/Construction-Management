'use client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert, Button, Card } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

/** Assigned projects limit every permission the user's role holds "for assigned projects only". */
export function AssignProjects({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const projects = useQuery({ queryKey: ['projects', 'options'], queryFn: () => api.projects.options() });
  const current = useQuery({ queryKey: ['user-projects', userId], queryFn: () => api.users.projects(userId) });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (current.data) setSelected(new Set(current.data.projectIds));
  }, [current.data]);
  const save = useMutation({ mutationFn: () => api.users.setProjects(userId, [...selected]), onSuccess: onClose });
  return (
    <Card title={`Projects assigned to ${name}`} className="xl:col-span-3">
      <p className="mb-3 text-sm text-slate-600">Roles with permissions limited to assigned projects (for example Site manager) see and enter data only for these projects.</p>
      <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
        {projects.data?.map((p) => (
          <label key={p.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={selected.has(p.id)}
              onChange={(e) => {
                const next = new Set(selected);
                if (e.target.checked) next.add(p.id);
                else next.delete(p.id);
                setSelected(next);
              }}
            />
            {p.name} · {p.customerName} ({p.code})
          </label>
        ))}
      </div>
      {save.error && <Alert>{errorMessage(save.error)}</Alert>}
      <div className="mt-4 flex gap-2">
        <Button onClick={() => save.mutate()} disabled={save.isPending}>
          Save
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}
