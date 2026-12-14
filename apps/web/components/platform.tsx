'use client';
import type { PlatformActivity, PlatformCompany } from '@seds/contracts';
import { MODULE_LABELS, type ModuleKey } from '@seds/permissions';
import {
  Building2,
  CalendarClock,
  ImageUp,
  KeyRound,
  type LucideIcon,
  PauseCircle,
  PencilLine,
  PlayCircle,
  Puzzle,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { Badge, cx } from '@/components/ui';

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

/** Stable tile colour per company so initials-only logos are still told apart. */
const TILE = ['#2563eb', '#0d9488', '#7c3aed', '#db2777', '#d97706', '#0891b2', '#4f46e5', '#16a34a'];
const tileFor = (key: string) => TILE[[...key].reduce((a, ch) => a + ch.charCodeAt(0), 0) % TILE.length]!;

export function CompanyLogo({ name, logoUrl, size = 'md' }: { name: string; logoUrl?: string | null; size?: 'sm' | 'md' | 'lg' }) {
  const box = size === 'lg' ? 'size-16 rounded-2xl text-lg' : size === 'sm' ? 'size-8 rounded-lg text-[11px]' : 'size-12 rounded-xl text-sm';
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt="" className={cx(box, 'shrink-0 border border-slate-200 bg-white object-contain p-1')} />;
  }
  return (
    <span className={cx(box, 'flex shrink-0 items-center justify-center font-display font-extrabold text-white')} style={{ background: tileFor(name) }} aria-hidden>
      {initials(name)}
    </span>
  );
}

/** "5 min ago", "3 h ago", "2 days ago", then the date. */
export function timeAgo(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return 'Never';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86_400);
  if (d === 1) return 'Yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const fullTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Days until a licence ends (negative once it has ended), or null for an open licence. */
export function licenceDaysLeft(end: string | null) {
  if (!end) return null;
  const today = new Date();
  const t = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.parse(`${end}T00:00:00Z`) - t) / 86_400_000);
}

export const ACTION_FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'All actions' },
  { value: 'company.create', label: 'Companies created' },
  { value: 'company.update', label: 'Licence and status changes' },
  { value: 'company.modules', label: 'Module changes' },
  { value: 'company.logo', label: 'Logo uploads' },
  { value: 'company.admin', label: 'Administrators and passwords' },
];

interface Described {
  icon: LucideIcon;
  tone: string;
  text: string;
}

const mods = (v: unknown) =>
  Array.isArray(v)
    ? v
        .map((k) => MODULE_LABELS[k as ModuleKey] ?? String(k))
        .join(', ') || 'none'
    : '';

/** Plain-language sentence and icon for one console action. */
export function describeActivity(e: PlatformActivity, compact = false): Described {
  const d = (e.detail ?? {}) as Record<string, unknown>;
  const co = e.companyName ?? 'a company';
  switch (e.action) {
    case 'company.create':
      return { icon: Building2, tone: 'bg-brand-50 text-brand-600', text: `Created ${co} (${d.code ?? e.companyCode ?? ''})` };
    case 'company.update': {
      if (d.status === 'suspended') return { icon: PauseCircle, tone: 'bg-red-50 text-red-700', text: `Suspended ${co}` };
      if (d.status === 'active') return { icon: PlayCircle, tone: 'bg-green-50 text-green-700', text: `Reactivated ${co}` };
      const parts: string[] = [];
      if (d.licenceEnd !== undefined) parts.push(d.licenceEnd ? `licence until ${d.licenceEnd}` : 'open licence');
      if (d.licenceStart) parts.push(`start ${d.licenceStart}`);
      if (d.name !== undefined) parts.push('name');
      if (d.limits !== undefined) {
        const max = (d.limits as { maxUsers?: number })?.maxUsers;
        parts.push(max ? `user limit ${max}` : 'no user limit');
      }
      return {
        icon: CalendarClock,
        tone: 'bg-amber-50 text-amber-700',
        text: `Updated ${co}${parts.length ? `: ${parts.join(', ')}` : ''}`,
      };
    }
    case 'company.modules':
      return { icon: Puzzle, tone: 'bg-[#ede9fe] text-[#6d28d9] dark:bg-[#2e1065] dark:text-[#c4b5fd]', text: compact ? `Changed modules for ${co} (${Array.isArray(d.modules) ? d.modules.length : 0} enabled)` : `Modules for ${co}: ${mods(d.modules)}` };
    case 'company.logo':
      return { icon: ImageUp, tone: 'bg-[#cffafe] text-[#0e7490] dark:bg-[#083344] dark:text-[#67e8f9]', text: `Uploaded a new logo for ${co}` };
    case 'company.admin_create':
      return { icon: UserPlus, tone: 'bg-green-50 text-green-700', text: `Added an administrator to ${co}` };
    case 'company.admin_password_reset':
      return { icon: KeyRound, tone: 'bg-red-50 text-red-700', text: `Reset an administrator password at ${co}` };
    default:
      return { icon: PencilLine, tone: 'bg-slate-100 text-slate-600', text: `${e.action} · ${co}` };
  }
}

