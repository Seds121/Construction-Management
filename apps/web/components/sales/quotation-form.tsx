'use client';
import type { Quotation } from '@seds/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Alert, Button, Card, Field, Input, Select, Textarea } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { emptyValue, previewTotal, ValueFields, type ValueState, valuePayload } from './lines';

export function QuotationForm({ initial, customerId: presetCustomer, onSaved }: { initial?: Quotation; customerId?: string; onSaved: (q: Quotation) => void }) {
  const customers = useQuery({ queryKey: ['customers', 'all'], queryFn: () => api.customers.list({ limit: 100 }) });
  const [customerId, setCustomerId] = useState(initial?.customer.id ?? presetCustomer ?? '');
  const [location, setLocation] = useState(initial?.location ?? '');
  const [validUntil, setValidUntil] = useState(initial?.validUntil ?? '');
  const [terms, setTerms] = useState(initial?.terms ?? '');
  const [value, setValue] = useState<ValueState>(
    initial
      ? {
          contractType: initial.contractType,
          coveredArea: initial.coveredArea ?? '',
          rate: initial.rate ?? '',
          baseValue: initial.contractType === 'fixed' || initial.contractType === 'custom' ? initial.baseValue : '',
          discount: initial.discount === '0.00' ? '' : initial.discount,
          services: initial.lines.map((l) => ({ description: l.description, calcType: l.calcType ?? 'fixed', qty: l.qty, rate: l.rate, amount: l.calcType === 'fixed' ? l.amount : null })),
        }
      : emptyValue(),
  );
  const save = useMutation({
    mutationFn: () => {
      const body = { customerId, location, validUntil: validUntil || null, ...(initial || terms ? { terms: terms || null } : {}), ...valuePayload(value) };
      return initial ? api.quotations.update(initial.id, body) : api.quotations.create(body);
    },
    onSuccess: onSaved,
  });
  const errs = fieldErrors(save.error);
  const total = previewTotal(value);

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Card>
        <div className="space-y-4">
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
          <ValueFields value={value} onChange={setValue} errors={errs} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Valid until" error={errs.validUntil}>
              <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </Field>
          </div>
          <Field label="Terms" hint={initial ? undefined : 'Leave empty to use your company’s standard terms (Company profile).'} error={errs.terms}>
            <Textarea rows={4} value={terms} onChange={(e) => setTerms(e.target.value)} />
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
