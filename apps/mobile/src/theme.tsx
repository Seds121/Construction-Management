import type { CompanyProfile } from '@seds/contracts';
import { BASIC_THEME, type ColorTheme, effectiveTheme, type ThemeMode as ColorMode } from '@seds/domain';
import * as SecureStore from 'expo-secure-store';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';

export const DEFAULT_BRAND = BASIC_THEME.primary;
export type { ColorMode };

export interface Palette {
  dark: boolean;
  brand: string;
  /** Brand tint for selected chips and soft highlights. */
  brandSoft: string;
  text: string;
  muted: string;
  border: string;
  bg: string;
  card: string;
  soft: string;
  /** The header band behind the home screen: navy, or the company's sidebar colour. */
  rail: string;
  accent: string;
  danger: string;
  dangerSoft: string;
  green: string;
  amber: string;
  white: string;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Mixes a hex colour toward another (0 = a, 1 = b). */
function mix(a: string, b: string, t: number) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

export function palette(dark: boolean, theme: ColorTheme = BASIC_THEME): Palette {
  const brand = HEX.test(theme.primary) ? theme.primary : DEFAULT_BRAND;
  const rail = HEX.test(theme.sidebar) ? theme.sidebar : BASIC_THEME.sidebar;
  const accent = HEX.test(theme.accent) ? theme.accent : BASIC_THEME.accent;
  return dark
    ? {
        dark,
        brand,
        brandSoft: mix('#111827', brand, 0.22),
        text: '#e5e9f2',
        muted: '#94a3b8',
        border: '#1f2a3d',
        bg: '#0a0f1c',
        card: '#111827',
        soft: '#172033',
        rail,
        accent,
        danger: '#f87171',
        dangerSoft: 'rgba(248,113,113,0.14)',
        green: '#4ade80',
        amber: '#fbbf24',
        white: '#ffffff',
      }
    : {
        dark,
        brand,
        brandSoft: mix('#ffffff', brand, 0.1),
        text: '#0f172a',
        muted: '#5b6578',
        border: '#e6eaf2',
        bg: '#f5f7fb',
        card: '#ffffff',
        soft: '#f1f4f9',
        rail,
        accent,
        danger: '#dc2626',
        dangerSoft: '#fef2f2',
        green: '#15803d',
        amber: '#b45309',
        white: '#ffffff',
      };
}

const ThemeCtx = createContext<Palette>(palette(false));

interface ColorModeState {
  mode: ColorMode;
  /** The Basic / Company switch shows when the company has a theme and allows switching. */
  canSwitch: boolean;
  setMode: (m: ColorMode) => void;
}
const ColorModeCtx = createContext<ColorModeState>({ mode: 'basic', canSwitch: false, setMode: () => {} });
export const useColorMode = () => useContext(ColorModeCtx);

const choiceKey = (companyId: string) => `seds_color_theme_${companyId.replace(/[^A-Za-z0-9._-]/g, '')}`;

/**
 * Follows the phone's light/dark setting, and the company's colours when the
 * company theme is on. Each user's Basic / Company choice is kept on the phone.
 */
export function ThemeProvider({ company, children }: { company?: CompanyProfile | null; children: ReactNode }) {
  const scheme = useColorScheme();
  const companyId = company?.companyId ?? null;
  const [choice, setChoice] = useState<ColorMode | null>(null);
  useEffect(() => {
    setChoice(null);
    if (!companyId) return;
    SecureStore.getItemAsync(choiceKey(companyId))
      .then((v) => setChoice(v === 'basic' || v === 'company' ? v : null))
      .catch(() => undefined);
  }, [companyId]);

  const { mode, theme } = effectiveTheme({
    company: company?.companyTheme ?? null,
    companyDefault: company?.themeDefault ?? 'company',
    userCanSwitch: company?.themeUserSwitch ?? true,
    userChoice: choice,
  });
  const value = useMemo(() => palette(scheme === 'dark', theme), [scheme, theme.primary, theme.sidebar, theme.accent]); // eslint-disable-line react-hooks/exhaustive-deps
  const setMode = useCallback(
    (m: ColorMode) => {
      setChoice(m);
      if (companyId) SecureStore.setItemAsync(choiceKey(companyId), m).catch(() => undefined);
    },
    [companyId],
  );
  const canSwitch = !!company?.companyTheme && (company?.themeUserSwitch ?? true);
  return (
    <ColorModeCtx.Provider value={{ mode, canSwitch, setMode }}>
      <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>
    </ColorModeCtx.Provider>
  );
}

export const useColors = () => useContext(ThemeCtx);

/** Styles that depend on the theme, rebuilt only when the palette changes. */
export function useThemedStyles<T extends Parameters<typeof StyleSheet.create>[0]>(factory: (c: Palette) => T): Readonly<T> {
  const c = useColors();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => StyleSheet.create(factory(c)), [c]);
}

export const radius = { sm: 10, md: 14, lg: 18 };
export const shadow = {
  shadowColor: '#0f172a',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
};
