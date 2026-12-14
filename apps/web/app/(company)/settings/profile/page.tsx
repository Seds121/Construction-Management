'use client';
import type { CompanyProfile } from '@seds/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Input, PageHeader, Spinner, Textarea } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

const DEFAULT_BRAND = '#2563eb';
/** Suggested accents: all dark enough for white text on buttons. */
const SWATCHES = ['#2563eb', '#4f46e5', '#7c3aed', '#0d9488', '#15803d', '#c2410c', '#be123c', '#334155'];

export default function ProfilePage() {
  const qc = useQueryClient();
  const { data: profile, isLoading } = useQuery({ queryKey: ['profile'], queryFn: api.company.profile });
  const [form, setForm] = useState({ address: '', phones: '', email: '', bankDetails: '', documentFooter: '', quotationTerms: '', aiQuotationEnabled: false, agreementParty: '', signatoryName: '', signatoryCnic: '', signatoryPhone: '' });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (profile) {
      setForm({
        address: profile.address ?? '',
        phones: profile.phones.join(', '),
        email: profile.email ?? '',
        bankDetails: profile.bankDetails ?? '',
        documentFooter: profile.documentFooter ?? '',
        quotationTerms: profile.quotationTerms ?? '',
        aiQuotationEnabled: profile.aiQuotationEnabled,
        agreementParty: profile.agreementParty ?? '',
        signatoryName: profile.signatoryName ?? '',
        signatoryCnic: profile.signatoryCnic ?? '',
        signatoryPhone: profile.signatoryPhone ?? '',
      });
    }
  }, [profile]);

  const refresh = (p: CompanyProfile) => {
    qc.setQueryData(['profile'], p);
    void qc.invalidateQueries({ queryKey: ['me'] });
  };

  const save = useMutation({
    mutationFn: () =>
      api.company.updateProfile({
        address: form.address || null,
        phones: form.phones.split(',').map((p) => p.trim()).filter(Boolean),
        email: form.email || null,
        bankDetails: form.bankDetails || null,
        documentFooter: form.documentFooter || null,
        quotationTerms: form.quotationTerms || null,
        aiQuotationEnabled: form.aiQuotationEnabled,
        agreementParty: form.agreementParty || null,
        signatoryName: form.signatoryName || null,
        signatoryCnic: form.signatoryCnic || null,
        signatoryPhone: form.signatoryPhone || null,
      }),
    onSuccess: (p) => {
      refresh(p);
      setSaved(true);
    },
  });
  const [color, setColor] = useState(DEFAULT_BRAND);
  useEffect(() => setColor(profile?.brandColor ?? DEFAULT_BRAND), [profile?.brandColor]);
  const brand = useMutation({ mutationFn: (c: string | null) => api.company.updateProfile({ brandColor: c }), onSuccess: refresh });
  const logo = useMutation({ mutationFn: (f: File) => api.company.uploadLogo(f, f.name), onSuccess: refresh });

  if (isLoading || !profile) return <Spinner />;
  const errs = fieldErrors(save.error);

  function submit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    save.mutate();
  }

  return (
    <>
      <PageHeader title="Company profile" subtitle="Shown on the dashboard and on every quotation, receipt, voucher and statement." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Logo">
          <div className="flex flex-col items-center gap-4">
            {profile.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.logoUrl} alt={`${profile.name} logo`} className="size-28 rounded-2xl border border-slate-200 bg-white object-contain p-2" />
            ) : (
              <div className="flex size-28 items-center justify-center rounded-2xl bg-slate-100 text-sm text-slate-500">No logo</div>
            )}
            <label className="cursor-pointer text-sm font-medium text-brand-700">
              Upload PNG, JPEG or WebP (max 2 MB)
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && logo.mutate(e.target.files[0])} />
            </label>
            {logo.error && <Alert>{errorMessage(logo.error)}</Alert>}
          </div>
        </Card>
        <Card title="Brand colour">
          <p className="mb-4 text-sm text-slate-500">Used for buttons, links and highlights across the web and mobile apps for everyone in your company.</p>
          <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Suggested colours">
            {SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={c}
                onClick={() => setColor(c)}
                className={`size-9 rounded-full ring-offset-2 ring-offset-surface transition ${color === c ? 'ring-2 ring-slate-900' : 'hover:scale-110'}`}
                style={{ background: c }}
              />
            ))}
          </div>
          <div className="mt-4 flex items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Custom
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded-lg border border-slate-200 bg-surface p-1" />
            </label>
            <span className="font-mono text-xs text-slate-500">{color}</span>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button type="button" disabled={brand.isPending || color === (profile.brandColor ?? DEFAULT_BRAND)} onClick={() => brand.mutate(color === DEFAULT_BRAND ? null : color)}>
              Save colour
            </Button>
            {profile.brandColor && (
              <Button type="button" variant="secondary" disabled={brand.isPending} onClick={() => brand.mutate(null)}>
                Reset to default
              </Button>
            )}
          </div>
          {brand.error && (
            <div className="mt-3">
              <Alert>{errorMessage(brand.error)}</Alert>
            </div>
          )}
        </Card>
        <Card title={`${profile.name} (${profile.code})`} className="lg:col-span-2 lg:row-span-2 lg:col-start-2 lg:row-start-1">
          <form onSubmit={submit} className="space-y-4">
            {save.error && <Alert>{errorMessage(save.error)}</Alert>}
            {saved && <Alert tone="success">Saved.</Alert>}
            <Field label="Office address" error={errs.address}>
              <Textarea rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </Field>
            <Field label="Phone numbers" hint="Separate with commas" error={errs.phones ?? errs['phones.0']}>
              <Input value={form.phones} onChange={(e) => setForm({ ...form, phones: e.target.value })} />
            </Field>
            <Field label="Email" error={errs.email}>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Bank details (optional)" hint="One per line, e.g. Account Title: …, Account No: …, Bank: …" error={errs.bankDetails}>
              <Textarea rows={3} value={form.bankDetails} onChange={(e) => setForm({ ...form, bankDetails: e.target.value })} />
            </Field>
            <Field label="Document footer (optional)" error={errs.documentFooter}>
              <Textarea rows={2} value={form.documentFooter} onChange={(e) => setForm({ ...form, documentFooter: e.target.value })} />
            </Field>
            <Field
              label="Company party in agreements (optional)"
              hint="How your company is named in agreements, e.g. “ABC Builders headed by Mr. … having address …”. Empty uses your name and address."
              error={errs.agreementParty}
            >
              <Textarea rows={2} value={form.agreementParty} onChange={(e) => setForm({ ...form, agreementParty: e.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Signatory name" error={errs.signatoryName}>
                <Input value={form.signatoryName} onChange={(e) => setForm({ ...form, signatoryName: e.target.value })} />
              </Field>
              <Field label="Signatory CNIC" error={errs.signatoryCnic}>
                <Input value={form.signatoryCnic} onChange={(e) => setForm({ ...form, signatoryCnic: e.target.value })} />
              </Field>
              <Field label="Signatory phone" error={errs.signatoryPhone}>
                <Input value={form.signatoryPhone} onChange={(e) => setForm({ ...form, signatoryPhone: e.target.value })} />
              </Field>
            </div>
            <Field label="Standard quotation terms (optional)" hint="Printed on new quotations; staff can change them per quotation." error={errs.quotationTerms}>
              <Textarea rows={4} value={form.quotationTerms} onChange={(e) => setForm({ ...form, quotationTerms: e.target.value })} />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={form.aiQuotationEnabled} onChange={(e) => setForm({ ...form, aiQuotationEnabled: e.target.checked })} />
              <span>
                Use the AI quotation assistant
                <span className="block text-xs text-slate-500">
                  Sends the job description you type and the names of your templates, work items and clauses to Anthropic (Claude) to prepare a draft. Customer records are not sent. Works only if SEDS has set up the AI key on the server.
                </span>
              </span>
            </label>
            <p className="text-xs text-slate-500">The registered company name is changed by SEDS.</p>
            <Button type="submit" disabled={save.isPending}>
              Save profile
            </Button>
          </form>
        </Card>
      </div>
    </>
  );
}
