'use client';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/lib/theme';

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
