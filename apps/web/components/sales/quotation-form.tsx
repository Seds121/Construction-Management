'use client';
import { type DocumentKind, type PaymentMilestone, type Quotation, type QuotationDraft, type QuoteSection, type QuoteSetup, SECTION_STYLE_LABELS } from '@seds/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Alert, Button, Card, Field, Input, Select, Textarea } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { emptyValue, isArea, previewTotal, ValueFields, type ValueState, valuePayload } from './lines';

/** Clauses linked to an item, grouped into the form's sections (appended to a matching heading). */
function mergeClauses(sections: QuoteSection[], setup: QuoteSetup, clauseIds: string[]): QuoteSection[] {
  const next = sections.map((s) => ({ ...s }));
  for (const id of clauseIds) {
    const c = setup.clauses.find((x) => x.id === id && x.status === 'active');
    if (!c) continue;
    const s = next.find((x) => x.heading === c.section);
    if (s) {
      if (!s.body.includes(c.body)) s.body = `${s.body}\n${c.body}`;
    } else next.push({ heading: c.section, body: c.body, level: c.level, style: c.style });
  }
  return next;
}

function SectionsEditor({ sections, onChange, setup }: { sections: QuoteSection[]; onChange: (s: QuoteSection[]) => void; setup?: QuoteSetup }) {
  const [clauseId, setClauseId] = useState('');
  const set = (i: number, patch: Partial<QuoteSection>) => onChange(sections.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-700">Scope, terms and conditions</span>
        <div className="flex flex-wrap gap-2">
          {setup && (
            <>
              <Select value={clauseId} onChange={(e) => setClauseId(e.target.value)} className="max-w-xs">
                <option value="">Add a clause from the library…</option>
                {setup.clauses
                  .filter((c) => c.status === 'active')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.section}: {c.title}
                    </option>
                  ))}
              </Select>
              <Button
                type="button"
                variant="secondary"
                disabled={!clauseId}
                onClick={() => {
                  onChange(mergeClauses(sections, setup, [clauseId]));
                  setClauseId('');
                }}
              >
                Add clause
              </Button>
            </>
          )}
          <Button type="button" variant="secondary" onClick={() => onChange([...sections, { heading: '', body: '', level: 1, style: 'paragraph' }])}>
            Add section
          </Button>
        </div>
      </div>
      <p className="mb-2 text-xs text-slate-500">
        One line per point. You can write {'{{rate}}'}, {'{{area}}'}, {'{{base_value}}'}, {'{{total}}'}, {'{{customer}}'} or {'{{valid_until}}'}; the PDF fills them in. A line with only{' '}
        {'{{value_table}}'}, {'{{payment_schedule}}'} or {'{{bank_details}}'} places that table there. Main headings are numbered 1, 2, 3 in the PDF.
      </p>
      {sections.map((s, i) => (
        <div key={i} className={`mb-3 rounded-md border border-slate-200 p-2 ${s.level === 2 ? 'ml-6' : ''}`}>
          <div className="mb-2 grid gap-2 sm:grid-cols-[1fr_9rem_9rem_auto_auto_auto]">
            <Input placeholder="Heading" value={s.heading} onChange={(e) => set(i, { heading: e.target.value })} />
            <Select aria-label="Heading level" value={s.level} onChange={(e) => set(i, { level: Number(e.target.value) === 2 ? 2 : 1 })}>
              <option value={1}>Main heading</option>
              <option value={2}>Sub heading</option>
            </Select>
            <Select aria-label="Text style" value={s.style} onChange={(e) => set(i, { style: e.target.value as QuoteSection['style'] })}>
              {Object.entries(SECTION_STYLE_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
            <Button type="button" variant="secondary" onClick={() => move(i, -1)} aria-label="Move up">
              ↑
            </Button>
            <Button type="button" variant="secondary" onClick={() => move(i, 1)} aria-label="Move down">
              ↓
            </Button>
            <Button type="button" variant="secondary" onClick={() => onChange(sections.filter((_, j) => j !== i))}>
              Remove
            </Button>
          </div>
          <Textarea rows={Math.min(12, Math.max(3, s.body.split('\n').length + 1))} value={s.body} onChange={(e) => set(i, { body: e.target.value })} />
        </div>
      ))}
    </div>
  );
}

