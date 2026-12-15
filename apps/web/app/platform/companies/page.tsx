'use client';
import type { PlatformCompany } from '@seds/contracts';
import { useQuery } from '@tanstack/react-query';
import { Building2, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { CompanyTile, licenceDaysLeft } from '@/components/platform';
import { Button, cx, Input, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';

type Filter = 'all' | 'active' | 'expiring' | 'suspended';

const matches = (c: PlatformCompany, f: Filter) => {
  if (f === 'all') return true;
  if (f === 'suspended') return c.status === 'suspended';
  const days = licenceDaysLeft(c.licenceEnd);
  if (f === 'expiring') return c.status === 'active' && days !== null && days <= 30;
  return c.status === 'active';
};

export default function CompaniesPage() {
  const companies = useQuery({ queryKey: ['platform', 'companies'], queryFn: api.platform.listCompanies });
  const overview = useQuery({ queryKey: ['platform', 'overview'], queryFn: api.platform.overview });
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (companies.data ?? []).filter(
      (c) => matches(c, filter) && (!needle || c.name.toLowerCase().includes(needle) || c.code.toLowerCase().includes(needle)),
    );
  }, [companies.data, q, filter]);

  const count = (f: Filter) => (companies.data ?? []).filter((c) => matches(c, f)).length;
  const FILTERS: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'active', label: 'Active' },
    { value: 'expiring', label: 'Licence ending' },
    { value: 'suspended', label: 'Suspended' },
  ];

  return (
    <>
      <PageHeader
        title="Companies"
        subtitle="Each company sees only its own records. SEDS manages licences, not company finances."
        actions={
          <Link href="/platform/companies/new">
            <Button className="flex items-center gap-2">
              <Plus className="size-4" aria-hidden /> New company
            </Button>
          </Link>
        }
      />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative sm:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or ID" aria-label="Search companies" className="pl-9" />
        </div>
        <div role="radiogroup" aria-label="Show" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              role="radio"
              aria-checked={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={cx(
                'rounded-full border px-3 py-1.5 text-sm transition',
                filter === f.value ? 'border-brand-600 bg-brand-600 font-semibold text-white' : 'border-slate-200 bg-surface text-slate-600 hover:border-slate-300',
              )}
            >
              {f.label} <span className={filter === f.value ? 'text-white/75' : 'text-slate-400'}>{count(f.value)}</span>
            </button>
          ))}
        </div>
      </div>
      {companies.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      ) : list.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => (
            <CompanyTile key={c.id} c={c} stats={overview.data?.perCompany.find((p) => p.companyId === c.id)} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 py-14 text-center text-sm text-slate-500">
          <Building2 className="size-8 text-slate-300" aria-hidden />
          {companies.data?.length ? 'No companies match this search.' : 'No companies yet.'}
        </div>
      )}
    </>
  );
}