/** One row of the activity timeline. */
export function ActivityRow({ e, compact = false, last = false }: { e: PlatformActivity; compact?: boolean; last?: boolean }) {
  const { icon: Icon, tone, text } = describeActivity(e, compact);
  return (
    <li className="relative flex gap-3 pb-5">
      {!last && <span className="absolute top-10 bottom-0 left-[17px] w-px bg-slate-200" aria-hidden />}
      <span className={cx('z-[1] flex size-9 shrink-0 items-center justify-center rounded-xl', tone)}>
        <Icon className="size-[18px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="text-sm leading-snug">
          {e.companyId ? (
            <Link href={`/platform/companies/${e.companyId}`} className="hover:text-brand-700 hover:underline">
              {text}
            </Link>
          ) : (
            text
          )}
        </div>
        <div className="mt-0.5 text-xs text-slate-500" title={fullTime(e.at)}>
          {timeAgo(e.at)}
          {e.actorName && ` · by ${e.actorName}`}
          {!compact && e.ip && ` · ${e.ip}`}
        </div>
      </div>
    </li>
  );
}

export function LicenceBadge({ c }: { c: Pick<PlatformCompany, 'status' | 'licenceEnd'> }) {
  if (c.status === 'suspended') return <Badge tone="red">Suspended</Badge>;
  const days = licenceDaysLeft(c.licenceEnd);
  if (days === null) return <Badge tone="green">Active</Badge>;
  if (days < 0) return <Badge tone="red">Licence ended</Badge>;
  if (days <= 30) return <Badge tone="amber">{days === 0 ? 'Ends today' : `${days} days left`}</Badge>;
  return <Badge tone="green">Active</Badge>;
}

export function CompanyTile({ c, stats }: { c: PlatformCompany; stats?: { users: number; lastSignInAt: string | null } }) {
  const days = licenceDaysLeft(c.licenceEnd);
  const total = c.licenceStart && c.licenceEnd ? Math.max(1, (Date.parse(c.licenceEnd) - Date.parse(c.licenceStart)) / 86_400_000) : null;
  const used = total && days !== null ? Math.min(100, Math.max(0, ((total - days) / total) * 100)) : null;
  return (
    <Link
      href={`/platform/companies/${c.id}`}
      className="group flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-surface p-4 transition hover:-translate-y-0.5 hover:border-brand-600/40 hover:shadow-card"
    >
      <div className="flex items-start gap-3">
        <CompanyLogo name={c.name} logoUrl={c.logoUrl} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold group-hover:text-brand-700">{c.name}</div>
          <div className="font-mono text-xs text-slate-500">{c.code}</div>
        </div>
        <LicenceBadge c={c} />
      </div>
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div>
          <div className="text-slate-500">Users</div>
          <div className="font-semibold">
            {stats?.users ?? '–'}
            {c.limits.maxUsers ? <span className="font-normal text-slate-500"> / {c.limits.maxUsers}</span> : null}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Modules</div>
          <div className="font-semibold">{c.modules.length}</div>
        </div>
        <div>
          <div className="text-slate-500">Last sign-in</div>
          <div className="truncate font-semibold">{stats ? timeAgo(stats.lastSignInAt) : '–'}</div>
        </div>
      </div>
      <div>
        <div className="mb-1 flex justify-between text-[11px] text-slate-500">
          <span>Licence</span>
          <span>{c.licenceEnd ? `until ${new Date(`${c.licenceEnd}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}` : 'Open-ended'}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full ${days !== null && days < 0 ? 'bg-red-600' : days !== null && days <= 30 ? 'bg-amber-500' : 'bg-brand-600'}`}
            style={{ width: `${used ?? (c.licenceEnd ? 50 : 100)}%`, opacity: used === null && !c.licenceEnd ? 0.35 : 1 }}
          />
        </div>
      </div>
    </Link>
  );
}

