import { useEffect, useMemo, useState } from 'react';
import {
  Background,
  MarkerType,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import { Sparkles, Send, FileCode2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { answerQuestion, buildDefaultFollowUps, type AiAnswer } from '../../engine/aiEngine';
import type { ArchLayer, CodeGraph } from '../../engine/types';
import { graphNodeTypes, type CodeNodeData } from '../graph/CodeMapNode';

interface AiExplorationScreenProps {
  graph: CodeGraph;
  onJumpToSource: (file: string, line?: number) => void;
}

export function AiExplorationScreen({ graph, onJumpToSource }: AiExplorationScreenProps) {
  const [input, setInput] = useState('Show the customer-transaction workflow');
  const [history, setHistory] = useState<AiAnswer[]>(() => [
    answerQuestion(graph, 'Show the customer-transaction workflow'),
  ]);

  // Reset initial grounded conversation when switching projects
  useEffect(() => {
    const initialQ =
      graph.primaryLanguage === 'cobol'
        ? 'Show the customer-transaction workflow'
        : 'Show the customer-transaction workflow';
    setHistory([answerQuestion(graph, initialQ)]);
    setInput('');
  }, [graph]);

  const latest = history[history.length - 1];
  const presets = useMemo(() => buildDefaultFollowUps(graph), [graph]);

  const submitQuestion = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    const ans = answerQuestion(graph, trimmed);
    setHistory((prev) => [...prev, ans]);
    setInput('');
  };

  const { traceNodes, traceEdges } = useMemo(() => {
    if (!latest) return { traceNodes: [], traceEdges: [] };
    const nodes: Node<CodeNodeData>[] = latest.traceNodes.map((n, idx) => ({
      id: n.id,
      type: 'codeMapNode',
      position: {
        x: 60 + (idx % 2) * 290,
        y: 50 + Math.floor(idx / 2) * 125,
      },
      data: {
        label: n.label,
        sublabel: n.sublabel,
        layer: (n.layer as ArchLayer) || 'business',
        badge: `STEP ${idx + 1}`,
        file: n.file,
        line: n.line,
        kind: n.id.startsWith('store:') ? 'store' : 'function',
        highlighted: true,
      },
    }));

    const edges: Edge[] = latest.traceEdges.map((e) => {
      const color = e.certainty === 'unresolved' ? '#ff5a3d' : '#22d3ee';
      return {
        id: e.id,
        source: e.from,
        target: e.to,
        animated: e.certainty === 'confirmed',
        label: e.label,
        labelStyle: { fill: color, fontSize: 10, fontWeight: 600 },
        labelBgStyle: { fill: '#0b1022', fillOpacity: 0.9 },
        style: {
          stroke: color,
          strokeWidth: 2,
          strokeDasharray: e.certainty === 'confirmed' ? undefined : '5 4',
        },
        markerEnd: { type: MarkerType.ArrowClosed, color },
      };
    });

    return { traceNodes: nodes, traceEdges: edges };
  }, [latest]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] h-[calc(100vh-64px)] min-h-[620px]">
      {/* Left: Grounded AI Conversation */}
      <section className="flex flex-col border-b lg:border-b-0 lg:border-r border-indigo-400/15 bg-[#0b1022]">
        <div className="border-b border-indigo-400/15 px-5 py-3 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Sparkles className="h-4 w-4 text-cyan-400" />
              <span>AI Codebase Exploration</span>
            </div>
            <p className="text-xs text-slate-400">
              Every step and dependency claim is grounded in extracted symbols with clickable source citations. Ambiguous calls are labelled inferred, never presented as confirmed.
            </p>
          </div>
          <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
            Graph-Grounded Mode
          </span>
        </div>

        {/* Thread */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5" data-lenis-prevent>
          {history.map((item, idx) => (
            <div key={idx} className="space-y-3">
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-500 px-4 py-2.5 text-xs font-medium text-white shadow-lg shadow-indigo-500/20">
                  {item.question}
                </div>
              </div>

              <div className="rounded-2xl border border-indigo-400/20 bg-[#111833] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white">{item.headline}</h3>
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" /> Graph-Grounded
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-300">{item.summary}</p>

                {item.steps.length > 0 && (
                  <ol className="space-y-2 pt-1">
                    {item.steps.map((st, sIdx) => (
                      <li
                        key={sIdx}
                        className="flex items-start justify-between gap-3 rounded-xl border border-indigo-400/10 bg-[#0b1022]/80 px-3 py-2 text-xs"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/25 font-mono text-[10px] font-bold text-indigo-200">
                            {sIdx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-100">{st.title}</div>
                            <div className="font-mono text-[11px] text-slate-400 truncate">
                              {st.detail}
                            </div>
                          </div>
                        </div>
                        {st.citation && (
                          <button
                            onClick={() =>
                              onJumpToSource(st.citation!.file, st.citation!.line)
                            }
                            className="shrink-0 inline-flex items-center gap-1 rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 font-mono text-[10px] text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                          >
                            <FileCode2 className="h-3 w-3" />
                            {st.citation.label}
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                )}

                {item.uncertaintyNote && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#ff5a3d]/35 bg-[#ff5a3d]/10 p-3 text-xs text-[#ffb0a1]">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#ff5a3d] mt-0.5" />
                    <span>{item.uncertaintyNote}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Presets & Input */}
        <div className="border-t border-indigo-400/15 bg-[#0e152b] p-4 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <button
                key={p}
                onClick={() => submitQuestion(p)}
                className="rounded-full border border-indigo-400/25 bg-[#151e3d] px-3 py-1 text-[11px] text-indigo-200 hover:border-cyan-400/50 hover:text-white transition cursor-pointer"
              >
                {p}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitQuestion(input);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about workflows, change impact, data flow to DB, or unresolved calls..."
              className="flex-1 rounded-xl border border-indigo-400/25 bg-[#080c19] px-4 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 px-4 py-2.5 text-xs font-semibold text-white transition cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" /> Ask
            </button>
          </form>
        </div>
      </section>

      {/* Right: Synchronized Visual Trace */}
      <section className="flex flex-col bg-[#070b18]">
        <div className="border-b border-indigo-400/15 bg-[#0c1226] px-4 py-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
            Synchronized Visual Evidence Map
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Highlights the exact components &amp; edges backing the answer. Click any node to view source.
          </p>
        </div>
        <div className="flex-1 relative" data-lenis-prevent>
          {traceNodes.length > 0 ? (
            <ReactFlow
              nodes={traceNodes}
              edges={traceEdges}
              nodeTypes={graphNodeTypes}
              fitView
              fitViewOptions={{ padding: 0.25 }}
              onNodeClick={(_, n) => {
                const d = n.data as CodeNodeData;
                if (d.file) onJumpToSource(d.file, d.line);
              }}
            >
              <Background color="rgba(34, 211, 238, 0.1)" gap={24} />
            </ReactFlow>
          ) : (
            <div className="flex h-full items-center justify-center p-8 text-center text-xs text-slate-400">
              No visual trace nodes for this query — inspect the grounded citations on the left.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
