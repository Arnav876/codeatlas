import { useEffect } from 'react';
import { X, Cpu, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { LANGUAGE_ADAPTERS } from '../../engine/analyzer';
import type { CodeGraph } from '../../engine/types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  graph: CodeGraph;
}

export function SettingsModal({ open, onClose, graph }: SettingsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cm-modal-panel w-full max-w-2xl rounded-2xl border overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--cm-rim-light)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-5 w-5 text-[var(--cm-accent-champagne)]" />
            <h2 id="settings-modal-title" className="font-display text-lg font-bold text-[var(--cm-ink)]">
              Language Adapters &amp; Analysis Architecture
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--cm-ink-muted)] hover:bg-white/10 hover:text-[var(--cm-ink)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[75vh] overflow-y-auto p-6 space-y-5 text-xs">
          <div className="rounded-xl border border-indigo-400/20 bg-[#29231c] p-4 space-y-1.5">
            <div className="font-semibold text-indigo-200">
              Shared Intermediate Code Model
            </div>
            <p className="text-slate-300 leading-relaxed">
              Every language adapter emits normalized entities (<code>Module</code>,{' '}
              <code>Class</code>, <code>Function</code>, <code>API</code>, <code>Database</code>,{' '}
              <code>ExternalSystem</code>) and typed edges (<code>IMPORTS</code>,{' '}
              <code>CALLS</code>, <code>READS</code>, <code>WRITES</code>,{' '}
              <code>INVOKES_API</code>) with file &amp; line provenance.
            </p>
          </div>

          <div className="space-y-2">
            <div className="font-semibold uppercase tracking-wider text-slate-400">
              Registered Language Adapters ({LANGUAGE_ADAPTERS.length})
            </div>
            {LANGUAGE_ADAPTERS.map((ad) => (
              <div
                key={ad.id}
                className="flex items-start justify-between gap-4 rounded-xl border border-indigo-400/15 bg-[#12100e] p-3.5"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-white">{ad.label}</span>
                    <span className="font-mono text-[10px] text-cyan-300">
                      {ad.extensions.join(' ')}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-400">{ad.description}</p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> Active
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-[#da7e62]/30 bg-[#da7e62]/10 p-3.5 text-[#e0927b]">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#da7e62] mt-0.5" />
            <div>
              <div className="font-semibold">Honest Static Analysis Boundaries</div>
              <p className="mt-0.5 text-slate-300 leading-relaxed">
                Current project <strong>{graph.projectName}</strong> has{' '}
                {graph.stats.confirmedEdges} confirmed edges, {graph.stats.inferredEdges} inferred
                edges, and {graph.stats.unresolvedEdges} unresolved/dynamic edges. Reflection,
                runtime config, and COBOL variable <code>CALL</code>s are explicitly marked
                unresolved rather than invented.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
