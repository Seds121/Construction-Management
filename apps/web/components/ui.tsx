'use client';
import type { LucideIcon } from 'lucide-react';
import { Inbox, Loader2 } from 'lucide-react';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Button({ variant = 'primary', className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' }) {
  return (
    <button
      {...props}
      className={cx(
        'inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'bg-brand-600 text-white shadow-sm shadow-brand-600/25 hover:brightness-110',
        variant === 'secondary' && 'border border-slate-200 bg-surface text-slate-800 hover:bg-slate-50',
        variant === 'danger' && 'bg-[#dc2626] text-white hover:bg-[#b91c1c]',
        className,
      )}
    />
  );
}

export function Field({ label, error, hint, children }: { label: string; error?: string[] | string; hint?: string; children: ReactNode }) {
  const msg = Array.isArray(error) ? error[0] : error;
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-semibold text-slate-700">{label}</span>
      {children}
      {hint && !msg && <span className="block text-xs text-slate-500">{hint}</span>}
      {msg && <span className="block text-xs font-medium text-red-600">{msg}</span>}
    </label>
  );
}

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-surface px-3.5 py-2.5 text-sm text-slate-900 shadow-xs transition placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-4 focus:ring-brand-600/15';

export const Input = (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} className={cx(inputClass, props.className)} />;
export const Textarea = (props: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} className={cx(inputClass, props.className)} />;
/** Native select; the `select-chevron` class (globals.css) swaps the platform arrow for one that matches the inputs. */
export const Select = (props: SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} className={cx(inputClass, 'select-chevron', props.className)} />;

export function Card({ title, actions, children, className }: { title?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-2xl border border-slate-200 bg-surface p-5 shadow-card md:p-6', className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-base font-bold tracking-tight">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Alert({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'success' | 'info' }) {
  return (
    <div
      className={cx(
        'rounded-xl border px-4 py-3 text-sm',
        tone === 'error' && 'border-red-100 bg-red-50 text-red-700',
        tone === 'success' && 'border-green-100 bg-green-50 text-green-700',
        tone === 'info' && 'border-brand-100 bg-brand-50 text-brand-700',
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight md:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: 'slate' | 'green' | 'red' | 'amber' }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize',
        tone === 'slate' && 'bg-slate-100 text-slate-700',
        tone === 'green' && 'bg-green-100 text-green-800',
        tone === 'red' && 'bg-red-100 text-red-800',
        tone === 'amber' && 'bg-amber-100 text-amber-800',
      )}
    >
      {children}
    </span>
  );
}

export function Spinner() {
  return (
    <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500">
      <Loader2 className="size-4 animate-spin" aria-hidden />
      Loading…
    </div>
  );
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full text-left text-sm [&_td]:px-4 [&_td]:py-3 [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-slate-50">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-4 py-2.5 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
      {empty && (
        <div className="flex flex-col items-center gap-2 border-t border-slate-100 px-5 py-10 text-center text-sm text-slate-500">
          <Inbox className="size-8 text-slate-300" aria-hidden />
          {empty}
        </div>
      )}
    </div>
  );
}

const STAT_TONE = {
  brand: 'bg-brand-50 text-brand-600',
  green: 'bg-green-50 text-green-700',
  red: 'bg-red-50 text-red-700',
  amber: 'bg-amber-50 text-amber-700',
};

export function Stat({ label, value, tone, icon: Icon, hint }: { label: string; value: ReactNode; tone?: 'green' | 'red' | 'amber'; icon?: LucideIcon; hint?: ReactNode }) {
  return (
    <div className="flex h-full flex-col gap-2 rounded-2xl border border-slate-200 bg-surface p-4 shadow-card transition hover:border-brand-600/40">
      <div className="flex items-start justify-between gap-2">
        <div className="text-[13px] font-medium text-slate-500">{label}</div>
        {Icon && (
          <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-xl', STAT_TONE[tone ?? 'brand'])}>
            <Icon className="size-[18px]" aria-hidden />
          </span>
        )}
      </div>
      <div className={cx('font-display text-xl font-extrabold tracking-tight md:text-2xl', tone === 'green' && 'text-green-700', tone === 'red' && 'text-red-700', tone === 'amber' && 'text-amber-700')}>
        {value}
      </div>
      {hint && <div className="text-xs text-slate-500">{hint}</div>}
    </div>
  );
}
