import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';

export const DEFAULT_BRAND = '#2563eb';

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
  /** The navy header band behind the home screen. */
  rail: string;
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

export function palette(dark: boolean, brandColor?: string | null): Palette {
  const brand = brandColor && HEX.test(brandColor) ? brandColor : DEFAULT_BRAND;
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
        rail: '#0b1220',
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
        rail: '#0b1220',
        danger: '#dc2626',
        dangerSoft: '#fef2f2',
        green: '#15803d',
        amber: '#b45309',
        white: '#ffffff',
      };
}

const ThemeCtx = createContext<Palette>(palette(false));

/** Follows the phone's light/dark setting and the company's brand colour. */
export function ThemeProvider({ brandColor, children }: { brandColor?: string | null; children: ReactNode }) {
  const scheme = useColorScheme();
  const value = useMemo(() => palette(scheme === 'dark', brandColor), [scheme, brandColor]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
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
