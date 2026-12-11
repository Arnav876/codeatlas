import { useEffect, useMemo, useRef } from 'react';
import {
  Background,
  MarkerType,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import { FileCode2, FolderOpen, ChevronRight, GitFork, AlertCircle } from 'lucide-react';
import type { CodeGraph, ParsedFunction } from '../../engine/types';
import { graphNodeTypes, type CodeNodeData } from '../graph/CodeMapNode';

interface SourceNavScreenProps {
  graph: CodeGraph;
  activeFile: string;
  activeLine: number | null;
  onSelectLocation: (file: string, line?: number | null) => void;
  onInspectCallGraph: (fnId: string) => void;
}

export function SourceNavScreen({
  graph,
  activeFile,
  activeLine,
  onSelectLocation,
  onInspectCallGraph,
}: SourceNavScreenProps) {
  const codeRef = useRef<HTMLDivElement | null>(null);
  const resolvedFile = graph.files[activeFile] ? activeFile : graph.modules[0]?.file || '';
  const sourceText = graph.files[resolvedFile] || '';
  const lines = useMemo(() => sourceText.split(/\r?\n/), [sourceText]);

  const activeModule = useMemo(
    () => graph.modules.find((m) => m.file === resolvedFile),
    [graph, resolvedFile]
  );

  // Determine enclosing function at activeLine
  const activeFn: ParsedFunction | undefined = useMemo(() => {
    if (!activeModule) return undefined;
    if (activeLine) {
      const hit = activeModule.functions.find(
        (f) => activeLine >= f.line && activeLine <= f.endLine
      );
      if (hit) return hit;
    }
    return activeModule.functions[0];
  }, [activeModule, activeLine]);

  // Calls & data ops indexed by line for current file
  const lineBadges = useMemo(() => {
    const map = new Map<
      number,
      Array<{ label: string; targetFile?: string; targetLine?: number; kind: 'call' | 'data' | 'unresolved' }>
    >();

    for (const c of graph.callEdges) {
      if (c.file !== resolvedFile) continue;
      const targetFn = graph.functions.find((f) => f.id === c.to);
      const arr = map.get(c.line) || [];
      arr.push({
        label: c.certainty === 'unresolved' ? `UNRESOLVED: ${c.toFunction}` : `→ ${c.toModule}.${c.toFunction}()`,
        targetFile: targetFn && targetFn.moduleId !== 'mod:unresolved' ? targetFn.file : undefined,
        targetLine: targetFn?.line,
        kind: c.certainty === 'unresolved' ? 'unresolved' : 'call',
      });
      map.set(c.line, arr);
    }

    for (const d of graph.dataEdges) {
      if (d.file !== resolvedFile) continue;
      const arr = map.get(d.line) || [];
      arr.push({
        label: `${d.label}: ${d.toModule}`,
        kind: 'data',
      });
      map.set(d.line, arr);
    }
    return map;
  }, [graph, resolvedFile]);

  // Auto-scroll to activeLine when file or line changes
  useEffect(() => {
    if (!activeLine || !codeRef.current) return;
    const row = codeRef.current.querySelector(`[data-line="${activeLine}"]`);
    if (row) {
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [resolvedFile, activeLine]);

  // Synchronized mini graph context around activeFn / activeModule
  const { contextNodes, contextEdges } = useMemo(() => {
    if (!activeFn) return { contextNodes: [], contextEdges: [] };
    const nodes: Node<CodeNodeData>[] = [];
    const edges: Edge[] = [];
    const seen = new Set<string>();

    nodes.push({
      id: activeFn.id,
      type: 'codeMapNode',
      position: { x: 210, y: 180 },
      data: {
        label: `${activeFn.name}()`,
        sublabel: `${activeFn.file}:${activeFn.line}`,
        layer: activeFn.layer,
        badge: 'ACTIVE SYMBOL',
        file: activeFn.file,
        line: activeFn.line,
        kind: 'function',
        selected: true,
      },
    });
    seen.add(activeFn.id);

    const callers = graph.callEdges.filter((e) => e.to === activeFn.id);
    callers.forEach((c, idx) => {
      const fn = graph.functions.find((f) => f.id === c.from);
      if (fn && !seen.has(fn.id)) {
        seen.add(fn.id);
        nodes.push({
          id: fn.id,
          type: 'codeMapNode',
          position: { x: 10, y: 30 + idx * 105 },
          data: {
            label: `${fn.name}()`,
            sublabel: `${fn.file}:${fn.line}`,
            layer: fn.layer,
            badge: 'CALLER',
            file: fn.file,
            line: fn.line,
            kind: 'function',
          },
        });
      }
      edges.push({
        id: `ctx-in-${c.id}`,
        source: c.from,
        target: activeFn.id,
        style: { stroke: '#7c5837', strokeWidth: 2 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#7c5837' },
      });
    });

    const callees = graph.callEdges.filter((e) => e.from === activeFn.id);
    callees.forEach((c, idx) => {
      const fn = graph.functions.find((f) => f.id === c.to);
      if (fn && !seen.has(fn.id)) {
        seen.add(fn.id);
        const isUnres = fn.moduleId === 'mod:unresolved';
        nodes.push({
          id: fn.id,
          type: 'codeMapNode',
          position: { x: 430, y: 30 + idx * 105 },
          data: {
            label: isUnres ? fn.name : `${fn.name}()`,
            sublabel: isUnres ? 'Dynamic / Unresolved' : `${fn.file}:${fn.line}`,
            layer: fn.layer,
            badge: isUnres ? 'UNRESOLVED' : 'CALLEE',
            file: isUnres ? undefined : fn.file,
            line: fn.line,
            kind: isUnres ? 'unresolved' : 'function',
            certainty: isUnres ? 'unresolved' : 'confirmed',
          },
        });
      }
      const color = c.certainty === 'unresolved' ? '#da7e62' : '#0e7a5c';
      edges.push({
        id: `ctx-out-${c.id}`,
        source: activeFn.id,
        target: c.to,
        animated: c.certainty === 'confirmed',
        style: {
          stroke: color,
          strokeWidth: 2,
          strokeDasharray: c.certainty === 'confirmed' ? undefined : '5 4',
        },
        markerEnd: { type: MarkerType.ArrowClosed, color },
      });
    });

    return { contextNodes: nodes, contextEdges: edges };
  }, [activeFn, graph]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)_340px] flex-1 min-h-0 lg:overflow-hidden">
      {/* Project Explorer File Tree */}
      <aside className="min-h-0 border-b lg:border-b-0 lg:border-r border-indigo-400/15 bg-[#1c1712] p-3 overflow-y-auto">
        <div className="flex items-center gap-2 px-2 pb-2 text-xs font-semibold uppercase tracking-wider text-indigo-300">
          <FolderOpen className="h-3.5 w-3.5" />
          <span>Project Explorer</span>
        </div>
        <div className="space-y-1">
          {graph.modules.map((mod) => {
            const isSel = mod.file === resolvedFile;
            return (
              <div key={mod.id}>
                <button
                  onClick={() => onSelectLocation(mod.file, 1)}
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                    isSel
                      ? 'bg-[rgba(212,163,115,0.30)] border border-[rgba(122,90,55,0.55)] border-l-4 text-[#2b2118] font-semibold'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <span className="truncate font-mono text-[11px]">{mod.file}</span>
                  </span>
                  <span className="text-[10px] text-slate-500 shrink-0">
                    {mod.functions.length}
                  </span>
                </button>
                {isSel && mod.functions.length > 0 && (
                  <div className="ml-5 mt-1 space-y-0.5 border-l border-indigo-400/20 pl-2">
                    {mod.functions.map((fn) => (
                      <button
                        key={fn.id}
                        onClick={() => onSelectLocation(fn.file, fn.line)}
                        className={`w-full flex items-center justify-between rounded px-2 py-1 text-left font-mono text-[11px] transition cursor-pointer ${
                          activeFn?.id === fn.id
                            ? 'bg-[rgba(212,163,115,0.30)] text-[#2b2118] font-semibold'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        <span className="truncate">{fn.name}()</span>
                        <span className="text-[9px] text-slate-500">:{fn.line}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Syntax-Highlighted Code Editor */}
      <section className="flex flex-col min-w-0 min-h-[480px] lg:min-h-0 bg-[#120f0c]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-400/15 bg-[#14110e] px-4 py-2.5">
          <div className="flex items-center gap-1.5 font-mono text-xs text-slate-300 min-w-0">
            <span className="text-indigo-300 truncate">{resolvedFile}</span>
            {activeFn && (
              <>
                <ChevronRight className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                <span className="rounded bg-cyan-500/15 border border-cyan-400/30 px-2 py-0.5 text-cyan-200 truncate">
                  {activeFn.name}() · L{activeFn.line}–{activeFn.endLine}
                </span>
              </>
            )}
          </div>
          {activeFn && (
            <button
              onClick={() => onInspectCallGraph(activeFn.id)}
              className="flex items-center gap-1 rounded-lg border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25 cursor-pointer"
            >
              <GitFork className="h-3 w-3" /> Open in Call Graph
            </button>
          )}
        </div>

        <div
          ref={codeRef}
          data-lenis-prevent
          className="flex-1 overflow-auto font-mono text-[12.5px] leading-6 py-3"
        >
          {lines.map((lineText, idx) => {
            const lineNo = idx + 1;
            const inFn =
              activeFn && lineNo >= activeFn.line && lineNo <= activeFn.endLine;
            const isDef = activeFn && lineNo === activeFn.line;
            const isSelected = activeLine === lineNo;
            const badges = lineBadges.get(lineNo);

            return (
              <div
                key={lineNo}
                data-line={lineNo}
                onClick={() => onSelectLocation(resolvedFile, lineNo)}
                className={`group flex items-start gap-3 px-4 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[#da7e62]/18 border-l-2 border-[#da7e62]'
                    : isDef
                      ? 'bg-indigo-500/20 border-l-2 border-indigo-400'
                      : inFn
                        ? 'bg-indigo-500/[0.06] border-l-2 border-indigo-400/30'
                        : 'hover:bg-white/[0.03] border-l-2 border-transparent'
                }`}
              >
                <span className="w-9 shrink-0 select-none text-right text-[11px] text-slate-600 group-hover:text-slate-400">
                  {lineNo}
                </span>
                <pre className="flex-1 whitespace-pre-wrap break-all text-slate-200">
                  <HighlightedLine text={lineText} />
                </pre>
                {badges && badges.length > 0 && (
                  <div className="flex shrink-0 items-center gap-1 py-0.5">
                    {badges.map((b, bi) => (
                      <button
                        key={bi}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (b.targetFile) {
                            onSelectLocation(b.targetFile, b.targetLine);
                          }
                        }}
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                          b.kind === 'unresolved'
                            ? 'bg-[#da7e62]/20 text-[#e0927b] border border-[#da7e62]/40'
                            : b.kind === 'data'
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                              : 'bg-cyan-500/15 text-cyan-200 border border-cyan-400/30 hover:bg-cyan-500/30 cursor-pointer'
                        }`}
                      >
                        {b.kind === 'unresolved' && <AlertCircle className="h-2.5 w-2.5" />}
                        {b.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Live Bidirectional Graph Context */}
      <aside className="flex flex-col min-h-[380px] lg:min-h-0 border-t lg:border-t-0 lg:border-l border-indigo-400/15 bg-[#1c1712]">
        <div className="border-b border-indigo-400/15 px-4 py-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
            Live Graph Context
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Click any source line to focus its symbol; click any graph node to jump to its code.
          </p>
        </div>
        <div className="flex-1 min-h-[300px] lg:min-h-0 relative bg-[#110e0b]" data-lenis-prevent>
          <ReactFlow
            nodes={contextNodes}
            edges={contextEdges}
            nodeTypes={graphNodeTypes}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            onNodeClick={(_, node) => {
              const d = node.data as CodeNodeData;
              if (d.file) onSelectLocation(d.file, d.line);
            }}
          >
            <Background color="rgba(122, 90, 55, 0.18)" gap={20} />
          </ReactFlow>
        </div>
      </aside>
    </div>
  );
}

function HighlightedLine({ text }: { text: string }) {
  if (!text) return <span> </span>;
  const trimmed = text.trim();
  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('!')
  ) {
    return <span className="text-slate-500 italic">{text}</span>;
  }

  // Lightweight safe token coloring
  const tokens = text.split(
    /(\b(?:public|private|protected|class|interface|package|import|from|def|async|return|if|else|for|while|final|void|boolean|double|String|int|PROGRAM-ID|PROCEDURE|DIVISION|PERFORM|CALL|EXEC|SQL|SELECT|INSERT|UPDATE|COPY|SUBROUTINE|FUNCTION|PROGRAM|USE|END)\b|"[^"]*"|'[^']*')/g
  );

  return (
    <>
      {tokens.map((tok, i) => {
        if (!tok) return null;
        if (tok.startsWith('"') || tok.startsWith("'")) {
          return (
            <span key={i} className="text-emerald-300">
              {tok}
            </span>
          );
        }
        if (
          /^(public|private|protected|class|interface|package|import|from|def|async|return|if|else|for|while|final|void|boolean|double|String|int|PROGRAM-ID|PROCEDURE|DIVISION|PERFORM|CALL|EXEC|SQL|SELECT|INSERT|UPDATE|COPY|SUBROUTINE|FUNCTION|PROGRAM|USE|END)$/.test(
            tok
          )
        ) {
          return (
            <span key={i} className="text-indigo-300 font-medium">
              {tok}
            </span>
          );
        }
        return <span key={i}>{tok}</span>;
      })}
    </>
  );
}