/** Floor-wise areas; the covered area is their sum. */
function FloorsEditor({ floors, onChange, rate }: { floors: FloorRow[]; onChange: (f: FloorRow[]) => void; rate: string }) {
  const set = (i: number, patch: Partial<FloorRow>) => onChange(floors.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const sum = floors.reduce((a, f) => a + (Number(f.area) || 0), 0);
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium text-slate-700">Area by floor (sq. ft.)</span>
        <Button type="button" variant="secondary" onClick={() => onChange([...floors, { description: '', area: '' }])}>
          Add floor
        </Button>
      </div>
      {floors.map((f, i) => (
        <div key={i} className="mb-2 grid gap-2 sm:grid-cols-[3fr_2fr_auto]">
          <Input placeholder="Floor" value={f.description} onChange={(e) => set(i, { description: e.target.value })} />
          <Input inputMode="decimal" placeholder="Area sq. ft." value={f.area} onChange={(e) => set(i, { area: e.target.value })} />
          <Button type="button" variant="secondary" onClick={() => onChange(floors.filter((_, j) => j !== i))}>
            Remove
          </Button>
        </div>
      ))}
      <p className="text-xs text-slate-500">
        {floors.length ? `Total covered area ${sum.toLocaleString('en-PK')} sq. ft.${rate ? ` at Rs. ${rate} per sq. ft.` : ''}` : 'No floors: the single covered area above is used.'}
      </p>
    </div>
  );
}

type FloorRow = { description: string; area: string };

