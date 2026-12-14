'use client';
import {
  CONTRACT_TYPE_LABELS,
  type ContractType,
  type DocumentKind,
  type PaymentMilestone,
  QUOTE_ITEM_KIND_LABELS,
  SECTION_STYLE_LABELS,
  type QuoteClause,
  type QuoteItem,
  type QuoteSetup,
  type QuoteTemplate,
} from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { ScheduleEditor } from '@/components/sales/quotation-form';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Spinner, Table, Textarea } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

type Tab = 'templates' | 'items' | 'clauses';
const n = (s: string) => (s.trim() === '' ? null : s.trim());

function ClausePicker({ setup, value, onChange }: { setup: QuoteSetup; value: string[]; onChange: (ids: string[]) => void }) {
  const sections = [...new Set(setup.clauses.filter((c) => c.status === 'active').map((c) => c.section))];
  return (
    <div className="max-h-72 space-y-3 overflow-y-auto rounded-md border border-slate-200 p-3">
      {sections.map((s) => (
        <div key={s}>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{s}</div>
          {setup.clauses
            .filter((c) => c.section === s && c.status === 'active')
            .map((c) => (
              <label key={c.id} className="mt-1 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={value.includes(c.id)} onChange={(e) => onChange(e.target.checked ? [...value, c.id] : value.filter((x) => x !== c.id))} />
                {c.title}
              </label>
            ))}
        </div>
      ))}
    </div>
  );
}

