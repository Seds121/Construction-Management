'use client';
import type { CompanyProfile } from '@seds/contracts';
import { BASIC_THEME, type ColorTheme, effectiveTheme, type ThemeMode as ColorMode } from '@seds/domain';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';
export type { ColorMode };
const KEY = 'seds-theme';
/** Last colours applied, so the next page load paints them before React starts. */
const COLORS_KEY = 'seds-theme-colors';
const choiceKey = (companyId: string) => `seds-color-theme:${companyId}`;

/** Runs before first paint so a dark-mode user never sees a white flash, and company colours show at once. */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem('${KEY}');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark');var c=JSON.parse(localStorage.getItem('${COLORS_KEY}')||'null');if(c&&/^#[0-9a-f]{6}$/i.test(c.primary)&&/^#[0-9a-f]{6}$/i.test(c.sidebar)){var s=document.documentElement.style;s.setProperty('--brand',c.primary);s.setProperty('--rail',c.sidebar);if(/^#[0-9a-f]{6}$/i.test(c.accent))s.setProperty('--accent',c.accent)}}catch(e){}})()`;

const ThemeContext = createContext<{ mode: ThemeMode; toggle: () => void }>({ mode: 'light', toggle: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>('light');
  useEffect(() => setMode(document.documentElement.classList.contains('dark') ? 'dark' : 'light'), []);
  const toggle = useCallback(() => {
    setMode((m) => {
      const next = m === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* private mode: the choice lasts for this page only */
      }
      return next;
    });
  }, []);
  return <ThemeContext.Provider value={{ mode, toggle }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

function applyColors(t: ColorTheme) {
  const s = document.documentElement.style;
  s.setProperty('--brand', t.primary);
  s.setProperty('--rail', t.sidebar);
  s.setProperty('--accent', t.accent);
  try {
    localStorage.setItem(COLORS_KEY, JSON.stringify(t));
  } catch {
    /* ignore */
  }
}

function readChoice(companyId: string): ColorMode | null {
  try {
    const v = localStorage.getItem(choiceKey(companyId));
    return v === 'basic' || v === 'company' ? v : null;
  } catch {
    return null;
  }
}

export interface ColorThemeState {
  /** What the user sees now. */
  mode: ColorMode;
  theme: ColorTheme;
  /** The switch shows when the company has a theme and allows switching. */
  canSwitch: boolean;
  /** The company's own colours, when it has them. */
  company: ColorTheme | null;
  setMode: (m: ColorMode) => void;
}

const ColorThemeContext = createContext<ColorThemeState>({ mode: 'basic', theme: BASIC_THEME, canSwitch: false, company: null, setMode: () => {} });
export const useColorTheme = () => useContext(ColorThemeContext);

/**
 * Basic (SEDS) or company colours for the signed-in company, applied to the
 * whole app through CSS variables. Each user's choice is kept on this device.
 */
export function ColorThemeProvider({ company, children }: { company: CompanyProfile | null | undefined; children: ReactNode }) {
  const companyId = company?.companyId ?? null;
  const [choice, setChoice] = useState<ColorMode | null>(null);
  useEffect(() => setChoice(companyId ? readChoice(companyId) : null), [companyId]);

  const canSwitch = !!company?.companyTheme && (company?.themeUserSwitch ?? true);
  const { mode, theme } = effectiveTheme({
    company: company?.companyTheme ?? null,
    companyDefault: company?.themeDefault ?? 'company',
    userCanSwitch: company?.themeUserSwitch ?? true,
    userChoice: choice,
  });

  useEffect(() => {
    if (company) applyColors(theme);
  }, [company, theme.primary, theme.sidebar, theme.accent]); // eslint-disable-line react-hooks/exhaustive-deps

  const setMode = useCallback(
    (m: ColorMode) => {
      setChoice(m);
      if (!companyId) return;
      try {
        localStorage.setItem(choiceKey(companyId), m);
      } catch {
        /* the choice lasts for this page only */
      }
    },
    [companyId],
  );

  return <ColorThemeContext.Provider value={{ mode, theme, canSwitch, company: company?.companyTheme ?? null, setMode }}>{children}</ColorThemeContext.Provider>;
}

/** Back to SEDS colours (after signing out). */
export function clearCompanyColors() {
  const s = document.documentElement.style;
  for (const v of ['--brand', '--rail', '--accent']) s.removeProperty(v);
  try {
    localStorage.removeItem(COLORS_KEY);
  } catch {
    /* ignore */
  }
}
