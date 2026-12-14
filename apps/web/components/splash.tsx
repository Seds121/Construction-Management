'use client';
import { Check, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';

const STEPS = ['Projects and sites', 'Quotations and agreements', 'Accounts, payments and ledger', 'Reports and site progress'];
const SHOWN = 'seds-splash-shown';

/** SEDS logo mark: a building on the brand tile. */
export function SedsMark({ size = 104 }: { size?: number }) {
  return (
    <span className="flex items-center justify-center bg-[#2563eb] text-white" style={{ width: size, height: size, borderRadius: size * 0.27 }}>
      <svg width={size * 0.54} height={size * 0.54} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-5h6v5M9 10h.01M12 10h.01M15 10h.01" />
      </svg>
    </span>
  );
}

/**
 * Branded loading screen with the SEDS logo while the app starts. It stays up
 * at least once per browser session long enough to be seen, then only while
 * data is still loading.
 */
export function Splash() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 350);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0b1220] text-white" role="status" aria-live="polite">
      <span className="animate-[splash-pulse_2s_ease-in-out_infinite]">
        <SedsMark />
      </span>
      <div className="mt-7 font-display text-4xl font-extrabold tracking-tight">SEDS</div>
      <div className="mt-1.5 text-lg text-white/70">Construction Management Software</div>
      <div className="mt-12 h-1.5 w-80 max-w-[80vw] overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-[#2563eb] transition-[width] duration-300" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
      </div>
      <ul className="mt-7 w-80 max-w-[80vw] space-y-3 text-sm">
        {STEPS.map((label, i) => (
          <li key={label} className={`flex items-center gap-2.5 ${i < step ? 'text-white/85' : i === step ? 'font-semibold text-white' : 'text-white/45'}`}>
            {i < step ? (
              <Check className="size-[18px] text-green-400" aria-hidden />
            ) : i === step ? (
              <Loader2 className="size-[18px] animate-spin text-[#60a5fa]" aria-hidden />
            ) : (
              <span className="mx-[3px] size-3 rounded-full border-2 border-white/40" aria-hidden />
            )}
            {label}
          </li>
        ))}
      </ul>
      <p className="absolute bottom-8 text-xs text-white/50">Powered by seds.pk · 051-8449970</p>
    </div>
  );
}

/** True while the splash should show: loading, or the first ~1.6 s of a browser session. */
export function useSplash(loading: boolean) {
  const [hold, setHold] = useState(true);
  useEffect(() => {
    let seen = false;
    try {
      seen = !!sessionStorage.getItem(SHOWN);
    } catch {
      seen = true;
    }
    if (seen) {
      setHold(false);
      return;
    }
    const t = setTimeout(() => {
      try {
        sessionStorage.setItem(SHOWN, '1');
      } catch {
        /* ignore */
      }
      setHold(false);
    }, 1600);
    return () => clearTimeout(t);
  }, []);
  return loading || hold;
}