function TemplateEditor({ setup, initial, onDone }: { setup: QuoteSetup; initial?: QuoteTemplate; onDone: () => void }) {
  const [f, setF] = useState({
    name: initial?.name ?? '',
    contractType: (initial?.contractType ?? 'without_material') as ContractType,
    defaultRate: initial?.defaultRate ?? '',
    validityDays: initial?.validityDays ? String(initial.validityDays) : '30',
    baseDescription: initial?.baseDescription ?? '',
    documentKind: (initial?.documentKind ?? 'quotation') as DocumentKind,
    documentTitle: initial?.documentTitle ?? '',
    floors: (initial?.floors ?? []).join(', '),
    includedInRate: initial?.includedInRate ?? '',
    extraItems: initial?.extraItems ?? '',
  });
  const [items, setItems] = useState(initial?.items.map((i) => ({ itemId: i.itemId, qty: i.qty ?? '' })) ?? []);
  const [clauseIds, setClauseIds] = useState<string[]>(initial?.clauseIds ?? []);
  const [schedule, setSchedule] = useState<PaymentMilestone[]>(initial?.paymentSchedule ?? []);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: f.name,
        contractType: f.contractType,
        defaultRate: n(f.defaultRate),
        validityDays: f.validityDays ? Number(f.validityDays) : null,
        baseDescription: n(f.baseDescription),
        items: items.map((i) => ({ itemId: i.itemId, qty: n(i.qty) })),
        clauseIds,
        paymentSchedule: schedule,
        documentKind: f.documentKind,
        documentTitle: n(f.documentTitle),
        includedInRate: n(f.includedInRate),
        extraItems: n(f.extraItems),
        floors: f.floors
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
      };
      return initial ? api.quotationSetup.updateTemplate(initial.id, body) : api.quotationSetup.createTemplate(body);
    },
    onSuccess: onDone,
  });
  const errs = fieldErrors(save.error);
  const activeItems = setup.items.filter((i) => i.status === 'active');
  return (
    <form
      className="space-y-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Template name" error={errs.name}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        </Field>
        <Field label="Contract type">
          <Select value={f.contractType} onChange={(e) => setF({ ...f, contractType: e.target.value as ContractType })}>
            {Object.entries(CONTRACT_TYPE_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Default rate per sq. ft. (optional)" error={errs.defaultRate}>
          <Input inputMode="decimal" value={f.defaultRate} onChange={(e) => setF({ ...f, defaultRate: e.target.value })} />
        </Field>
        <Field label="Valid for (days)" error={errs.validityDays}>
          <Input inputMode="numeric" value={f.validityDays} onChange={(e) => setF({ ...f, validityDays: e.target.value })} />
        </Field>
      </div>
      <Field label="Description of the main work">
        <Textarea rows={3} value={f.baseDescription} onChange={(e) => setF({ ...f, baseDescription: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-[1fr_3fr]">
        <Field label="Print as">
          <Select value={f.documentKind} onChange={(e) => setF({ ...f, documentKind: e.target.value as DocumentKind })}>
            <option value="quotation">Quotation</option>
            <option value="agreement">Agreement</option>
          </Select>
        </Field>
        <Field label="Document title (optional)" hint="May use {{customer}} and {{location}}." error={errs.documentTitle}>
          <Input value={f.documentTitle} onChange={(e) => setF({ ...f, documentTitle: e.target.value })} />
        </Field>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Field label="Included in the rate (quotation)" hint="One point per line. Printed on the short quotation." error={errs.includedInRate}>
          <Textarea rows={5} value={f.includedInRate} onChange={(e) => setF({ ...f, includedInRate: e.target.value })} />
        </Field>
        <Field label="Extra items charged separately (quotation)" hint="One per line as: Item | Unit | Rate" error={errs.extraItems}>
          <Textarea rows={5} value={f.extraItems} onChange={(e) => setF({ ...f, extraItems: e.target.value })} />
        </Field>
      </div>
      <Field label="Floors (optional)" hint="Comma separated, e.g. Ground Floor, First Floor, Mumty. The quotation asks for the area of each." error={errs.floors}>
        <Input value={f.floors} onChange={(e) => setF({ ...f, floors: e.target.value })} />
      </Field>
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <div className="mb-2 text-sm font-medium text-slate-700">Work items added by this template</div>
          <div className="max-h-72 space-y-1 overflow-y-auto rounded-md border border-slate-200 p-3">
            {activeItems.map((it) => {
              const sel = items.find((i) => i.itemId === it.id);
              return (
                <div key={it.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={!!sel} onChange={(e) => setItems(e.target.checked ? [...items, { itemId: it.id, qty: '' }] : items.filter((i) => i.itemId !== it.id))} />
                  <span className="flex-1">
                    {it.name} {it.unit && <span className="text-slate-500">({it.unit})</span>}
                  </span>
                  {sel && it.calcType === 'qty_rate' && (
                    <Input className="w-24" placeholder="Qty" value={sel.qty} onChange={(e) => setItems(items.map((i) => (i.itemId === it.id ? { ...i, qty: e.target.value } : i)))} />
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div>
          <div className="mb-2 text-sm font-medium text-slate-700">Terms and conditions added by this template</div>
          <ClausePicker setup={setup} value={clauseIds} onChange={setClauseIds} />
        </div>
      </div>
      <ScheduleEditor rows={schedule} onChange={setSchedule} error={errs.paymentSchedule} />
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          Save template
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
      {save.error && <Alert>{errorMessage(save.error)}</Alert>}
    </form>
  );
}

function ItemEditor({ setup, initial, onDone }: { setup: QuoteSetup; initial?: QuoteItem; onDone: () => void }) {
  const [f, setF] = useState({
    name: initial?.name ?? '',
    kind: initial?.kind ?? 'work',
    unit: initial?.unit ?? '',
    calcType: initial?.calcType ?? 'qty_rate',
    defaultRate: initial?.defaultRate ?? '',
    details: initial?.details ?? '',
  });
  const [clauseIds, setClauseIds] = useState<string[]>(initial?.clauseIds ?? []);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: f.name, kind: f.kind, unit: n(f.unit), calcType: f.calcType, defaultRate: n(f.defaultRate), details: n(f.details), clauseIds };
      return initial ? api.quotationSetup.updateItem(initial.id, body) : api.quotationSetup.createItem(body);
    },
    onSuccess: onDone,
  });
  const errs = fieldErrors(save.error);
  return (
    <form
      className="space-y-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-5">
        <div className="sm:col-span-2">
          <Field label="Name" error={errs.name}>
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </Field>
        </div>
        <Field label="Kind">
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as QuoteItem['kind'] })}>
            {Object.entries(QUOTE_ITEM_KIND_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Unit">
          <Input value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="SFT, RFT, Bag, Lump sum" />
        </Field>
        <Field label="Priced as">
          <Select value={f.calcType} onChange={(e) => setF({ ...f, calcType: e.target.value as 'fixed' | 'qty_rate' })}>
            <option value="qty_rate">Quantity x rate</option>
            <option value="fixed">Fixed amount</option>
          </Select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_3fr]">
        <Field label={f.calcType === 'fixed' ? 'Default amount (optional)' : 'Default rate (optional)'} error={errs.defaultRate}>
          <Input inputMode="decimal" value={f.defaultRate} onChange={(e) => setF({ ...f, defaultRate: e.target.value })} />
        </Field>
        <Field label="Work description / specification" error={errs.details}>
          <Textarea rows={3} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} />
        </Field>
      </div>
      <div>
        <div className="mb-2 text-sm font-medium text-slate-700">Clauses added automatically with this item</div>
        <ClausePicker setup={setup} value={clauseIds} onChange={setClauseIds} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          Save item
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
      {save.error && <Alert>{errorMessage(save.error)}</Alert>}
    </form>
  );
}

function ClauseEditor({ initial, onDone }: { initial?: QuoteClause; onDone: () => void }) {
  const [f, setF] = useState({
    section: initial?.section ?? '',
    title: initial?.title ?? '',
    body: initial?.body ?? '',
    sort: String(initial?.sort ?? 1000),
    level: initial?.level ?? 1,
    style: initial?.style ?? 'paragraph',
  });
  const save = useMutation({
    mutationFn: () => {
      const body = { section: f.section, title: f.title, body: f.body, sort: Number(f.sort) || 0, level: f.level, style: f.style };
      return initial ? api.quotationSetup.updateClause(initial.id, body) : api.quotationSetup.createClause(body);
    },
    onSuccess: onDone,
  });
  const errs = fieldErrors(save.error);
  return (
    <form
      className="space-y-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[2fr_2fr_1fr]">
        <Field label="Section heading" error={errs.section}>
          <Input value={f.section} onChange={(e) => setF({ ...f, section: e.target.value })} placeholder="Exclusions" required />
        </Field>
        <Field label="Clause title" error={errs.title}>
          <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required />
        </Field>
        <Field label="Order" hint="Lower comes first">
          <Input inputMode="numeric" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Heading level">
          <Select value={f.level} onChange={(e) => setF({ ...f, level: Number(e.target.value) === 2 ? 2 : 1 })}>
            <option value={1}>Main heading (numbered 1, 2, 3)</option>
            <option value={2}>Sub heading (under the main heading above it)</option>
          </Select>
        </Field>
        <Field label="Text style">
          <Select value={f.style} onChange={(e) => setF({ ...f, style: e.target.value as QuoteClause['style'] })}>
            {Object.entries(SECTION_STYLE_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field
        label="Text"
        hint="One line per point. You can write {{rate}}, {{area}}, {{base_value}}, {{total}}, {{customer}}, {{company}} or {{valid_until}}; a line with only {{value_table}}, {{payment_schedule}} or {{bank_details}} places that table."
        error={errs.body}
      >
        <Textarea rows={6} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} required />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          Save clause
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
      {save.error && <Alert>{errorMessage(save.error)}</Alert>}
    </form>
  );
}

/** Quotation templates, work-item catalog and terms and conditions library. */
export default function QuotationSetupPage() {
  const qc = useQueryClient();
  const setup = useQuery({ queryKey: ['quotation-setup'], queryFn: api.quotationSetup.get });
  const [tab, setTab] = useState<Tab>('templates');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const done = () => {
    setEditing(null);
    void qc.invalidateQueries({ queryKey: ['quotation-setup'] });
  };
  const toggle = useMutation({
    mutationFn: async ({ kind, id, archived }: { kind: Tab; id: string; archived: boolean }) => {
      const status = archived ? ('active' as const) : ('archived' as const);
      if (kind === 'templates') await api.quotationSetup.updateTemplate(id, { status });
      else if (kind === 'items') await api.quotationSetup.updateItem(id, { status });
      else await api.quotationSetup.updateClause(id, { status });
    },
    onSuccess: done,
  });
  if (setup.isLoading) return <Spinner />;
  if (!setup.data) return <Alert>{errorMessage(setup.error)}</Alert>;
  const s = setup.data;
  const archiveBtn = (kind: Tab, id: string, status: string) => (
    <button className="text-sm text-slate-600 hover:underline" onClick={() => toggle.mutate({ kind, id, archived: status === 'archived' })}>
      {status === 'active' ? 'Archive' : 'Restore'}
    </button>
  );
  const editBtn = (id: string) => (
    <button className="mr-3 text-sm text-brand-700 hover:underline" onClick={() => setEditing(id)}>
      Edit
    </button>
  );

  return (
    <>
      <PageHeader title="Quotation templates" subtitle="Templates, work items and terms that fill in a detailed quotation in one click." />
      <div className="mb-4 flex gap-2">
        {(
          [
            ['templates', `Templates (${s.templates.length})`],
            ['items', `Work items and materials (${s.items.length})`],
            ['clauses', `Terms and conditions (${s.clauses.length})`],
          ] as const
        ).map(([k, l]) => (
          <Button
            key={k}
            variant={tab === k ? 'primary' : 'secondary'}
            onClick={() => {
              setTab(k);
              setEditing(null);
            }}
          >
            {l}
          </Button>
        ))}
      </div>
      {toggle.error && <Alert>{errorMessage(toggle.error)}</Alert>}

      {tab === 'templates' && (
        <Card title={editing ? (editing === 'new' ? 'New template' : 'Edit template') : 'Templates'} actions={!editing && <Button onClick={() => setEditing('new')}>New template</Button>}>
          {editing ? (
            <TemplateEditor key={editing} setup={s} initial={s.templates.find((t) => t.id === editing)} onDone={done} />
          ) : (
            <Table head={['Name', 'Contract type', 'Rate', 'Items', 'Clauses', 'Status', '']}>
              {s.templates.map((t) => (
                <tr key={t.id}>
                  <td className="px-2 py-2 font-medium">{t.name}</td>
                  <td className="px-2 py-2">{CONTRACT_TYPE_LABELS[t.contractType]}</td>
                  <td className="px-2 py-2">{t.defaultRate ? `${formatPKR(t.defaultRate)}/sq. ft.` : '—'}</td>
                  <td className="px-2 py-2">{t.items.length}</td>
                  <td className="px-2 py-2">{t.clauseIds.length}</td>
                  <td className="px-2 py-2">
                    <Badge tone={t.status === 'active' ? 'green' : 'slate'}>{t.status}</Badge>
                  </td>
                  <td className="px-2 py-2 text-right">
                    {editBtn(t.id)}
                    {archiveBtn('templates', t.id, t.status)}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}

      {tab === 'items' && (
        <Card title={editing ? (editing === 'new' ? 'New work item' : 'Edit work item') : 'Work items and materials'} actions={!editing && <Button onClick={() => setEditing('new')}>New item</Button>}>
          {editing ? (
            <ItemEditor key={editing} setup={s} initial={s.items.find((t) => t.id === editing)} onDone={done} />
          ) : (
            <Table head={['Name', 'Kind', 'Unit', 'Default rate', 'Status', '']}>
              {s.items.map((i) => (
                <tr key={i.id}>
                  <td className="px-2 py-2">
                    <div className="font-medium">{i.name}</div>
                    {i.details && <div className="text-xs text-slate-500">{i.details}</div>}
                  </td>
                  <td className="px-2 py-2">{QUOTE_ITEM_KIND_LABELS[i.kind]}</td>
                  <td className="px-2 py-2">{i.unit ?? '—'}</td>
                  <td className="px-2 py-2">{i.defaultRate ? formatPKR(i.defaultRate) : '—'}</td>
                  <td className="px-2 py-2">
                    <Badge tone={i.status === 'active' ? 'green' : 'slate'}>{i.status}</Badge>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-right">
                    {editBtn(i.id)}
                    {archiveBtn('items', i.id, i.status)}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}

      {tab === 'clauses' && (
        <Card title={editing ? (editing === 'new' ? 'New clause' : 'Edit clause') : 'Terms and conditions'} actions={!editing && <Button onClick={() => setEditing('new')}>New clause</Button>}>
          {editing ? (
            <ClauseEditor key={editing} initial={s.clauses.find((t) => t.id === editing)} onDone={done} />
          ) : (
            <Table head={['Section', 'Clause', 'Status', '']}>
              {s.clauses.map((c) => (
                <tr key={c.id}>
                  <td className="px-2 py-2 text-slate-600">{c.section}</td>
                  <td className="px-2 py-2">
                    <div className="font-medium">{c.title}</div>
                    <div className="line-clamp-2 whitespace-pre-line text-xs text-slate-500">{c.body}</div>
                  </td>
                  <td className="px-2 py-2">
                    <Badge tone={c.status === 'active' ? 'green' : 'slate'}>{c.status}</Badge>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-right">
                    {editBtn(c.id)}
                    {archiveBtn('clauses', c.id, c.status)}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
    </>
  );
}
