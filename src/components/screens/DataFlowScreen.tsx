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
import { ArrowLeftRight, Code2, Database, ShieldCheck } from 'lucide-react';
import type { CodeGraph } from '../../engine/types';
import { graphNodeTypes, type CodeNodeData } from '../graph/CodeMapNode';

interface DataFlowScreenProps {
  graph: CodeGraph;
  onJumpToSource: (file: string, line?: number) => void;
}

export function DataFlowScreen({ graph, onJumpToSource }: DataFlowScreenProps) {
  const [showDataFlow, setShowDataFlow] = useState(true);
  const [showControlFlow, setShowControlFlow] = useState(true);
  const [showReads, setShowReads] = useState(true);
  const [showWrites, setShowWrites] = useState(true);
  const [showStores, setShowStores] = useState(true);
  const [showExternalApis, setShowExternalApis] = useState(true);
  const [useCase, setUseCase] = useState<'workflow' | 'all'>('workflow');

  const { nodes, edges, provenanceRows } = useMemo(() => {
    const workflowFnSet = new Set(graph.workflow.map((w) => w.fnId));
    const nodeList: Node<CodeNodeData>[] = [];
    const nodeIds = new Set<string>();
    const edgeList: Edge[] = [];

    const activeFns =
      useCase === 'workflow' && graph.workflow.length > 0
        ? graph.workflow
            .map((w) => graph.functions.find((f) => f.id === w.fnId))
            .filter((f): f is NonNullable<typeof f> => Boolean(f))
        : graph.functions.filter((f) => f.moduleId !== 'mod:unresolved');

    // Place workflow / functions horizontally by layer
    const layerX: Record<string, number> = {
      presentation: 60,
      business: 410,
      data: 760,
      external: 1080,
    };
    const rowByLayer: Record<string, number> = {
      presentation: 0,
      business: 0,
      data: 0,
      external: 0,
    };

    for (const fn of activeFns) {
      const r = rowByLayer[fn.layer] ?? 0;
      rowByLayer[fn.layer] = r + 1;
      nodeIds.add(fn.id);
      nodeList.push({
        id: fn.id,
        type: 'codeMapNode',
        position: { x: layerX[fn.layer] ?? 410, y: 60 + r * 116 },
        data: {
          label: `${fn.name}()`,
          sublabel: `${fn.file}:${fn.line}`,
          layer: fn.layer,
          badge: fn.moduleId.replace(/^mod:/, ''),
          file: fn.file,
          line: fn.line,
          kind: 'function',
        },
      });
    }

    // Add data store & external nodes
    const filteredDataEdges = graph.dataEdges.filter((de) => {
      if (!showDataFlow) return false;
      if (de.label === 'READ' && !showReads) return false;
      if (de.label === 'WRITE' && !showWrites) return false;
      if (de.label === 'API' && !showExternalApis) return false;
      if (useCase === 'workflow' && workflowFnSet.size > 0) {
        const fnId = de.from.startsWith('store:') ? de.to : de.from;
        if (!workflowFnSet.has(fnId)) return false;
      }
      return true;
    });

    if (showStores || showExternalApis) {
      let storeRow = 0;
      for (const st of graph.dataStores) {
        if (st.kind === 'Database' && !showStores) continue;
        if (st.kind === 'ExternalSystem' && !showExternalApis) continue;
        const touched = filteredDataEdges.some((de) => de.from === st.id || de.to === st.id);
        if (!touched && useCase === 'workflow') continue;

        nodeIds.add(st.id);
        nodeList.push({
          id: st.id,
          type: 'codeMapNode',
          position: {
            x: st.kind === 'ExternalSystem' ? 1080 : 1080,
            y: 60 + (storeRow++) * 130,
          },
          data: {
            label: st.name,
            sublabel: st.kind,
            layer: st.layer,
            badge: st.kind === 'ExternalSystem' ? 'EXTERNAL API' : 'DATA STORE',
            kind: st.kind === 'ExternalSystem' ? 'external' : 'store',
          },
        });
      }
    }

    if (showControlFlow) {
      for (const ce of graph.callEdges) {
        if (!nodeIds.has(ce.from) || !nodeIds.has(ce.to)) continue;
        edgeList.push({
          id: ce.id,
          source: ce.from,
          target: ce.to,
          label: `flow · L${ce.line}`,
          labelStyle: { fill: '#463a2c', fontSize: 10 },
          labelBgStyle: { fill: '#fffaf0', fillOpacity: 0.85 },
          style: { stroke: '#463a2c', strokeWidth: 1.75, strokeDasharray: '4 4' },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#463a2c' },
        });
      }
    }

    for (const de of filteredDataEdges) {
      if (!nodeIds.has(de.from) || !nodeIds.has(de.to)) continue;
      const color =
        de.label === 'READ' ? '#0e7a5c' : de.label === 'WRITE' ? '#da7e62' : '#0e7a5c';
      edgeList.push({
        id: de.id,
        source: de.from,
        target: de.to,
        animated: true,
        label: `${de.label} · L${de.line}`,
        labelStyle: { fill: color, fontSize: 10, fontWeight: 700 },
        labelBgStyle: { fill: '#fffaf0', fillOpacity: 0.92 },
        style: { stroke: color, strokeWidth: 2.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color },
      });
    }

    return { nodes: nodeList, edges: edgeList, provenanceRows: filteredDataEdges };
  }, [
    graph,
    showDataFlow,
    showControlFlow,
    showReads,
    showWrites,
    showStores,
    showExternalApis,
    useCase,
  ]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)_320px] flex-1 min-h-0 lg:overflow-hidden">
      {/* Left Filters Panel (PDF Screen 4) */}
      <aside className="min-h-0 border-b lg:border-b-0 lg:border-r border-indigo-400/15 bg-[#1c1712] p-4 overflow-y-auto space-y-5">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
          <ArrowLeftRight className="h-3.5 w-3.5" />
          <span>Data Flow Tracer</span>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Flow Type
          </h3>
          <div className="space-y-1.5 text-xs">
            <label className="flex items-center gap-2 rounded-lg border border-indigo-400/10 bg-[#1a1511]/70 px-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showDataFlow}
                onChange={(e) => setShowDataFlow(e.target.checked)}
                className="accent-emerald-400"
              />
              <span>Data Flow (R/W &amp; API)</span>
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-indigo-400/10 bg-[#1a1511]/70 px-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showControlFlow}
                onChange={(e) => setShowControlFlow(e.target.checked)}
                className="accent-indigo-500"
              />
              <span>Control Flow (Call Steps)</span>
            </label>
          </div>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Show Operations
          </h3>
          <div className="space-y-1.5 text-xs">
            <label className="flex items-center justify-between rounded-lg border border-indigo-400/10 bg-[#1a1511]/70 px-3 py-1.5 cursor-pointer">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={showReads}
                  onChange={(e) => setShowReads(e.target.checked)}
                  className="accent-emerald-400"
                />
                Read Operations
              </span>
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-indigo-400/10 bg-[#1a1511]/70 px-3 py-1.5 cursor-pointer">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={showWrites}
                  onChange={(e) => setShowWrites(e.target.checked)}
                  className="accent-[#da7e62]"
                />
                Write Operations
              </span>
              <span className="h-2 w-2 rounded-full bg-[#da7e62]" />
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-indigo-400/10 bg-[#1a1511]/70 px-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showStores}
                onChange={(e) => setShowStores(e.target.checked)}
                className="accent-emerald-400"
              />
              <span>Data Stores</span>
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-indigo-400/10 bg-[#1a1511]/70 px-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showExternalApis}
                onChange={(e) => setShowExternalApis(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>External APIs</span>
            </label>
          </div>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Use Case Scope
          </h3>
          <select
            value={useCase}
            onChange={(e) => setUseCase(e.target.value as 'workflow' | 'all')}
            className="w-full rounded-lg border border-indigo-400/20 bg-[#1c1712] px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
          >
            <option value="workflow">Customer Transaction (Primary Flow)</option>
            <option value="all">All Codebase Data Operations</option>
          </select>
        </div>
      </aside>

      {/* Center Data Flow Graph */}
      <div className="relative min-h-[440px] lg:min-h-0 bg-[#110e0b]" data-lenis-prevent>
        <div className="pointer-events-none absolute left-4 top-3 z-10 flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-emerald-400/30 bg-[#14110e]/90 px-3 py-1 text-[11px] text-emerald-300">
            Green = READ
          </span>
          <span className="rounded-full border border-[#da7e62]/35 bg-[#14110e]/90 px-3 py-1 text-[11px] text-[#e0927b]">
            Coral = WRITE
          </span>
          <span className="rounded-full border border-cyan-400/30 bg-[#14110e]/90 px-3 py-1 text-[11px] text-cyan-300">
            Cyan = External API
          </span>
        </div>

        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={graphNodeTypes}
          fitView
          fitViewOptions={{ padding: 0.25 }}
          onNodeClick={(_, n) => {
            const d = n.data as CodeNodeData;
            if (d.file) onJumpToSource(d.file, d.line);
          }}
        >
          <Background color="rgba(49, 183, 134, 0.09)" gap={24} />
          <Controls />
          <MiniMap pannable zoomable style={{ width: 112, height: 78 }} />
        </ReactFlow>
      </div>

      {/* Right Provenance & Evidence Audit */}
      <aside className="min-h-0 border-t lg:border-t-0 lg:border-l border-indigo-400/15 bg-[#1c1712] p-4 overflow-y-auto space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
            Edge Provenance ({provenanceRows.length})
          </span>
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
        </div>

        {provenanceRows.length === 0 ? (
          <div className="rounded-xl border border-indigo-400/15 bg-[#171410] p-4 text-xs text-slate-400">
            No data operations match the current filter selection.
          </div>
        ) : (
          <div className="space-y-2.5">
            {provenanceRows.map((de) => (
              <button
                key={de.id}
                onClick={() => onJumpToSource(de.file, de.line)}
                className="w-full rounded-xl border border-indigo-400/15 bg-[#171410] p-3 text-left transition hover:border-emerald-400/45 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      de.label === 'READ'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : de.label === 'WRITE'
                          ? 'bg-[#da7e62]/20 text-[#e0927b]'
                          : 'bg-cyan-500/20 text-cyan-300'
                    }`}
                  >
                    {de.label}
                  </span>
                  <span className="font-mono text-[10px] text-cyan-300">
                    {de.file}:{de.line}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Database className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{de.toModule}</span>
                </div>
                <p className="mt-1 truncate font-mono text-[10px] text-slate-400">{de.evidence}</p>
                <div className="mt-2 inline-flex items-center gap-1 text-[10px] text-indigo-300">
                  <Code2 className="h-3 w-3" /> Click to verify in source
                </div>
              </button>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}
