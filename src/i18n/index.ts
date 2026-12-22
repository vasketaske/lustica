// Centralised internationalisation (i18next + react-i18next).
// To add a language: create locales/<code>.json with the same keys, then add it to LANGUAGES.
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import sr from './locales/sr.json';

export const LANGUAGES = [
  { code: 'sr', short: 'SR', name: 'Srpski', locale: 'sr-Latn-RS', htmlLang: 'sr-Latn' },
  { code: 'en', short: 'EN', name: 'English', locale: 'en-GB', htmlLang: 'en' },
] as const;
export type Lang = (typeof LANGUAGES)[number]['code'];

const STORAGE_KEY = 'lustica.lang';
/** Browser language tags treated as Serbian: Serbian (sr, sr-Latn, sr-ME…), Serbo-Croatian (sh) and Montenegrin (cnr). */
const SERBIAN_TAGS = ['sr', 'sh', 'cnr'];

export function isLang(v: unknown): v is Lang {
  return LANGUAGES.some((l) => l.code === v);
}

/** Stored manual choice wins; otherwise Serbian for Serbian-language browsers, else English. */
export function detectLanguage(): Lang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLang(stored)) return stored;
  } catch { /* storage unavailable */ }
  const prefs = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  for (const tag of prefs) {
    const base = (tag || '').toLowerCase().split('-')[0];
    if (SERBIAN_TAGS.includes(base)) return 'sr';
  }
  return 'en';
}

export const langInfo = (lang: string = i18n.language) => LANGUAGES.find((l) => l.code === lang) ?? LANGUAGES[1];

function applyDocumentLanguage(lang: string) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = langInfo(lang).htmlLang;
  document.title = i18n.t('app.title');
}

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, sr: { translation: sr } },
  lng: detectLanguage(),
  fallbackLng: 'en',
  supportedLngs: LANGUAGES.map((l) => l.code),
  interpolation: { escapeValue: false },
  returnNull: false,
});
applyDocumentLanguage(i18n.language);

i18n.on('languageChanged', (lang) => {
  applyDocumentLanguage(lang);
});

/** Manually select a language; persisted between sessions. */
export function setLanguage(lang: Lang) {
  try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* storage unavailable */ }
  void i18n.changeLanguage(lang);
}

export default i18n;