export function ScheduleEditor({ rows, onChange, error }: { rows: PaymentMilestone[]; onChange: (r: PaymentMilestone[]) => void; error?: string[] }) {
  const byAmount = rows.length > 0 && rows.every((r) => !!r.amount);
  const [mode, setMode] = useState<'percent' | 'amount'>(byAmount ? 'amount' : 'percent');
  const total = rows.reduce((a, r) => a + (Number(mode === 'amount' ? r.amount : r.percent) || 0), 0);
  const set = (i: number, patch: Partial<PaymentMilestone>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const switchMode = (m: 'percent' | 'amount') => {
    setMode(m);
    onChange(rows.map((r) => ({ milestone: r.milestone, days: r.days ?? null, ...(m === 'amount' ? { amount: '' } : { percent: '' }) })));
  };
  let elapsed = 0;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-700">Payment schedule</span>
        <div className="flex gap-2">
          <Select className="w-52" aria-label="Schedule by" value={mode} onChange={(e) => switchMode(e.target.value as 'percent' | 'amount')}>
            <option value="percent">By % of the main work value</option>
            <option value="amount">By fixed amounts (Rs.)</option>
          </Select>
          <Button type="button" variant="secondary" onClick={() => onChange([...rows, { milestone: '', days: null, ...(mode === 'amount' ? { amount: '' } : { percent: '' }) }])}>
            Add milestone
          </Button>
        </div>
      </div>
      {rows.length > 0 && (
        <div className="mb-1 hidden gap-2 text-xs text-slate-500 sm:grid sm:grid-cols-[4fr_1.4fr_1fr_1fr_auto]">
          <span>Milestone</span>
          <span>{mode === 'amount' ? 'Amount (Rs.)' : '%'}</span>
          <span>Est. days</span>
          <span>Time line</span>
          <span className="w-20" />
        </div>
      )}
      {rows.map((r, i) => {
        if (r.days !== null && r.days !== undefined) elapsed += r.days;
        return (
          <div key={i} className="mb-2 grid gap-2 sm:grid-cols-[4fr_1.4fr_1fr_1fr_auto]">
            <Input placeholder="Milestone" value={r.milestone} onChange={(e) => set(i, { milestone: e.target.value })} />
            {mode === 'amount' ? (
              <Input inputMode="decimal" placeholder="Amount" value={r.amount ?? ''} onChange={(e) => set(i, { amount: e.target.value })} />
            ) : (
              <Input inputMode="decimal" placeholder="%" value={r.percent ?? ''} onChange={(e) => set(i, { percent: e.target.value })} />
            )}
            <Input
              inputMode="numeric"
              placeholder="Days"
              value={r.days ?? ''}
              onChange={(e) => set(i, { days: e.target.value.trim() === '' ? null : Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
            />
            <span className="self-center text-sm text-slate-500">{r.days === null || r.days === undefined ? '' : elapsed === 0 ? 'To' : `To+${elapsed} days`}</span>
            <Button type="button" variant="secondary" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
              Remove
            </Button>
          </div>
        );
      })}
      {rows.length > 0 &&
        (mode === 'amount' ? (
          <p className="text-xs text-slate-500">Total Rs. {total.toLocaleString('en-PK')} (must equal the main work value)</p>
        ) : (
          <p className={`text-xs ${Math.round(total * 100) === 10000 ? 'text-slate-500' : 'text-red-600'}`}>Total {Math.round(total * 100) / 100}% (must be 100%)</p>
        ))}
      {error && <p className="text-xs text-red-600">{error[0]}</p>}
    </div>
  );
}

export function QuotationForm({ initial, customerId: presetCustomer, onSaved }: { initial?: Quotation; customerId?: string; onSaved: (q: Quotation) => void }) {
  const customers = useQuery({ queryKey: ['customers', 'all'], queryFn: () => api.customers.list({ limit: 100 }) });
  const setup = useQuery({ queryKey: ['quotation-setup'], queryFn: api.quotationSetup.get });
  const [customerId, setCustomerId] = useState(initial?.customer.id ?? presetCustomer ?? '');
  const [location, setLocation] = useState(initial?.location ?? '');
  const [validUntil, setValidUntil] = useState(initial?.validUntil ?? '');
  const [terms, setTerms] = useState(initial?.terms ?? '');
  const [baseDescription, setBaseDescription] = useState(initial?.baseDescription ?? '');
  const [sections, setSections] = useState<QuoteSection[]>(initial?.sections ?? []);
  // The schedule comes back with both percent and amount; keep the one that was entered.
  const [schedule, setSchedule] = useState<PaymentMilestone[]>(
    initial?.paymentSchedule.map(({ milestone, percent, amount, days }) => (initial.scheduleBy === 'amount' ? { milestone, amount, days } : { milestone, percent, days })) ?? [],
  );
  const [floors, setFloors] = useState<FloorRow[]>(initial?.floors.map((f) => ({ description: f.description, area: f.area.replace(/\.00$/, '') })) ?? []);
  const [documentKind, setDocumentKind] = useState<DocumentKind>(initial?.documentKind ?? 'quotation');
  const [documentTitle, setDocumentTitle] = useState(initial?.documentTitle ?? '');
  const [includedInRate, setIncludedInRate] = useState(initial?.includedInRate ?? '');
  const [extraItems, setExtraItems] = useState(initial?.extraItems ?? '');
  const [templateId, setTemplateId] = useState<string | null>(initial?.templateId ?? null);
  const [pickTemplate, setPickTemplate] = useState('');
  const [pickItem, setPickItem] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [notes, setNotes] = useState<{ summary?: string; warnings: string[] } | null>(null);
  const [value, setValue] = useState<ValueState>(
    initial
      ? {
          contractType: initial.contractType,
          coveredArea: initial.coveredArea ?? '',
          rate: initial.rate ?? '',
          baseValue: (initial.contractType === 'fixed' || initial.contractType === 'custom') && Number(initial.baseValue) > 0 ? initial.baseValue : '',
          discount: initial.discount === '0.00' ? '' : initial.discount,
          services: initial.lines.map((l) => ({
            description: l.description,
            calcType: l.calcType ?? 'fixed',
            qty: l.qty,
            rate: l.rate,
            amount: l.calcType === 'fixed' ? l.amount : null,
            unit: l.unit ?? null,
            details: l.details ?? null,
          })),
        }
      : emptyValue(),
  );

  const applyDraft = (d: QuotationDraft, summary?: string) => {
    setValue({
      contractType: d.contractType,
      coveredArea: d.coveredArea ?? '',
      rate: d.rate ?? '',
      baseValue: d.baseValue ?? '',
      discount: value.discount,
      services: d.services,
    });
    setBaseDescription(d.baseDescription ?? '');
    setSections(d.sections);
    setSchedule(d.paymentSchedule);
    setFloors(d.floors);
    setDocumentKind(d.documentKind);
    setDocumentTitle(d.documentTitle ?? '');
    setIncludedInRate(d.includedInRate ?? '');
    setExtraItems(d.extraItems ?? '');
    if (d.validUntil) setValidUntil(d.validUntil);
    setTemplateId(d.templateId);
    setNotes({ summary, warnings: d.warnings });
  };

  const compose = useMutation({
    mutationFn: () =>
      api.quotationSetup.compose({
        templateId: pickTemplate,
        coveredArea: isArea(value.contractType) && value.coveredArea.trim() ? value.coveredArea.trim() : null,
      }),
    onSuccess: (d) => applyDraft(d),
  });
  const ai = useMutation({ mutationFn: () => api.quotationSetup.aiDraft({ prompt: aiPrompt }), onSuccess: (r) => applyDraft(r.draft, r.summary) });

  const addItem = () => {
    const it = setup.data?.items.find((i) => i.id === pickItem);
    if (!it) return;
    const line =
      it.calcType === 'fixed'
        ? { description: it.name, calcType: 'fixed' as const, amount: it.defaultRate, unit: it.unit, details: it.details }
        : { description: it.name, calcType: 'qty_rate' as const, qty: null, rate: it.defaultRate, unit: it.unit, details: it.details };
    setValue({ ...value, services: [...value.services, line] });
    if (setup.data) setSections(mergeClauses(sections, setup.data, it.clauseIds));
    setPickItem('');
  };

  const save = useMutation({
    mutationFn: () => {
      const body = {
        customerId,
        location,
        validUntil: validUntil || null,
        ...(initial || terms ? { terms: terms || null } : {}),
        baseDescription: baseDescription || null,
        sections,
        paymentSchedule: schedule,
        templateId,
        documentKind,
        documentTitle: documentTitle.trim() || null,
        includedInRate: includedInRate.trim() || null,
        extraItems: extraItems.trim() || null,
        ...valuePayload(value),
        // Floors with an area set the covered area; empty floor rows are left out.
        ...(useFloors ? { floors: filledFloors, coveredArea: null } : { floors: [] }),
      };
      return initial ? api.quotations.update(initial.id, body) : api.quotations.create(body);
    },
    onSuccess: onSaved,
  });
  const errs = fieldErrors(save.error);
  const filledFloors = floors.filter((f) => f.area.trim()).map((f) => ({ description: f.description.trim() || 'Floor', area: f.area.trim() }));
  const useFloors = isArea(value.contractType) && filledFloors.length > 0;
  const total = previewTotal(value, useFloors ? filledFloors : undefined);
  const activeTemplates = setup.data?.templates.filter((t) => t.status === 'active') ?? [];
  const activeItems = setup.data?.items.filter((i) => i.status === 'active') ?? [];

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {setup.data && (
        <Card title="Start quickly" className="mb-6">
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <Field label="Template" hint="Fills in the work items, scope, terms and payment schedule. You can edit everything before saving.">
                <div className="flex gap-2">
                  <Select value={pickTemplate} onChange={(e) => setPickTemplate(e.target.value)}>
                    <option value="">Choose a template…</option>
                    {activeTemplates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                  <Button type="button" disabled={!pickTemplate || compose.isPending} onClick={() => compose.mutate()}>
                    Apply
                  </Button>
                </div>
              </Field>
              {compose.error && <Alert>{errorMessage(compose.error)}</Alert>}
            </div>
            {setup.data.aiAvailable && (
              <div>
                <Field label="Describe the job (AI draft)" hint="Uses only your own templates, items and clauses. Figures are taken only from what you type.">
                  <Textarea rows={3} value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} placeholder="10 marla, ground + first floor + mumty, labour only, covered area 5,089 sft, with electrical and plumbing, back RCC wall 300 sft" />
                </Field>
                <Button type="button" variant="secondary" className="mt-2" disabled={aiPrompt.trim().length < 10 || ai.isPending} onClick={() => ai.mutate()}>
                  {ai.isPending ? 'Drafting…' : 'Draft with AI'}
                </Button>
                {ai.error && <Alert>{errorMessage(ai.error)}</Alert>}
              </div>
            )}
          </div>
          {notes && (notes.summary || notes.warnings.length > 0) && (
            <div className="mt-4">
              <Alert tone="info">
                {notes.summary && <p className="mb-1">{notes.summary}</p>}
                {notes.warnings.length > 0 && (
                  <ul className="list-disc pl-5">
                    {notes.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                )}
              </Alert>
            </div>
          )}
        </Card>
      )}
      <Card>
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Customer" error={errs.customerId}>
              <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
                <option value="">Choose…</option>
                {customers.data?.items.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Project location" error={errs.location}>
              <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Plot # 50, DHA Phase 6" required />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Print as" hint="Quotation: one page with the cost, extra items and what the rate includes. Agreement: the full detailed agreement with terms and signatures.">
              <Select value={documentKind} onChange={(e) => setDocumentKind(e.target.value as DocumentKind)}>
                <option value="quotation">Quotation</option>
                <option value="agreement">Agreement</option>
              </Select>
            </Field>
            <Field label="Document title" hint="May use {{customer}}. Leave empty for the standard title." error={errs.documentTitle}>
              <Input value={documentTitle} onChange={(e) => setDocumentTitle(e.target.value)} placeholder="AGREEMENT FOR CONSTRUCTION OF HOUSE ON LABOUR RATE FOR RESIDENCE {{customer}}" />
            </Field>
          </div>
          <ValueFields
            value={value}
            onChange={setValue}
            errors={errs}
            hideArea={useFloors}
            detailed
            linesTitle="Work items and separate charges"
            addLine={
              activeItems.length > 0 && (
                <>
                  <Select value={pickItem} onChange={(e) => setPickItem(e.target.value)} className="max-w-xs">
                    <option value="">Pick from catalog…</option>
                    {activeItems.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                        {i.unit ? ` (${i.unit})` : ''}
                      </option>
                    ))}
                  </Select>
                  <Button type="button" variant="secondary" disabled={!pickItem} onClick={addItem}>
                    Add item
                  </Button>
                </>
              )
            }
          />
          {isArea(value.contractType) && <FloorsEditor floors={floors} onChange={setFloors} rate={value.rate} />}
          {errs.floors && <p className="text-xs text-red-600">{errs.floors[0]}</p>}
          <Field label="Description of the main work" hint="Shown under the main item in the bill of quantities." error={errs.baseDescription}>
            <Textarea rows={3} value={baseDescription} onChange={(e) => setBaseDescription(e.target.value)} />
          </Field>
          <div className="grid gap-4 lg:grid-cols-2">
            <Field label="Included in the rate (quotation)" hint="One point per line. Printed on the short quotation." error={errs.includedInRate}>
              <Textarea rows={5} value={includedInRate} onChange={(e) => setIncludedInRate(e.target.value)} />
            </Field>
            <Field label="Extra items charged separately (quotation)" hint="One per line as: Item | Unit | Rate, e.g. R.C.C wall | SFT | 250" error={errs.extraItems}>
              <Textarea rows={5} value={extraItems} onChange={(e) => setExtraItems(e.target.value)} />
            </Field>
          </div>
          <ScheduleEditor rows={schedule} onChange={setSchedule} error={errs.paymentSchedule} />
          <SectionsEditor sections={sections} onChange={setSections} setup={setup.data} />
          {errs.sections && <p className="text-xs text-red-600">{errs.sections[0]}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Valid until" error={errs.validUntil}>
              <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </Field>
          </div>
          <Field label="Other terms" hint={initial ? undefined : 'Leave empty to use your company’s standard terms (Company profile).'} error={errs.terms}>
            <Textarea rows={3} value={terms} onChange={(e) => setTerms(e.target.value)} />
          </Field>
          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            <div className="text-lg font-semibold">Total quotation: {total ?? '—'}</div>
            <Button type="submit" disabled={save.isPending}>
              {initial ? 'Save draft' : 'Create draft'}
            </Button>
          </div>
          {save.error && <Alert>{errorMessage(save.error)}</Alert>}
        </div>
      </Card>
    </form>
  );
}
