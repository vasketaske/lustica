import { useTranslation } from 'react-i18next';
import { LANGUAGES, type Lang } from '../i18n';

/** Compact SR / EN picker for the language of a generated report (independent of the UI language). */
export default function ReportLangPicker({ value, onChange }: { value: Lang; onChange: (l: Lang) => void }) {
  const { t } = useTranslation();
  return (
    <div role="radiogroup" aria-label={t('export.reportLang')} title={t('export.reportLang')} className="flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
      {LANGUAGES.map((l) => (
        <button key={l.code} role="radio" aria-checked={value === l.code} onClick={() => onChange(l.code)}
          className={`h-6 rounded-[4px] px-1.5 text-[10.5px] font-semibold ${value === l.code ? 'bg-[var(--panel-3)] text-[var(--text)] shadow-[inset_0_0_0_1px_var(--border-strong)]' : 'text-[var(--muted)] hover:text-[var(--text)]'}`}>
          {l.short}
        </button>
      ))}
    </div>
  );
}
