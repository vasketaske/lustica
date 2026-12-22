import { describe, expect, test } from 'vitest';
import en from '../../i18n/locales/en.json';
import sr from '../../i18n/locales/sr.json';
import { num } from '../../i18n/format';

type Tree = { [k: string]: string | Tree };
const flat = (o: Tree, p = ''): Record<string, string> =>
  Object.entries(o).reduce((acc, [k, v]) => (typeof v === 'string' ? { ...acc, [p + k]: v } : { ...acc, ...flat(v, `${p}${k}.`) }), {} as Record<string, string>);
const PLURAL = /_(zero|one|two|few|many|other)$/;
const base = (k: string) => k.replace(PLURAL, '');
const E = flat(en as Tree), S = flat(sr as Tree);

describe('locale files', () => {
  test('same keys in Serbian and English (plural forms normalised)', () => {
    const ek = new Set(Object.keys(E).map(base)), sk = new Set(Object.keys(S).map(base));
    expect([...ek].filter((k) => !sk.has(k))).toEqual([]);
    expect([...sk].filter((k) => !ek.has(k))).toEqual([]);
  });
  test('Serbian plurals define one, few and other', () => {
    const plural = [...new Set(Object.keys(S).filter((k) => PLURAL.test(k)).map(base))];
    for (const k of plural) for (const f of ['one', 'few', 'other']) expect(S[`${k}_${f}`], `${k}_${f}`).toBeTruthy();
  });
  test('no empty translations', () => {
    expect(Object.entries({ ...E }).filter(([, v]) => !v.trim())).toEqual([]);
    expect(Object.entries({ ...S }).filter(([, v]) => !v.trim())).toEqual([]);
  });
  test('interpolation variables match between languages', () => {
    const vars = (s: string) => [...s.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort().join(',');
    const bad = Object.keys(E).filter((k) => S[k] !== undefined && vars(E[k]) !== vars(S[k]));
    expect(bad).toEqual([]);
  });
  test('Serbian is Latin script (no Cyrillic) and uses proper diacritics', () => {
    expect(Object.values(S).filter((v) => /[Ѐ-ӿ]/.test(v))).toEqual([]);
    const all = Object.values(S).join(' ');
    for (const ch of ['č', 'ć', 'š', 'ž', 'đ']) expect(all.includes(ch), ch).toBe(true);
  });
  test('required terminology', () => {
    expect(S['elev.title']).toBe('Nadmorska visina');
    expect(S['panel.profile']).toBe('Visinski profil');
    expect(S['elev.gain']).toBe('Ukupan uspon');
    expect(S['elev.loss']).toBe('Ukupan spust');
    expect(S['terrain.title']).toBe('Analiza terena');
    expect(S['grad.distance']).toMatch(/^Dužina trase/);
    expect(S['routes.import']).toBe('Uvezi');
    expect(S['routes.exportAll']).toMatch(/^Izvezi/);
  });
});

describe('number formatting', () => {
  test('Serbian uses decimal comma and dot grouping', () => {
    expect(num(12345.67, 1, 'sr')).toBe('12.345,7');
    expect(num(12345.67, 1, 'en')).toBe('12,345.7');
  });
});
