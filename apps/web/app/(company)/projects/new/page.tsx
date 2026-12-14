'use client';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { emptyValue, isArea, previewTotal, ValueFields, type ValueState, valuePayload } from '@/components/sales/lines';
import { StageEditor, type StageRow, stagePayload } from '@/components/sales/stage-editor';
import { Alert, Button, Card, Field, Input, PageHeader, Select, Textarea } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

type Floor = { description: string; area: string };

function NewProject() {
  const router = useRouter();
  const fromQuotationId = useSearchParams().get('fromQuotationId') ?? undefined;
  const quotation = useQuery({ queryKey: ['quotation', fromQuotationId], queryFn: () => api.quotations.get(fromQuotationId!), enabled: !!fromQuotationId });
  const customers = useQuery({ queryKey: ['customers', 'all'], queryFn: () => api.customers.list({ limit: 100 }), enabled: !fromQuotationId });
  const [f, setF] = useState({ name: '', customerId: '', siteAddress: '', startDate: '', expectedCompletion: '', scope: '', signedRef: '' });
  const [value, setValue] = useState<ValueState>(emptyValue);
  const [floorWise, setFloorWise] = useState(false);
  const [floors, setFloors] = useState<Floor[]>([{ description: 'Ground floor', area: '' }]);
  const [stages, setStages] = useState<StageRow[]>([]);
  const [file, setFile] = useState<File | null>(null);

  const create = useMutation({
    mutationFn: async () => {
      const attachmentId = file ? (await api.attachments.upload(file, file.name)).id : null;
      const base = {
        name: f.name,
        siteAddress: f.siteAddress || null,
        startDate: f.startDate || null,
        expectedCompletion: f.expectedCompletion || null,
        paymentStages: stagePayload(stages),
      };
      const extra = { scope: f.scope || null, signedRef: f.signedRef || null, attachmentId };
      if (fromQuotationId) return api.projects.create({ ...base, fromQuotationId, contract: { contractType: quotation.data!.contractType, ...extra } });
      const useFloors = floorWise && isArea(value.contractType);
      return api.projects.create({
        ...base,
        customerId: f.customerId,
        contract: { ...valuePayload(value), ...extra, floors: useFloors ? floors.filter((x) => x.area) : [], ...(useFloors ? { coveredArea: null } : {}) },
      });
    },
    onSuccess: (p) => router.push(`/projects/${p.id}`),
  });
  const errs = fieldErrors(create.error);
  const total = fromQuotationId ? (quotation.data ? formatPKR(quotation.data.total) : null) : previewTotal(value, floorWise && isArea(value.contractType) ? floors : undefined);

  return (
    <>
      <PageHeader title="New project" subtitle={fromQuotationId ? `From quotation ${quotation.data?.number ?? ''} for ${quotation.data?.customer.name ?? ''}` : 'Client, contract and agreed payment stages.'} />
      <form
        className="space-y-6"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Card title="Project">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Project name" error={errs.name}>
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Plot # 50" required />
            </Field>
            {!fromQuotationId && (
              <Field label="Client" error={errs.customerId}>
                <Select value={f.customerId} onChange={(e) => setF({ ...f, customerId: e.target.value })} required>
                  <option value="">Choose…</option>
                  {customers.data?.items.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Site address">
              <Input value={f.siteAddress} onChange={(e) => setF({ ...f, siteAddress: e.target.value })} />
            </Field>
            <Field label="Start date">
              <Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
            </Field>
            <Field label="Expected completion">
              <Input type="date" value={f.expectedCompletion} onChange={(e) => setF({ ...f, expectedCompletion: e.target.value })} />
            </Field>
          </div>
        </Card>
        <Card title="Contract">
          <div className="space-y-4">
            {!fromQuotationId && (
              <>
                <ValueFields value={value} onChange={setValue} errors={errs} hideArea={floorWise && isArea(value.contractType)} />
                {isArea(value.contractType) && (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={floorWise} onChange={(e) => setFloorWise(e.target.checked)} /> Enter area floor by floor
                  </label>
                )}
                {floorWise && isArea(value.contractType) && (
                  <div className="space-y-2">
                    {floors.map((fl, i) => (
                      <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_auto]">
                        <Input value={fl.description} onChange={(e) => setFloors(floors.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />
                        <Input inputMode="decimal" placeholder="Area sq. ft." value={fl.area} onChange={(e) => setFloors(floors.map((x, j) => (j === i ? { ...x, area: e.target.value } : x)))} />
                        <Button type="button" variant="secondary" onClick={() => setFloors(floors.filter((_, j) => j !== i))}>
                          Remove
                        </Button>
                      </div>
                    ))}
                    <Button type="button" variant="secondary" onClick={() => setFloors([...floors, { description: '', area: '' }])}>
                      Add floor
                    </Button>
                  </div>
                )}
              </>
            )}
            <Field label="Scope (optional)">
              <Textarea rows={2} value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Signed contract reference (optional)">
                <Input value={f.signedRef} onChange={(e) => setF({ ...f, signedRef: e.target.value })} />
              </Field>
              <Field label="Signed contract file (optional)">
                <Input type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </Field>
            </div>
            <div className="text-lg font-semibold">Contract value: {total ?? '—'}</div>
          </div>
        </Card>
        <Card title="Payment stages">
          <StageEditor rows={stages} onChange={setStages} />
        </Card>
        {create.error && <Alert>{errorMessage(create.error)}</Alert>}
        <Button type="submit" disabled={create.isPending}>
          Create project
        </Button>
      </form>
    </>
  );
}

export default function NewProjectPage() {
  return (
    <Suspense>
      <NewProject />
    </Suspense>
  );
}
