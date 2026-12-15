'use client';
import type { Me } from '@seds/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';

interface Step {
  /** data-tour value of the element to point at. */
  target: string;
  title: string;
  body: string;
}

const STEPS: Step[] = [
  { target: 'nav-/dashboard', title: 'Dashboard', body: 'Your company at a glance: active projects, money received and spent, and what is due.' },
  { target: 'nav-/projects', title: 'Projects', body: 'Each site with its contract, payment stages, work done and progress. Site progress photos live here too.' },
  { target: 'nav-/quotations', title: 'Quotations', body: 'Make quotations and agreements from your Grey, Red and Finishes templates and print them as PDF.' },
  { target: 'nav-/receipts', title: 'Client payments', body: 'Record each payment from a client and give them a receipt. Balances update on their own.' },
  { target: 'nav-/reports', title: 'Reports', body: 'Cash book, project costs, balances and more, ready to download as PDF or Excel.' },
  { target: 'theme', title: 'Your colours', body: 'Switch between the Basic colours and your company colours here. The moon button turns on dark mode.' },
];

const visible = (el: Element | null | undefined): el is HTMLElement => !!el && (el as HTMLElement).offsetParent !== null;
/** The on-screen element for a step (the menu exists twice: desktop rail and phone drawer). */
const find = (target: string) => {
  const all = [...document.querySelectorAll(`[data-tour="${target}"]`)];
  return all.find(visible) ?? all[0] ?? null;
};

/**
 * Short guided tour of the main areas, pointing at menu items. Starts by itself
 * on a user's first visit to the dashboard, or from the welcome screen.
 */
export function Tour({ me, start, onEnd }: { me: Me; start: boolean; onEnd: () => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);

  useEffect(() => {
    if (!start) return;
    // Only steps for areas this user can open; on a phone the menu is hidden, so the cards show centred.
    const list = STEPS.filter((s) => document.querySelector(`[data-tour="${s.target}"]`));
    setSteps(list.length ? list : STEPS.slice(0, 1));
    setI(0);
    setOpen(true);
  }, [start]);

  const step = steps[i];
  const measure = useCallback(() => {
    if (!step) return setRect(null);
    const el = find(step.target);
    setRect(visible(el) ? el.getBoundingClientRect() : null);
  }, [step]);

  useLayoutEffect(() => {
    if (!open) return;
    const el = step ? find(step.target) : null;
    if (visible(el)) el.scrollIntoView({ block: 'nearest' });
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, step, measure]);

  const finish = useCallback(async () => {
    setOpen(false);
    onEnd();
    if (me.user.tourDone) return;
    try {
      qc.setQueryData(['me'], await api.auth.updatePrefs({ tourDone: true }));
    } catch {
      /* it shows again next time */
    }
  }, [me.user.tourDone, onEnd, qc]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && void finish();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, finish]);

  const pos = useMemo(() => {
    if (!rect) return { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' } as const;
    const width = 340;
    const right = rect.right + 16;
    if (right + width < window.innerWidth) return { left: right, top: Math.max(16, Math.min(rect.top - 20, window.innerHeight - 280)) };
    return { left: Math.max(16, Math.min(rect.left, window.innerWidth - width - 16)), top: Math.min(rect.bottom + 16, window.innerHeight - 280) };
  }, [rect]);

  if (!open || !step) return null;
  const last = i === steps.length - 1;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? (
        <div
          className="pointer-events-none fixed rounded-xl ring-4 ring-brand-500 transition-all duration-300"
          style={{ left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8, boxShadow: '0 0 0 9999px rgb(2 6 23 / 0.55)' }}
        />
      ) : (
        <div className="fixed inset-0 bg-[rgb(2_6_23/0.55)]" />
      )}
      <div className="fixed w-[340px] max-w-[calc(100vw-32px)] rounded-2xl bg-surface p-5 shadow-2xl" style={pos}>
        <div className="text-xs font-semibold tracking-wider text-brand-600 uppercase">
          Step {i + 1} of {steps.length}
        </div>
        <h2 id="tour-title" className="mt-1.5 text-lg font-bold">
          {step.title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">{step.body}</p>
        <div className="mt-4 flex gap-1.5" aria-hidden>
          {steps.map((s, k) => (
            <span key={s.target} className={`h-1.5 w-[18px] rounded-full ${k <= i ? 'bg-brand-600' : 'bg-slate-200'}`} />
          ))}
        </div>
        <div className="mt-4 flex items-center gap-2">
          <button onClick={() => void finish()} className="py-2 text-sm text-slate-500 hover:text-slate-800">
            Skip tour
          </button>
          {i > 0 && (
            <button onClick={() => setI(i - 1)} className="ml-auto rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold hover:bg-slate-50">
              Back
            </button>
          )}
          <button
            onClick={() => (last ? void finish() : setI(i + 1))}
            autoFocus
            className={`${i === 0 ? 'ml-auto ' : ''}rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700`}
          >
            {last ? 'Finish' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
