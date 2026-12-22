import { Languages } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LANGUAGES, setLanguage, type Lang } from '../i18n';

/** Header language selector (SR / EN). The choice is stored and overrides browser detection. */
export default function LanguageSwitcher() {
  const { t, i18n } = useTranslation();
  const current = i18n.language as Lang;
  return (
    <div role="radiogroup" aria-label={t('lang.label')} title={t('lang.label')} className="flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
      <Languages size={13} className="mx-1 text-[var(--faint)]" aria-hidden />
      {LANGUAGES.map((l) => (
        <button key={l.code} role="radio" aria-checked={current === l.code} lang={l.htmlLang}
          title={t('lang.switchTo', { name: l.name })} onClick={() => setLanguage(l.code)}
          className={`h-6 rounded-[5px] px-2 text-[11px] font-semibold tracking-wide transition-colors ${current === l.code ? 'bg-[var(--accent-2)] text-white' : 'text-[var(--muted)] hover:text-[var(--text)]'}`}>
          {l.short}
        </button>
      ))}
    </div>
  );
}
