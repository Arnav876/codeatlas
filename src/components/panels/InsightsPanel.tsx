import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Compass, ShieldAlert, Shapes } from 'lucide-react';
import type { CodeGraph } from '../../engine/types';
import { changeImpact, domainGroups, guidedTour } from '../../engine/insights';

/**
 * Guided tour + change-impact + domain view. All derived locally from the
 * parsed graph — instant, private, zero model tokens.
 */
export function InsightsPanel({
  graph,
  onSelectNode,
  onJumpToSource,
}: {
  graph: CodeGraph;
  onSelectNode: (id: string) => void;
  onJumpToSource: (file: string, line?: number) => void;
}) {
  const tour = useMemo(() => guidedTour(graph), [graph]);
  const domains = useMemo(() => domainGroups(graph), [graph]);
  const [step, setStep] = useState(0);
  const [impactTarget, setImpactTarget] = useState<string>(graph.modules[0]?.id ?? '');
  const [view, setView] = useState<'tour' | 'impact' | 'domains'>('tour');

  const current = tour[Math.min(step, tour.length - 1)];
  const impact = useMemo(
    () => (impactTarget ? changeImpact(graph, impactTarget) : null),
    [graph, impactTarget]
  );

  const goStep = (next: number) => {
    const clamped = Math.min(tour.length - 1, Math.max(0, next));
    setStep(clamped);
    const focus = tour[clamped]?.focusId;
    if (focus) onSelectNode(focus);
  };

  return (
    <section className="border-t border-indigo-400/15 bg-[#17130f] px-4 py-8 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-white">
            Understand this codebase
          </h2>
          <div className="flex gap-1 rounded-xl border border-indigo-400/20 bg-[#120f0c] p-1" role="tablist" aria-label="Insight views">
            {(
              [
                ['tour', Compass, 'Guided tour'],
                ['impact', ShieldAlert, 'Change impact'],
                ['domains', Shapes, 'Domain view'],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={view === id}
                onClick={() => setView(id)}
                className={`flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  view === id ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
        </div>

        {view === 'tour' && current && (
          <div className="rounded-2xl border border-indigo-400/20 bg-[#171410]/85 p-6">
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-cyan-300">
                Step {Math.min(step, tour.length - 1) + 1} / {tour.length}
              </span>
              <div className="flex gap-1" aria-hidden="true">
                {tour.map((_, i) => (
                  <span
                    key={i}
                    className={`h-1.5 rounded-full transition-all ${i === step ? 'w-6 bg-cyan-300' : 'w-1.5 bg-slate-700'}`}
                  />
                ))}
              </div>
            </div>
            <h3 className="mt-3 font-display text-xl font-bold text-white">{current.title}</h3>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">{current.body}</p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                onClick={() => goStep(step - 1)}
                disabled={step === 0}
                className="flex min-h-11 items-center gap-1 rounded-lg border border-indigo-400/25 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition enabled:hover:bg-white/10 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" /> Previous
              </button>
              <button
                onClick={() => goStep(step + 1)}
                disabled={step >= tour.length - 1}
                className="flex min-h-11 items-center gap-1 rounded-lg bg-indigo-500 px-3 py-2 text-xs font-semibold text-white transition enabled:hover:bg-indigo-400 disabled:opacity-40 cursor-pointer"
              >
                Next <ChevronRight className="h-4 w-4" />
              </button>
              {current.file && (
                <button
                  onClick={() => onJumpToSource(current.file!, current.line)}
                  className="min-h-11 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-2 font-mono text-xs text-cyan-200 transition hover:bg-cyan-500/20 cursor-pointer"
                >
                  {current.file}
                  {current.line ? `:${current.line}` : ''}
                </button>
              )}
            </div>
          </div>
        )}

        {view === 'impact' && (
          <div className="rounded-2xl border border-indigo-400/20 bg-[#171410]/85 p-6 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor="impact-target" className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                If I change…
              </label>
              <select
                id="impact-target"
                value={impactTarget}
                onChange={(e) => setImpactTarget(e.target.value)}
                className="min-h-11 rounded-lg border border-indigo-400/25 bg-[#120f0c] px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                {graph.modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.file})
                  </option>
                ))}
              </select>
              {impact && (
                <span
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wider ${
                    impact.risk === 'high'
                      ? 'bg-[#da7e62]/15 text-[#e0927b]'
                      : impact.risk === 'medium'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {impact.risk} risk · {impact.affected.length} dependents
                </span>
              )}
            </div>
            {impact && (
              <>
                <p className="text-sm text-slate-300">{impact.note}</p>
                {impact.affected.length > 0 && (
                  <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {impact.affected.slice(0, 24).map((a) => (
                      <li key={a.id}>
                        <button
                          onClick={() => (a.file ? onJumpToSource(a.file, a.line) : onSelectNode(a.id))}
                          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-indigo-400/15 bg-[#12100e] px-3 py-2 text-left text-xs text-slate-200 transition hover:border-cyan-400/40 cursor-pointer"
                        >
                          <span className="truncate font-mono">{a.label}</span>
                          <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                            {a.depth} hop{a.depth === 1 ? '' : 's'}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}

        {view === 'domains' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {domains.map((group) => (
              <div key={group.domain} className="rounded-2xl border border-indigo-400/20 bg-[#171410]/85 p-5">
                <h3 className="font-display text-sm font-semibold text-white">{group.domain}</h3>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {group.modules.length} module{group.modules.length === 1 ? '' : 's'} · plain-language grouping by name and layer
                </p>
                <ul className="mt-3 space-y-1.5">
                  {group.modules.map((m) => (
                    <li key={m.id}>
                      <button
                        onClick={() => onSelectNode(m.id)}
                        className="flex min-h-11 w-full items-center justify-between rounded-lg border border-indigo-400/10 bg-[#12100e] px-3 py-2 text-left text-xs text-slate-200 transition hover:border-cyan-400/40 cursor-pointer"
                      >
                        <span className="truncate">{m.name}</span>
                        <span className="ml-2 shrink-0 font-mono text-[10px] uppercase text-slate-500">{m.layer}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
