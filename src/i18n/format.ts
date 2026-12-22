// Locale-aware number formatting (Serbian: 1.234,5 · English: 1,234.5).
import i18n, { langInfo } from './index';

const cache = new Map<string, Intl.NumberFormat>();

export function num(v: number, digits = 0, lang: string = i18n.language): string {
  if (!isFinite(v)) return '—';
  const locale = langInfo(lang).locale;
  const key = `${locale}|${digits}`;
  let nf = cache.get(key);
  if (!nf) {
    nf = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    cache.set(key, nf);
  }
  // avoid "-0"
  const out = nf.format(Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v);
  return out;
}

export function dateTime(ts: number | Date, lang: string = i18n.language): string {
  return new Intl.DateTimeFormat(langInfo(lang).locale, { dateStyle: 'medium', timeStyle: 'short' }).format(ts);
}

/** Translate a message object from non-UI code, formatting numeric params for the language. */
export function tMsg(m: { key: string; params?: Record<string, number | string> }, lang: string = i18n.language): string {
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(m.params ?? {})) params[k] = typeof v === 'number' ? num(v, Number.isInteger(v) ? 0 : 1, lang) : v;
  return i18n.getFixedT(lang)(m.key, params);
}
