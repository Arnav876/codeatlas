import { useMemo, useState } from 'react';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import { Code2, AlertTriangle, GitFork, ArrowRight } from 'lucide-react';
import type { CodeGraph, GraphEdge, ParsedFunction } from '../../engine/types';
import { graphNodeTypes, type CodeNodeData } from '../graph/CodeMapNode';

interface CallGraphScreenProps {
  graph: CodeGraph;
  focusedFnId: string | null;
  onSelectFocusFn: (fnId: string) => void;
  onJumpToSource: (file: string, line?: number) => void;
}

export function CallGraphScreen({
  graph,
  focusedFnId,
  onSelectFocusFn,
  onJumpToSource,
}: CallGraphScreenProps) {
  const defaultFn =
    graph.functions.find((f) => /processTransaction|create_order|1000-MAIN-PROCESS|LEDGERMAIN/i.test(f.name)) ||
    graph.functions.find((f) => f.moduleId !== 'mod:unresolved') ||
    graph.functions[0];

  const activeFnId =
    focusedFnId && graph.functions.some((f) => f.id === focusedFnId)
      ? focusedFnId
      : defaultFn?.id || '';

  const [direction, setDirection] = useState<'both' | 'callees' | 'callers'>('both');
  const [depth, setDepth] = useState<number>(2);
  const [showDirect, setShowDirect] = useState(true);
  const [showIndirect, setShowIndirect] = useState(true);
  const [showExternalOrUnresolved, setShowExternalOrUnresolved] = useState(true);

  const activeFn = graph.functions.find((f) => f.id === activeFnId);

  const { nodes, edges, neighborEdges } = useMemo(() => {
    if (!activeFn) return { nodes: [], edges: [], neighborEdges: [] };

    const fnById = new Map<string, ParsedFunction>();
    graph.functions.forEach((f) => fnById.set(f.id, f));

    // BFS outward (callees) and inward (callers) up to `depth`
    const depthMap = new Map<string, number>(); // negative = caller hops, 0 = center, positive = callee hops
    depthMap.set(activeFn.id, 0);
    const collectedEdges = new Map<string, GraphEdge>();

    if (direction === 'both' || direction === 'callees') {
      let frontier = [activeFn.id];
      for (let hop = 1; hop <= depth; hop++) {
        const next: string[] = [];
        for (const id of frontier) {
          const outs = graph.callEdges.filter((e) => e.from === id);
          for (const e of outs) {
            const isDirect = hop === 1;
            const isExtOrUnres = e.certainty !== 'confirmed' || e.kind === 'INVOKES_API';
            if (isDirect && !showDirect) continue;
            if (!isDirect && !showIndirect) continue;
            if (isExtOrUnres && !showExternalOrUnresolved) continue;
            collectedEdges.set(e.id, e);
            if (!depthMap.has(e.to)) {
              depthMap.set(e.to, hop);
              next.push(e.to);
            }
          }
        }
        frontier = next;
      }
    }

    if (direction === 'both' || direction === 'callers') {
      let frontier = [activeFn.id];
      for (let hop = 1; hop <= depth; hop++) {
        const next: string[] = [];
        for (const id of frontier) {
          const ins = graph.callEdges.filter((e) => e.to === id);
          for (const e of ins) {
            const isDirect = hop === 1;
            const isExtOrUnres = e.certainty !== 'confirmed' || e.kind === 'INVOKES_API';
            if (isDirect && !showDirect) continue;
            if (!isDirect && !showIndirect) continue;
            if (isExtOrUnres && !showExternalOrUnresolved) continue;
            collectedEdges.set(e.id, e);
            if (!depthMap.has(e.from)) {
              depthMap.set(e.from, -hop);
              next.push(e.from);
            }
          }
        }
        frontier = next;
      }
    }

    // Group nodes by hop column for clean left-to-right call hierarchy
    const byHop = new Map<number, ParsedFunction[]>();
    for (const [id, h] of depthMap.entries()) {
      const fn = fnById.get(id);
      if (!fn) continue;
      const arr = byHop.get(h) || [];
      arr.push(fn);
      byHop.set(h, arr);
    }

    const hops = Array.from(byHop.keys()).sort((a, b) => a - b);
    const minHop = hops[0] ?? 0;

    const nodeList: Node<CodeNodeData>[] = [];
    hops.forEach((h) => {
      const colIndex = h - minHop;
      const list = byHop.get(h) || [];
      list.forEach((fn, rowIdx) => {
        const isUnresolved = fn.moduleId === 'mod:unresolved';
        nodeList.push({
          id: fn.id,
          type: 'codeMapNode',
          position: {
            x: 70 + colIndex * 310,
            y: 70 + rowIdx * 118,
          },
          data: {
            label: isUnresolved ? fn.name : `${fn.name}()`,
            sublabel: isUnresolved ? 'Dynamic / Unresolved Target' : `${fn.file}:${fn.line}`,
            layer: fn.layer,
            badge:
              fn.id === activeFn.id
                ? 'SELECTED'
                : isUnresolved
                  ? 'UNRESOLVED'
                  : h < 0
                    ? `CALLER (-${Math.abs(h)})`
                    : `CALLEE (+${h})`,
            file: fn.file,
            line: fn.line,
            kind: isUnresolved ? 'unresolved' : 'function',
            certainty: isUnresolved ? 'unresolved' : 'confirmed',
            selected: fn.id === activeFn.id,
          },
        });
      });
    });

    const edgeList: Edge[] = Array.from(collectedEdges.values()).map((e) => {
      const isUnres = e.certainty === 'unresolved';
      const isInf = e.certainty === 'inferred';
      const color = isUnres ? '#da7e62' : isInf ? '#8a5a24' : '#0e7a5c';
      return {
        id: e.id,
        source: e.from,
        target: e.to,
        animated: e.certainty === 'confirmed',
        label: isUnres ? `UNRESOLVED · L${e.line}` : `L${e.line}`,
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

    return {
      nodes: nodeList,
      edges: edgeList,
      neighborEdges: Array.from(collectedEdges.values()),
    };
  }, [activeFn, graph, direction, depth, showDirect, showIndirect, showExternalOrUnresolved]);

  const selectableFunctions = useMemo(
    () => graph.functions.filter((f) => f.moduleId !== 'mod:unresolved'),
    [graph]
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)_310px] flex-1 min-h-0 lg:overflow-hidden">
      {/* Left Filter Panel (PDF Screen 3) */}
      <aside className="min-h-0 border-b lg:border-b-0 lg:border-r border-indigo-400/15 bg-[#1c1712] p-4 overflow-y-auto space-y-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
            <GitFork className="h-3.5 w-3.5" />
            <span>Call Graph Explorer</span>
          </div>
          <label className="block mt-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Focus Function
          </label>
          <select
            value={activeFnId}
            onChange={(e) => onSelectFocusFn(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-indigo-400/25 bg-[#1c1712] px-2.5 py-2 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
          >
            {selectableFunctions.map((fn) => (
              <option key={fn.id} value={fn.id}>
                {fn.qualifiedName}()
              </option>
            ))}
          </select>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Call Type
          </h3>
          <div className="space-y-1.5 text-xs">
            <label className="flex items-center gap-2 rounded-lg border border-indigo-400/10 bg-[#1a1511]/70 px-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showDirect}
                onChange={(e) => setShowDirect(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>Direct Calls (hop 1)</span>
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-indigo-400/10 bg-[#1a1511]/70 px-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showIndirect}
                onChange={(e) => setShowIndirect(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>Indirect Calls (multi-hop)</span>
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-indigo-400/10 bg-[#1a1511]/70 px-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showExternalOrUnresolved}
                onChange={(e) => setShowExternalOrUnresolved(e.target.checked)}
                className="accent-[#da7e62]"
              />
              <span>External &amp; Unresolved Calls</span>
            </label>
          </div>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Direction
          </h3>
          <div className="space-y-1.5 text-xs">
            {[
              { id: 'both', label: 'Both (Callers & Callees)' },
              { id: 'callees', label: 'Callees (Calls to)' },
              { id: 'callers', label: 'Callers (Called by)' },
            ].map((opt) => (
              <label
                key={opt.id}
                className="flex items-center gap-2 rounded-lg border border-indigo-400/10 bg-[#1a1511]/70 px-3 py-1.5 cursor-pointer"
              >
                <input
                  type="radio"
                  name="call-direction"
                  checked={direction === opt.id}
                  onChange={() => setDirection(opt.id as 'both' | 'callees' | 'callers')}
                  className="accent-indigo-500"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-semibold uppercase tracking-wider text-slate-400">
              Traversal Depth
            </span>
            <span className="font-mono text-cyan-300">{depth} hop{depth > 1 ? 's' : ''}</span>
          </div>
          <input
            type="range"
            min={1}
            max={4}
            value={depth}
            onChange={(e) => setDepth(Number(e.target.value))}
            className="w-full accent-indigo-500 cursor-pointer"
          />
        </div>
      </aside>

      {/* Center Call Graph Canvas */}
      <div className="relative min-h-[440px] lg:min-h-0 bg-[#110e0b]" data-lenis-prevent>
        <div className="pointer-events-none absolute left-4 top-3 z-10 flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-cyan-400/25 bg-[#14110e]/90 px-3 py-1 font-mono text-[11px] text-cyan-200 backdrop-blur">
            {activeFn ? `${activeFn.qualifiedName}()` : 'No function selected'}
          </span>
          <span className="rounded-full border border-indigo-400/20 bg-[#14110e]/90 px-2.5 py-1 text-[11px] text-slate-300">
            Click any node to pivot focus
          </span>
        </div>

        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={graphNodeTypes}
          fitView
          fitViewOptions={{ padding: 0.25 }}
          onNodeClick={(_, node) => {
            if (!node.id.startsWith('fn:unresolved')) {
              onSelectFocusFn(node.id);
            }
          }}
        >
          <Background color="rgba(91, 211, 167, 0.1)" gap={24} />
          <Controls />
          <MiniMap pannable zoomable style={{ width: 112, height: 78 }} />
        </ReactFlow>
      </div>

      {/* Right Call Evidence Panel */}
      <aside className="min-h-0 border-t lg:border-t-0 lg:border-l border-indigo-400/15 bg-[#1c1712] p-4 overflow-y-auto space-y-4">
        {activeFn && (
          <div className="rounded-xl border border-indigo-400/25 bg-[#1c1712] p-3.5">
            <div className="font-mono text-sm font-bold text-white">{activeFn.signature}</div>
            <div className="mt-1 font-mono text-[11px] text-cyan-300">
              {activeFn.file}:{activeFn.line}–{activeFn.endLine}
            </div>
            <button
              onClick={() => onJumpToSource(activeFn.file, activeFn.line)}
              className="mt-3 w-full flex items-center justify-center gap-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <Code2 className="h-3.5 w-3.5" /> Inspect Function Source
            </button>
          </div>
        )}

        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Call Evidence ({neighborEdges.length})
          </h4>
          <div className="space-y-2">
            {neighborEdges.map((e) => (
              <button
                key={e.id}
                onClick={() => onJumpToSource(e.file, e.line)}
                className={`w-full rounded-xl border p-2.5 text-left transition cursor-pointer ${
                  e.certainty === 'unresolved'
                    ? 'border-[#da7e62]/40 bg-[#241814]'
                    : 'border-indigo-400/15 bg-[#171410] hover:border-cyan-400/45'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className="flex items-center gap-1 text-slate-100 truncate">
                    {e.fromFunction} <ArrowRight className="h-3.5 w-3.5 text-[#8a6231] shrink-0" strokeWidth={2.5} />{' '}
                    {e.toFunction}
                  </span>
                  <span className="font-mono text-[10px] text-cyan-300 shrink-0">L{e.line}</span>
                </div>
                <div className="mt-1 truncate font-mono text-[10px] text-slate-400">
                  {e.evidence}
                </div>
                {e.certainty !== 'confirmed' && (
                  <div className="mt-1.5 inline-flex items-center gap-1 rounded bg-[#da7e62]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#e0927b]">
                    <AlertTriangle className="h-3 w-3" /> {e.certainty.toUpperCase()} — not statically proven
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
