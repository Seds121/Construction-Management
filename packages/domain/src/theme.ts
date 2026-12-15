/**
 * Colour themes. "Basic" is the standard SEDS look; a company theme is worked
 * out from the colours in the company's logo, with admin overrides. Pure
 * functions, shared by the API (logo analysis, PDFs), web and mobile.
 */
export interface ColorTheme {
  /** Buttons, links, active menu items. Always readable with white text. */
  primary: string;
  /** Navigation rail / header band: a deep shade, white text on top. */
  sidebar: string;
  /** Highlights and badges. */
  accent: string;
}

export type ThemeMode = 'basic' | 'company';

export const BASIC_THEME: ColorTheme = { primary: '#2563eb', sidebar: '#0b1220', accent: '#f59e0b' };

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

/** Mixes a toward b (t = 0 gives a, 1 gives b). */
export function mixHex(a: string, b: string, t: number): string {
  const [x, y] = [toRgb(a), toRgb(b)];
  return toHex(x.map((v, i) => v + (y[i]! - v) * t) as Rgb);
}

function luminance(hex: string): number {
  const ch = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

/** WCAG contrast ratio between two colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Darkens a colour step by step until white text on it reaches the ratio. */
export function readableOnWhiteText(hex: string, ratio = 4.5): string {
  let c = hex.toLowerCase();
  for (let i = 0; i < 40 && contrastRatio(c, '#ffffff') < ratio; i++) c = mixHex(c, '#000000', 0.06);
  return c;
}

function hsl([r, g, b]: Rgb): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? ((G - B) / d + (G < B ? 6 : 0)) / 6 : max === G ? ((B - R) / d + 2) / 6 : ((R - G) / d + 4) / 6;
  return [h, s, l];
}

function fromHsl(h: number, s: number, l: number): string {
  if (s === 0) return toHex([l * 255, l * 255, l * 255]);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return toHex([f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255]);
}

/** A deep shade of a colour for the navigation rail. */
export function deepShade(hex: string): string {
  const [h, s] = hsl(toRgb(hex));
  return fromHsl(h, Math.min(s, 0.55), 0.11);
}

const saturation = (hex: string) => hsl(toRgb(hex))[1];
const distance = (a: string, b: string) => {
  const [x, y] = [toRgb(a), toRgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

/**
 * The main colours of an image, most prominent first (at most `max`).
 * `rgba` is raw pixel data, 4 bytes per pixel (a small thumbnail is enough).
 * Transparent and near-white pixels (logo backgrounds) are ignored; colourful
 * pixels count more than greys so a coloured mark beats black lettering, and
 * specks under 3% of the logo (blended edges) are left out.
 */
export function extractPalette(rgba: Uint8Array | number[], max = 5): string[] {
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const [r, g, b, a] = [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!, rgba[i + 3]!];
    if (a < 128) continue;
    if (r > 236 && g > 236 && b > 236) continue;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
    e.r += r;
    e.g += g;
    e.b += b;
    e.n += 1;
    buckets.set(key, e);
  }
  // Edge pixels (anti-aliasing) make many tiny blended colours: ignore any under 3% of the logo.
  const total = [...buckets.values()].reduce((n, e) => n + e.n, 0);
  const scored = [...buckets.values()]
    .filter((e) => e.n >= total * 0.03)
    .map((e) => {
      const hex = toHex([e.r / e.n, e.g / e.n, e.b / e.n]);
      return { hex, score: e.n * (0.25 + saturation(hex)) };
    })
    .sort((a, b) => b.score - a.score);
  const picked: string[] = [];
  for (const c of scored) {
    if (picked.length >= max) break;
    if (picked.every((p) => distance(p, c.hex) > 64)) picked.push(c.hex);
  }
  return picked;
}

export interface CompanyThemeInput {
  logoPalette: string[];
  /** Admin's main colour; null = pick from the logo. */
  brandColor: string | null;
  sidebarColor: string | null;
  accentColor: string | null;
}

/** The company theme, or null when the company has neither a logo palette nor a chosen colour. */
export function resolveCompanyTheme(input: CompanyThemeInput): ColorTheme | null {
  const palette = input.logoPalette.filter(isHex);
  const logoMain = palette.find((c) => saturation(c) > 0.25) ?? palette[0];
  const source = isHex(input.brandColor) ? input.brandColor : logoMain;
  if (!source) return null;
  const primary = readableOnWhiteText(source);
  const sidebar = isHex(input.sidebarColor) ? input.sidebarColor.toLowerCase() : deepShade(primary);
  const accent = isHex(input.accentColor)
    ? input.accentColor.toLowerCase()
    : (palette.find((c) => c !== logoMain && distance(c, logoMain!) > 90 && distance(c, source) > 90 && saturation(c) > 0.25) ?? BASIC_THEME.accent);
  return { primary, sidebar, accent };
}

/** The theme a user sees: their own choice when the company allows switching, else the company default. */
export function effectiveTheme(opts: {
  company: ColorTheme | null;
  companyDefault: ThemeMode;
  userCanSwitch: boolean;
  userChoice: ThemeMode | null;
}): { mode: ThemeMode; theme: ColorTheme } {
  const wanted = opts.userCanSwitch && opts.userChoice ? opts.userChoice : opts.companyDefault;
  if (wanted === 'company' && opts.company) return { mode: 'company', theme: opts.company };
  return { mode: 'basic', theme: BASIC_THEME };
}
