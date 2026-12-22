import { useTranslation } from 'react-i18next';
import { useStore } from '../store';
import { useTrainResults, type PhaseResult } from '../lib/hooks';
import { PHASES, type PhaseId } from '../lib/roadtrain';
import { fmtDist, fmtDuration, fmtNum, fmtPct } from '../lib/geo';

const VCOLOR = { ok: 'var(--good)', conditional: 'var(--warn)', unsuitable: 'var(--bad)' } as const;

function metrics(r: PhaseResult) {
  const ta = r.ta;
  if (!ta || !r.a) return null;
  const violations = ta.issues.filter((x) => x.kind === 'grade' || x.kind === 'radius' || x.kind === 'width').length;
  const hairpins = ta.issues.filter((x) => x.kind === 'hairpin').length;
  const climb = ta.isLoop ? r.a.gain : r.a.gain + r.a.loss;
  const served = r.stops.filter((s) => s.kind === 'station' && s.lngLat).length;
  return { ta, violations, hairpins, climb, served, maxG: Math.max(ta.maxUp, -ta.maxDown) };
}

/** Lexicographic, geometry-only preference between Phase 3 options. Returns null when undecided. */
export function preferPhase3(a: ReturnType<typeof metrics>, b: ReturnType<typeof metrics>): 'p3a' | 'p3b' | 'tie' | null {
  if (!a || !b) return null;
  const keys: [number, number, number][] = [
    [a.violations, b.violations, 0.5], [a.hairpins, b.hairpins, 0.5], [a.maxG, b.maxG, 1], [a.climb, b.climb, 10], [-a.served, -b.served, 0.5],
  ];
  for (const [x, y, tol] of keys) { if (x < y - tol) return 'p3a'; if (y < x - tol) return 'p3b'; }
  return 'tie';
}

export default function NetworkPanel() {
  const { t } = useTranslation();
  const results = useTrainResults();
  const set = useStore((s) => s.set);
  const rows = PHASES.map((p) => ({ id: p.id, color: p.color, r: results.get(p.id)!, m: metrics(results.get(p.id)!) }));
  const traced = rows.filter((x) => x.m && (x.id === 'p1' || x.id === 'p2' || x.id === 'p3a' || x.id === 'p3b'));
  const pref = preferPhase3(rows[2].m, rows[3].m);
  const th = 'px-2 py-1.5 text-right font-medium text-[var(--muted)] whitespace-nowrap';
  const td = 'px-2 py-1 text-right whitespace-nowrap';
  const nameCell = (id: PhaseId) => t(`train.phaseShort.${id}`);
  return (
    <div className="flex min-h-0 flex-1 gap-3 overflow-hidden" data-testid="network-panel">
      <div className="min-w-0 flex-[3] overflow-auto rounded-md border border-[var(--border)]">
        <table className="num w-full text-[11.5px]">
          <thead className="sticky top-0 bg-[var(--panel-2)]"><tr>
            <th className="px-2 py-1.5 text-left font-medium text-[var(--muted)]">{t('train.network.phase')}</th>
            <th className={th}>{t('train.network.stations')}</th><th className={th}>{t('train.feas.oneWay')}</th><th className={th}>{t('train.feas.roundTrip')}</th>
            <th className={th}>{t('train.network.climb')}</th><th className={th}>{t('compare.maxUp')} / {t('compare.maxDown')}</th><th className={th}>{t('train.feas.minRadius')}</th>
            <th className={th}>{t('train.network.violations')}</th><th className={th}>{t('train.feas.roundTime')}</th><th className={th}>{t('train.feas.paxDay')}</th><th className={th}>{t('train.network.verdict')}</th>
          </tr></thead>
          <tbody>
            {rows.map(({ id, color, r, m }) => (
              <tr key={id} className="cursor-pointer border-t border-[var(--border)] hover:bg-[var(--panel-2)]" onClick={() => r.route && set({ activeId: r.route.id })}>
                <td className="px-2 py-1 text-left"><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: color }} />{nameCell(id)}</td>
                <td className={td}>{r.stops.filter((s) => s.kind === 'station' && s.lngLat).length}/{r.stops.filter((s) => s.kind === 'station').length}</td>
                {m ? (<>
                  <td className={td}>{fmtDist(m.ta.oneWay)}</td><td className={td}>{fmtDist(m.ta.roundTrip)}</td><td className={td}>{fmtNum(m.climb)} m</td>
                  <td className={td}>{fmtPct(m.ta.maxUp, 0)} / {fmtPct(m.ta.maxDown, 0)}</td><td className={td}>{isFinite(m.ta.minRadius.r) ? `${fmtNum(m.ta.minRadius.r, 1)} m` : '∞'}</td>
                  <td className={td} style={{ color: m.violations ? 'var(--bad)' : undefined }}>{m.violations}{m.hairpins ? ` (+${m.hairpins})` : ''}</td>
                  <td className={td}>{fmtDuration(m.ta.roundTripS / 3600)}</td><td className={td}>{fmtNum(m.ta.paxPerDay)}</td>
                  <td className={td} style={{ color: VCOLOR[m.ta.verdict] }}>{t(`train.feas.verdict.${m.ta.verdict}`)}</td>
                </>) : <td className="px-2 py-1 text-left text-[var(--faint)]" colSpan={9}>{t('train.network.notTraced')}</td>}
              </tr>
            ))}
            {traced.length > 0 && (
              <tr className="border-t-2 border-[var(--border-strong)] font-semibold">
                <td className="px-2 py-1 text-left">{t('train.network.total')}</td><td className={td} />
                <td className={td}>{fmtDist(traced.reduce((s, x) => s + x.m!.ta.oneWay, 0))}</td>
                <td className={td}>{fmtDist(traced.reduce((s, x) => s + x.m!.ta.roundTrip, 0))}</td>
                <td className={td}>{fmtNum(traced.reduce((s, x) => s + x.m!.climb, 0))} m</td><td className={td} colSpan={4} />
                <td className={td}>{fmtNum(traced.reduce((s, x) => s + x.m!.ta.paxPerDay, 0))}</td><td className={td} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="w-[min(36%,380px)] shrink-0 overflow-auto rounded-md border border-[var(--border)] p-2.5">
        <div className="text-[12px] font-semibold">{t('train.network.compareTitle')}</div>
        <div className="mt-1.5 text-[12px]" data-testid="phase3-pref">
          {pref == null ? <span className="text-[var(--faint)]">{t('train.network.preferNone')}</span>
            : pref === 'tie' ? <span>{t('train.network.preferTie')}</span>
            : <span className="font-semibold text-[var(--accent)]">{t('train.network.prefer', { name: t(`train.phase.${pref}`) })}</span>}
        </div>
        <p className="mt-1.5 text-[10.5px] leading-relaxed text-[var(--faint)]">{t('train.network.basis')}</p>
      </div>
    </div>
  );
}
