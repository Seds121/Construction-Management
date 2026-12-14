'use client';
import type { CompanyProfile } from '@seds/contracts';
import { BASIC_THEME, type ColorTheme, contrastRatio, mixHex, resolveCompanyTheme } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, TriangleAlert, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, PageHeader, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

type Slot = 'primary' | 'sidebar' | 'accent';
const SLOTS: { key: Slot; label: string; hint: string }[] = [
  { key: 'primary', label: 'Main colour', hint: 'Buttons, links, active menu, PDFs' },
  { key: 'sidebar', label: 'Sidebar colour', hint: 'The menu rail and mobile header' },
  { key: 'accent', label: 'Accent colour', hint: 'Highlights and badges' },
];
const HEX = /^#[0-9a-f]{6}$/i;

/** Company theme: colours from the logo, fine-tuning, and who sees it. */
export default function ThemeSettingsPage() {
  const qc = useQueryClient();
  const { data: profile, isLoading } = useQuery({ queryKey: ['profile'], queryFn: api.company.profile });
  const [colors, setColors] = useState<ColorTheme | null>(null);
  const [active, setActive] = useState<Slot>('primary');
  const [opts, setOpts] = useState({ themeDefault: 'company' as 'company' | 'basic', themeUserSwitch: true, themePdf: true });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setColors(profile.companyTheme);
    setOpts({ themeDefault: profile.themeDefault, themeUserSwitch: profile.themeUserSwitch, themePdf: profile.themePdf });
  }, [profile]);

  const refresh = (p: CompanyProfile) => {
    qc.setQueryData(['profile'], p);
    void qc.invalidateQueries({ queryKey: ['me'] });
  };
  const save = useMutation({
    mutationFn: () =>
      api.company.updateProfile({
        ...opts,
        ...(colors ? { brandColor: colors.primary, themeSidebarColor: colors.sidebar, themeAccentColor: colors.accent } : {}),
      }),
    onSuccess: (p) => {
      refresh(p);
      setSaved(true);
    },
  });
  const reset = useMutation({ mutationFn: api.company.resetTheme, onSuccess: refresh });
  const logo = useMutation({ mutationFn: (f: File) => api.company.uploadLogo(f, f.name), onSuccess: refresh });

  if (isLoading || !profile) return <Spinner />;

  // What the saved theme will look like: light main colours are darkened so white text stays readable.
  const preview = colors ? (resolveCompanyTheme({ logoPalette: [], brandColor: colors.primary, sidebarColor: colors.sidebar, accentColor: colors.accent }) ?? BASIC_THEME) : BASIC_THEME;
  const darkened = colors && preview.primary !== colors.primary.toLowerCase();
  const ratio = contrastRatio(preview.primary, '#ffffff');
  const sidebarOk = contrastRatio(preview.sidebar, '#ffffff') >= 7;

  function pick(hex: string) {
    setSaved(false);
    setColors((c) => ({ ...(c ?? profile!.companyTheme ?? BASIC_THEME), [active]: hex.toLowerCase() }));
  }

  return (
    <>
      <PageHeader title="Company theme" subtitle="Colours are picked from your logo automatically. Fine-tune them here; the web app, mobile app and PDFs all follow." />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card title="Logo and colours">
            <div className="flex flex-wrap items-center gap-4">
              {profile.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={profile.logoUrl} alt={`${profile.name} logo`} className="size-16 rounded-2xl border border-slate-200 bg-white object-contain p-1.5" />
              ) : (
                <div className="flex size-16 items-center justify-center rounded-2xl bg-slate-100 text-xs text-slate-500">No logo</div>
              )}
              <div className="min-w-0 flex-1">
                <div className="font-semibold">Company logo</div>
                <div className="text-sm text-slate-500">PNG, JPG or WebP, up to 2 MB. Colours update when you upload a new logo.</div>
              </div>
              <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-surface px-4 text-sm font-semibold hover:bg-slate-50">
                <Upload className="size-4" aria-hidden />
                {profile.logoUrl ? 'Change logo' : 'Upload logo'}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && logo.mutate(e.target.files[0])} />
              </label>
            </div>
            {logo.error && (
              <div className="mt-3">
                <Alert>{errorMessage(logo.error)}</Alert>
              </div>
            )}

            <h3 className="mt-6 text-sm font-semibold">Colours found in your logo</h3>
            {profile.logoPalette.length ? (
              <>
                <p className="mt-1 text-xs text-slate-500">Click a colour to use it as the {SLOTS.find((s) => s.key === active)!.label.toLowerCase()}.</p>
                <div className="mt-3 flex flex-wrap gap-3">
                  {profile.logoPalette.map((c) => (
                    <button key={c} type="button" onClick={() => pick(c)} className="flex flex-col items-center gap-1.5 text-xs text-slate-600" aria-label={`Use ${c}`}>
                      <span className="size-12 rounded-2xl border border-black/5" style={{ background: c }} />
                      {c.toUpperCase()}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-slate-500">
                {profile.logoUrl ? 'Colours have not been read from this logo yet.' : 'Upload your logo to get colours from it, or pick colours below.'}
                {profile.logoUrl && (
                  <Button type="button" variant="secondary" disabled={reset.isPending} onClick={() => reset.mutate()}>
                    Read colours from logo
                  </Button>
                )}
              </div>
            )}

            <h3 className="mt-6 text-sm font-semibold">Fine-tune</h3>
            <div className="mt-3 space-y-2.5" role="radiogroup" aria-label="Colour to edit">
              {SLOTS.map((s) => {
                const value = colors?.[s.key] ?? '';
                return (
                  <div
                    key={s.key}
                    className={`flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2.5 ${active === s.key ? 'border-brand-500 bg-brand-50' : 'border-transparent'}`}
                  >
                    <button type="button" role="radio" aria-checked={active === s.key} onClick={() => setActive(s.key)} className="min-w-44 flex-1 text-left">
                      <span className="block text-sm font-medium">{s.label}</span>
                      <span className="text-xs text-slate-500">{s.hint}</span>
                    </button>
                    <input
                      type="color"
                      aria-label={`${s.label} picker`}
                      value={HEX.test(value) ? value : '#000000'}
                      onFocus={() => setActive(s.key)}
                      onChange={(e) => {
                        setActive(s.key);
                        setSaved(false);
                        setColors((c) => ({ ...(c ?? profile.companyTheme ?? BASIC_THEME), [s.key]: e.target.value }));
                      }}
                      className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-surface p-1"
                    />
                    <span className="w-20 font-mono text-xs text-slate-500">{value ? value.toUpperCase() : 'Not set'}</span>
                  </div>
                );
              })}
            </div>
            {colors && (
              <div className={`mt-4 flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-sm ${sidebarOk ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-800'}`}>
                {sidebarOk ? <Check className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
                <span>
                  White text on the main colour has a contrast of {ratio.toFixed(1)} to 1.
                  {darkened && ` Your colour is too light for white text, so ${preview.primary.toUpperCase()} is used instead.`}
                  {!sidebarOk && ' The sidebar colour is light: menu text may be hard to read. Pick a darker one.'}
                </span>
              </div>
            )}
          </Card>

          <Card title="Who sees it">
            <fieldset className="space-y-2.5 text-sm">
              <legend className="sr-only">Default theme</legend>
              <label className="flex items-center gap-2.5">
                <input type="radio" name="default" checked={opts.themeDefault === 'company'} onChange={() => setOpts({ ...opts, themeDefault: 'company' })} className="size-[18px] accent-brand-600" />
                Company theme is the default for everyone
              </label>
              <label className="flex items-center gap-2.5">
                <input type="radio" name="default" checked={opts.themeDefault === 'basic'} onChange={() => setOpts({ ...opts, themeDefault: 'basic' })} className="size-[18px] accent-brand-600" />
                Basic theme (SEDS colours) is the default
              </label>
              <label className="flex items-center gap-2.5 pt-1">
                <input type="checkbox" checked={opts.themeUserSwitch} onChange={(e) => setOpts({ ...opts, themeUserSwitch: e.target.checked })} className="size-[18px] accent-brand-600" />
                Users can switch with the toggle at the top
              </label>
              <label className="flex items-center gap-2.5">
                <input type="checkbox" checked={opts.themePdf} onChange={(e) => setOpts({ ...opts, themePdf: e.target.checked })} className="size-[18px] accent-brand-600" />
                Use company colours on PDFs (quotations, receipts, statements, reports)
              </label>
            </fieldset>
          </Card>

          {save.error && <Alert>{errorMessage(save.error)}</Alert>}
          {reset.error && <Alert>{errorMessage(reset.error)}</Alert>}
          {saved && <Alert tone="success">Theme saved. Everyone in your company sees it the next time a page loads.</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={save.isPending} onClick={() => save.mutate()}>
              Save theme
            </Button>
            {profile.logoUrl && (
              <Button type="button" variant="secondary" disabled={reset.isPending} onClick={() => reset.mutate()}>
                Reset to logo colours
              </Button>
            )}
          </div>
        </div>

        <Card title="Live preview" className="lg:sticky lg:top-24">
          <div className="flex h-64 overflow-hidden rounded-xl border border-slate-200 text-xs">
            <div className="flex w-32 flex-col gap-1.5 p-3" style={{ background: preview.sidebar }}>
              <div className="mb-2 flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-md text-[9px] font-extrabold text-white" style={{ background: preview.primary }}>
                  {profile.name.slice(0, 2).toUpperCase()}
                </span>
                <span className="truncate font-semibold text-white">{profile.name}</span>
              </div>
              <span className="rounded-md bg-white/10 px-2 py-1.5 font-semibold text-white">Dashboard</span>
              {['Projects', 'Quotations', 'Reports'].map((l) => (
                <span key={l} className="px-2 py-1.5 text-white/70">
                  {l}
                </span>
              ))}
            </div>
            <div className="flex flex-1 flex-col gap-3 bg-canvas p-4">
              <div className="flex items-center gap-2">
                <span className="flex-1 font-bold">Dashboard</span>
                <span className="rounded-lg px-2.5 py-1.5 font-semibold text-white" style={{ background: preview.primary }}>
                  + New quotation
                </span>
              </div>
              <div className="rounded-lg bg-surface p-3">
                <div className="text-slate-500">Active projects</div>
                <div className="text-xl font-bold">3</div>
                <span className="mt-1 inline-block rounded-full px-2 py-0.5 font-semibold" style={{ background: mixHex(preview.accent, '#ffffff', 0.8), color: mixHex(preview.accent, '#000000', 0.55) }}>
                  2 need attention
                </span>
              </div>
              <div className="rounded-lg bg-surface p-3">
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full w-[62%]" style={{ background: preview.primary }} />
                </div>
                <div className="mt-1.5 text-slate-500">Roof slab · 62%</div>
              </div>
            </div>
          </div>
          <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 text-xs text-[#1f2933]">
            {(() => {
              const doc = opts.themePdf && colors ? preview.primary : '#1f4e79';
              return (
                <>
                  <div className="flex items-center gap-2.5 pb-2.5" style={{ borderBottom: `3px solid ${doc}` }}>
                    <span className="flex-1 text-[15px] font-bold" style={{ color: doc }}>
                      {profile.name}
                    </span>
                    <span className="text-[#52606d]">PDF header</span>
                  </div>
                  <div className="mt-2.5 font-bold tracking-wider" style={{ color: doc }}>
                    QUOTATION
                  </div>
                  <div className="mt-2 flex px-2 py-1.5 font-semibold text-[#334e68]" style={{ background: mixHex(doc, '#ffffff', 0.9) }}>
                    <span className="flex-1">Item</span>
                    <span>Rate</span>
                  </div>
                </>
              );
            })()}
          </div>
        </Card>
      </div>
    </>
  );
}
