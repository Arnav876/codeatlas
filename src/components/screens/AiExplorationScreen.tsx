import { useEffect, useMemo, useState } from 'react';
import {
  Background,
  MarkerType,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import { Send, FileCode2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { answerQuestion, buildDefaultFollowUps, type AiAnswer } from '../../engine/aiEngine';
import {
  indexCodebaseLocal,
  queryRag,
  type RagAnswer,
} from '../../engine/rag';
import type { ArchLayer, CodeGraph } from '../../engine/types';
import { graphNodeTypes, type CodeNodeData } from '../graph/CodeMapNode';
import atlasAiLogo from '../../assets/atlas-ai-logo.png';
import { ByokAgentPanel } from '../panels/ByokAgentPanel';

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

  // Local RAG over the loaded codebase (engine/rag). Extractive and
  // offline by default; an LLM is used only if VITE_RAG_API_KEY is set.
  const ragIndex = useMemo(() => indexCodebaseLocal(graph), [graph]);
  const [ragInput, setRagInput] = useState('');
  const [ragAnswer, setRagAnswer] = useState<RagAnswer | null>(null);
  const [ragBusy, setRagBusy] = useState(false);

  useEffect(() => {
    setRagAnswer(null);
    setRagInput('');
  }, [graph]);

  const submitRagQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || ragBusy) return;
    setRagBusy(true);
    try {
      const apiKey = import.meta.env.VITE_RAG_API_KEY as string | undefined;
      const ans = await queryRag(ragIndex, trimmed, {
        topK: 5,
        config: apiKey
          ? {
              apiKey,
              baseUrl: import.meta.env.VITE_RAG_BASE_URL as string | undefined,
              chatModel: import.meta.env.VITE_RAG_CHAT_MODEL as string | undefined,
            }
          : undefined,
      });
      setRagAnswer(ans);
      // Keep the question visible in the input after asking.
    } finally {
      setRagBusy(false);
    }
  };

  const submitQuestion = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    const ans = answerQuestion(graph, trimmed);
    setHistory((prev) => [...prev, ans]);
    setInput('');
  };

  const { traceNodes, traceEdges } = useMemo(() => {
    if (ragAnswer && ragAnswer.retrieved.length > 0) {
      const seen = new Set<string>();
      const nodes: Node<CodeNodeData>[] = [];
      for (const item of ragAnswer.retrieved) {
        const id = item.chunk.functionId ?? item.chunk.moduleId;
        if (seen.has(id)) continue;
        seen.add(id);
        const idx = nodes.length;
        nodes.push({
          id,
          type: 'codeMapNode',
          position: {
            x: 60 + (idx % 2) * 290,
            y: 50 + Math.floor(idx / 2) * 125,
          },
          data: {
            label: item.chunk.title,
            sublabel: item.citation.label,
            layer: item.chunk.layer,
            badge: `RAG [${item.citation.marker}]`,
            file: item.chunk.file,
            line: item.chunk.startLine,
            kind: item.chunk.functionId ? 'function' : 'module',
            highlighted: true,
          },
        });
      }
      const edges: Edge[] = nodes.slice(1).map((node, i) => ({
        id: `rag-edge-${i}`,
        source: nodes[0].id,
        target: node.id,
        animated: false,
        label: 'retrieved',
        labelStyle: { fill: '#0e7a5c', fontSize: 10, fontWeight: 600 },
        labelBgStyle: { fill: '#fffaf0', fillOpacity: 0.9 },
        style: { stroke: '#0e7a5c', strokeWidth: 1.5, strokeDasharray: '5 4' },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#0e7a5c' },
      }));
      return { traceNodes: nodes, traceEdges: edges };
    }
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
      const color = e.certainty === 'unresolved' ? '#da7e62' : '#0e7a5c';
      return {
        id: e.id,
        source: e.from,
        target: e.to,
        animated: e.certainty === 'confirmed',
        label: e.label,
        labelStyle: { fill: color, fontSize: 10, fontWeight: 600 },
        labelBgStyle: { fill: '#fffaf0', fillOpacity: 0.9 },
        style: {
          stroke: color,
          strokeWidth: 2,
          strokeDasharray: e.certainty === 'confirmed' ? undefined : '5 4',
        },
        markerEnd: { type: MarkerType.ArrowClosed, color },
      };
    });

    return { traceNodes: nodes, traceEdges: edges };
  }, [latest, ragAnswer]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] flex-1 min-h-0 lg:overflow-hidden">
      {/* Left: Grounded AI Conversation */}
      <section className="flex flex-col min-h-0 overflow-y-auto border-b lg:border-b-0 lg:border-r border-indigo-400/15 bg-[#12100e]" data-lenis-prevent>
        <div className="border-b border-indigo-400/15 px-5 py-3 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <img src={atlasAiLogo} alt="Atlas AI logo" className="h-7 w-7 rounded-lg object-cover shadow-[0_4px_16px_rgba(217,154,91,0.28)]" />
              <span>Atlas AI · Codebase Exploration</span>
            </div>
            <p className="text-xs text-slate-400">
              Every step and dependency claim is grounded in extracted symbols with clickable source citations. Ambiguous calls are labelled inferred, never presented as confirmed.
            </p>
          </div>
          <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
            Graph-Grounded Mode
          </span>
        </div>

        {/* Local RAG panel */}
        <div className="border-b border-indigo-400/15 bg-[#14110e] px-5 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-white">
              Codebase RAG <span className="font-normal text-slate-400">— ask the loaded code, answers cite exact chunks</span>
            </div>
            <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200">
              Local · {ragIndex.stats.chunkCount} chunks · no key needed
            </span>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitRagQuestion(ragInput);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={ragInput}
              onChange={(e) => setRagInput(e.target.value)}
              placeholder="e.g. Where is the balance checked before a transfer?"
              className="flex-1 rounded-xl border border-cyan-400/25 bg-[#120f0c] px-4 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={ragBusy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#a67c52] hover:bg-[#8a6231] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" /> {ragBusy ? 'Retrieving…' : 'Ask RAG'}
            </button>
          </form>
          {ragAnswer && (
            <div className="rounded-xl border border-cyan-400/20 bg-[#12100e]/80 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-cyan-200">
                  {ragAnswer.noMatch ? 'No match in this codebase' : 'Retrieved answer'}
                </span>
                <span className="text-[10px] text-slate-400">
                  {ragAnswer.generation} · {ragAnswer.embeddingProvider}
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-400">
                Q: {ragAnswer.question}
              </p>
              {ragAnswer.summary && (
                <p className="text-sm font-semibold leading-relaxed text-[#2b2118]">
                  {ragAnswer.summary}
                </p>
              )}
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-300">
                {ragAnswer.answer}
              </p>
              {ragAnswer.retrieved.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {ragAnswer.retrieved.map((item) => (
                    <button
                      key={item.chunk.id}
                      onClick={() =>
                        onJumpToSource(item.chunk.file, item.chunk.startLine)
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 font-mono text-[10px] text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                      title={`${item.chunk.title} · score ${item.score.toFixed(2)}`}
                    >
                      <FileCode2 className="h-3 w-3" />
                      [{item.citation.marker}] {item.citation.label} · {item.score.toFixed(2)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* BYOK AI agent — user's own key, read-only tool loop over RAG + graph */}
        <ByokAgentPanel graph={graph} ragIndex={ragIndex} onJumpToSource={onJumpToSource} />

        {/* Thread */}
        <div className="p-5 space-y-5">
          {history.map((item, idx) => (
            <div key={idx} className="space-y-3">
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-500 px-4 py-2.5 text-xs font-medium text-white shadow-lg shadow-indigo-500/20">
                  {item.question}
                </div>
              </div>

              <div className="rounded-2xl border border-indigo-400/20 bg-[#1a1511] p-4 space-y-3">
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
                        className="flex items-start justify-between gap-3 rounded-xl border border-indigo-400/10 bg-[#12100e]/80 px-3 py-2 text-xs"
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
                  <div className="flex items-start gap-2 rounded-xl border border-[#da7e62]/35 bg-[#da7e62]/10 p-3 text-xs text-[#e0927b]">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#da7e62] mt-0.5" />
                    <span>{item.uncertaintyNote}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Presets & Input */}
        <div className="border-t border-indigo-400/15 bg-[#14110e] p-4 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <button
                key={p}
                onClick={() => submitQuestion(p)}
                className="rounded-full border border-indigo-400/25 bg-[#2d261e] px-3 py-1 text-[11px] text-indigo-200 hover:border-cyan-400/50 hover:text-white transition cursor-pointer"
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
              className="flex-1 rounded-xl border border-indigo-400/25 bg-[#120f0c] px-4 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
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
      <section className="flex flex-col min-h-[420px] lg:min-h-0 bg-[#110e0b]">
        <div className="border-b border-indigo-400/15 bg-[#1c1712] px-4 py-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
            Synchronized Visual Evidence Map
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Highlights the exact components &amp; edges backing the answer. Click any node to view source.
          </p>
        </div>
        <div className="flex-1 min-h-[340px] lg:min-h-0 relative" data-lenis-prevent>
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
              <Background color="rgba(91, 211, 167, 0.1)" gap={24} />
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
