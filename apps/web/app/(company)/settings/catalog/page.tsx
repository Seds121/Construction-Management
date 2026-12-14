'use client';
import type { CatalogItem, Unit } from '@seds/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { unitLabel, UnitSelect } from '@/components/ops/common';
import { Alert, Badge, Button, Card, Input, PageHeader, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

function CatalogCard({ title, items, add, toggle, canEdit }: { title: string; items: CatalogItem[]; add: (name: string, unit: Unit) => Promise<unknown>; toggle: (i: CatalogItem) => Promise<unknown>; canEdit: boolean }) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<Unit>('qty');
  const m = useMutation({ mutationFn: () => add(name, unit), onSuccess: () => setName('') });
  const t = useMutation({ mutationFn: toggle });
  return (
    <Card title={title}>
      <Table head={['Name', 'Usual unit', 'Status', '']}>
        {items.map((i) => (
          <tr key={i.id}>
            <td className="px-2 py-2">{i.name}</td>
            <td className="px-2 py-2">{unitLabel(i.defaultUnit)}</td>
            <td className="px-2 py-2"><Badge tone={i.status === 'active' ? 'green' : 'slate'}>{i.status}</Badge></td>
            <td className="px-2 py-2 text-right">{canEdit && <button className="text-sm text-slate-600 hover:underline" onClick={() => t.mutate(i)}>{i.status === 'active' ? 'Archive' : 'Restore'}</button>}</td>
          </tr>
        ))}
      </Table>
      {canEdit && (
        <form
          className="mt-3 grid gap-2 sm:grid-cols-[2fr_1fr_auto]"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Input placeholder="Add…" value={name} onChange={(e) => setName(e.target.value)} required />
          <UnitSelect value={unit} onChange={setUnit} />
          <Button type="submit" disabled={m.isPending}>Add</Button>
          {(m.error || t.error) && <div className="sm:col-span-3"><Alert>{errorMessage(m.error ?? t.error)}</Alert></div>}
        </form>
      )}
    </Card>
  );
}

/** Trades and materials each company can customise (requirements 07A, 08A). */
export default function CatalogPage() {
  const can = useCan();
  const qc = useQueryClient();
  const trades = useQuery({ queryKey: ['trades'], queryFn: api.teams.trades, enabled: can('party.read_minimal') });
  const materials = useQuery({ queryKey: ['materials'], queryFn: api.suppliers.materials, enabled: can('party.read_minimal') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['trades'] }).then(() => qc.invalidateQueries({ queryKey: ['materials'] }));
  return (
    <>
      <PageHeader title="Trades and materials" subtitle="The lists offered when assigning teams and recording purchases." />
      <div className="grid gap-6 lg:grid-cols-2">
        {trades.data && (
          <CatalogCard
            title="Trades"
            items={trades.data}
            canEdit={can('team.manage')}
            add={(name, defaultUnit) => api.teams.addTrade({ name, defaultUnit }).then(refresh)}
            toggle={(i) => api.teams.updateTrade(i.id, { status: i.status === 'active' ? 'archived' : 'active' }).then(refresh)}
          />
        )}
        {materials.data && (
          <CatalogCard
            title="Materials"
            items={materials.data}
            canEdit={can('supplier.manage')}
            add={(name, defaultUnit) => api.suppliers.addMaterial({ name, defaultUnit }).then(refresh)}
            toggle={(i) => api.suppliers.updateMaterial(i.id, { status: i.status === 'active' ? 'archived' : 'active' }).then(refresh)}
          />
        )}
      </div>
    </>
  );
}
