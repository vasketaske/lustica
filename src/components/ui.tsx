import { useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';

export function Section({ title, icon, children, defaultOpen = true, right }: { title: string; icon?: ReactNode; children: ReactNode; defaultOpen?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-[var(--border)]">
      <div className="flex items-center gap-2 px-3.5 py-2.5 select-none">
        <button onClick={() => setOpen(!open)} className="flex flex-1 items-center gap-2 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)] hover:text-[var(--text)]">
          <span className="text-[var(--faint)]">{icon}</span>
          <span className="flex-1">{title}</span>
          <ChevronDown size={14} className={`transition-transform ${open ? '' : '-rotate-90'}`} />
        </button>
        {right}
      </div>
      {open && <div className="px-3.5 pb-3.5">{children}</div>}
    </section>
  );
}

export function Btn({ children, variant = 'default', size = 'md', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'ghost' | 'danger'; size?: 'sm' | 'md' }) {
  const v = {
    default: 'bg-[var(--panel-3)] border-[var(--border-strong)] hover:bg-[#222c3b] text-[var(--text)]',
    primary: 'bg-[var(--accent-2)] border-[var(--accent)] hover:bg-[var(--accent)] text-white',
    ghost: 'bg-transparent border-transparent hover:bg-[var(--panel-3)] text-[var(--muted)] hover:text-[var(--text)]',
    danger: 'bg-transparent border-[var(--border-strong)] hover:bg-[#3a1820] hover:border-[var(--bad)] text-[var(--bad)]',
  }[variant];
  const s = size === 'sm' ? 'h-7 px-2 text-[11px] gap-1' : 'h-8 px-2.5 text-xs gap-1.5';
  return (
    <button {...p} className={`inline-flex items-center justify-center rounded-md border font-medium transition-colors disabled:opacity-40 disabled:pointer-events-none ${v} ${s} ${className}`}>
      {children}
    </button>
  );
}

export function IconBtn({ children, active, title, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button title={title} aria-label={title} aria-pressed={active} {...p}
      className={`grid h-8 w-8 place-items-center rounded-md transition-colors disabled:opacity-35 disabled:pointer-events-none ${active ? 'bg-[var(--accent-2)] text-white' : 'text-[var(--muted)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]'} ${className}`}>
      {children}
    </button>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2 py-1.5" title={hint}>
      <span className="text-[12.5px] text-[var(--text)]">{label}</span>
      <button role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={`relative h-[18px] w-[32px] shrink-0 rounded-full transition-colors ${checked ? 'bg-[var(--accent-2)]' : 'bg-[#2a3444]'}`}>
        <span className={`absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white transition-all ${checked ? 'left-[16px]' : 'left-[2px]'}`} />
      </button>
    </label>
  );
}

export function Seg<T extends string>({ value, options, onChange, size = 'md' }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; size?: 'sm' | 'md' }) {
  return (
    <div className="flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
      {options.map((o) => (
        <button key={o.value} title={o.title} onClick={() => onChange(o.value)}
          className={`flex flex-1 items-center justify-center gap-1 rounded-[5px] font-medium transition-colors ${size === 'sm' ? 'h-6 px-1.5 text-[11px]' : 'h-7 px-2 text-xs'} ${value === o.value ? 'bg-[var(--panel-3)] text-[var(--text)] shadow-[inset_0_0_0_1px_var(--border-strong)]' : 'text-[var(--muted)] hover:text-[var(--text)]'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <label className="block py-1">
      <div className="mb-1 flex justify-between text-[11.5px]"><span className="text-[var(--muted)]">{label}</span><span className="num text-[var(--text)]">{format ? format(value) : value}</span></div>
      <input type="range" className="w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
    </label>
  );
}

export function Stat({ label, value, sub, tone, title }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'up' | 'down' | 'accent'; title?: string }) {
  const c = tone === 'up' ? 'text-[var(--up)]' : tone === 'down' ? 'text-[var(--down)]' : tone === 'accent' ? 'text-[var(--accent)]' : 'text-[var(--text)]';
  return (
    <div className="min-w-0 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-2" title={title}>
      <div className="truncate text-[10.5px] uppercase tracking-wider text-[var(--muted)]">{label}</div>
      <div className={`num mt-0.5 truncate text-[15px] font-semibold ${c}`}>{value}</div>
      {sub != null && <div className="num truncate text-[10.5px] text-[var(--faint)]">{sub}</div>}
    </div>
  );
}

export function Row({ k, v, title }: { k: ReactNode; v: ReactNode; title?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-[3px] text-[12px]" title={title}>
      <span className="text-[var(--muted)]">{k}</span>
      <span className="num text-right text-[var(--text)]">{v}</span>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-md border border-dashed border-[var(--border-strong)] px-3 py-4 text-center text-[12px] leading-relaxed text-[var(--muted)]">{children}</div>;
}
