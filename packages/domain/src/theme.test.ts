import { describe, expect, it } from 'vitest';
import { BASIC_THEME, contrastRatio, effectiveTheme, extractPalette, readableOnWhiteText, resolveCompanyTheme } from './theme';

function image(colors: [string, number][]): number[] {
  const px: number[] = [];
  for (const [hex, n] of colors) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    for (let i = 0; i < n; i++) px.push(r!, g!, b!, 255);
  }
  return px;
}

describe('logo palette', () => {
  it('ignores white backgrounds and transparent pixels, colourful marks first', () => {
    const px = [...image([['#ffffff', 5000], ['#0f766e', 600], ['#f59e0b', 300], ['#111111', 700]]), 10, 200, 10, 0];
    const p = extractPalette(px);
    expect(p[0]).toBe('#0f766e');
    expect(p).toContain('#f59e0b');
    expect(p).not.toContain('#ffffff');
    expect(p.some((c) => c === '#0ac80a')).toBe(false);
  });

  it('leaves out blended edge colours', () => {
    const p = extractPalette(image([['#0f766e', 900], ['#f59e0b', 300], ['#b2d3d1', 10], ['#f9c162', 12]]));
    expect(p).toEqual(['#0f766e', '#f59e0b']);
  });

  it('returns nothing for a blank image', () => {
    expect(extractPalette(image([['#ffffff', 100]]))).toEqual([]);
  });
});

describe('company theme', () => {
  it('derives readable primary, deep sidebar and distinct accent from the logo', () => {
    const t = resolveCompanyTheme({ logoPalette: ['#0f766e', '#f59e0b'], brandColor: null, sidebarColor: null, accentColor: null })!;
    expect(t.primary).toBe('#0f766e');
    expect(contrastRatio(t.primary, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.sidebar, '#ffffff')).toBeGreaterThan(12);
    expect(t.accent).toBe('#f59e0b');
  });

  it('darkens a light logo colour until white text is readable', () => {
    const t = resolveCompanyTheme({ logoPalette: ['#facc15'], brandColor: null, sidebarColor: null, accentColor: null })!;
    expect(contrastRatio(t.primary, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(readableOnWhiteText('#2563eb')).toBe('#2563eb');
  });

  it('admin overrides win; nothing to go on gives null', () => {
    const t = resolveCompanyTheme({ logoPalette: ['#0f766e'], brandColor: '#be123c', sidebarColor: '#111111', accentColor: '#00AA00' })!;
    expect(t).toEqual({ primary: '#be123c', sidebar: '#111111', accent: '#00aa00' });
    expect(resolveCompanyTheme({ logoPalette: [], brandColor: null, sidebarColor: null, accentColor: null })).toBeNull();
  });

  it('user choice applies only when switching is allowed; no company theme falls back to basic', () => {
    const company = { primary: '#0f766e', sidebar: '#0c2523', accent: '#f59e0b' };
    expect(effectiveTheme({ company, companyDefault: 'company', userCanSwitch: true, userChoice: 'basic' }).mode).toBe('basic');
    expect(effectiveTheme({ company, companyDefault: 'company', userCanSwitch: false, userChoice: 'basic' }).mode).toBe('company');
    expect(effectiveTheme({ company: null, companyDefault: 'company', userCanSwitch: true, userChoice: null }).theme).toEqual(BASIC_THEME);
  });
});
