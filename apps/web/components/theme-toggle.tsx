'use client';
import { BASIC_THEME } from '@seds/domain';
import { Moon, Sun } from 'lucide-react';
import { type ColorMode, useColorTheme, useTheme } from '@/lib/theme';

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { mode, toggle } = useTheme();
  const label = mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button
      onClick={toggle}
      aria-label={label}
      title={label}
      className={`flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-surface text-slate-600 transition hover:text-slate-900 ${className}`}
    >
      {mode === 'dark' ? <Sun className="size-[18px]" aria-hidden /> : <Moon className="size-[18px]" aria-hidden />}
    </button>
  );
}

/** Basic (SEDS) or company colours; shown only when the company has a theme and allows switching. */
export function ColorThemeSwitch({ className = '' }: { className?: string }) {
  const { mode, canSwitch, company, setMode } = useColorTheme();
  if (!canSwitch || !company) return null;
  const opts: { value: ColorMode; label: string; dot: string }[] = [
    { value: 'basic', label: 'Basic', dot: BASIC_THEME.primary },
    { value: 'company', label: 'Company', dot: company.primary },
  ];
  return (
    <div role="radiogroup" aria-label="Colour theme" data-tour="theme" className={`flex rounded-xl bg-slate-200/70 p-1 text-sm ${className}`}>
      {opts.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={mode === o.value}
          onClick={() => setMode(o.value)}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${mode === o.value ? 'bg-surface font-semibold text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
        >
          <span className="size-2.5 rounded-full" style={{ background: o.dot }} aria-hidden />
          {o.label}
        </button>
      ))}
    </div>
  );
}
