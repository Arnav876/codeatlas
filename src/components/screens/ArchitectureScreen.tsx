import { lazy, Suspense, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import {
  Search,
  Eye,
  Code2,
  GitFork,
  SlidersHorizontal,
  Sparkles,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { ArchLayer, CodeGraph, GraphModule, ParsedFunction } from '../../engine/types';
import { graphNodeTypes, type CodeNodeData } from '../graph/CodeMapNode';
import { explainFunction, explainModule, normalizeQuery, searchGraph } from '../../engine/insights';
import { InsightsPanel } from '../panels/InsightsPanel';
import { LayerStackView, STACK_LAYER_COLORS } from '../graph/LayerStackView';
const Atlas3DView = lazy(() => import('../graph/Atlas3DView').then((m) => ({ default: m.Atlas3DView })));

const LAYER_COLORS: Record<ArchLayer, string> = STACK_LAYER_COLORS;
import type { ScreenId } from '../layout/NavigationShell';

interface ArchitectureScreenProps {
  graph: CodeGraph;
  onJumpToSource: (file: string, line?: number) => void;
  onInspectFunction: (fnId: string) => void;
  onNavigate: (screen: ScreenId) => void;
}

const ALL_LAYERS: ArchLayer[] = ['presentation', 'business', 'data', 'external'];

export function ArchitectureScreen({
  graph,
  onJumpToSource,
  onInspectFunction,
}: ArchitectureScreenProps) {
  const [visibleLayers, setVisibleLayers] = useState<Record<ArchLayer, boolean>>({
    presentation: true,
    business: true,
    data: true,
    external: true,
  });
  const [abstraction, setAbstraction] = useState<'system' | 'module' | 'function'>('module');
  const [layoutMode, setLayoutMode] = useState<'stack' | 'atlas3d' | 'layered' | 'radial'>('stack');
  const [hideUtilityNoise, setHideUtilityNoise] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    graph.modules[0]?.id || null
  );

  const toggleLayer = (layer: ArchLayer) => {
    setVisibleLayers((prev) => ({ ...prev, [layer]: !prev[layer] }));
  };

  const { nodes, edges } = useMemo(() => {
    const q = normalizeQuery(searchQuery);
    const filteredModules = graph.modules.filter((m) => {
      if (!visibleLayers[m.layer]) return false;
      if (hideUtilityNoise && /util|config|helper/i.test(m.name)) return false;
      return true;
    });

    const nodeList: Node<CodeNodeData>[] = [];
    const edgeList: Edge[] = [];

    if (abstraction === 'system') {
      // Intelligent simplification: group modules into architectural layer super-nodes + data stores
      const layerGroups = new Map<ArchLayer, GraphModule[]>();
      for (const m of filteredModules) {
        const list = layerGroups.get(m.layer) || [];
        list.push(m);
        layerGroups.set(m.layer, list);
      }

      const layerOrder: ArchLayer[] = ['presentation', 'business', 'data', 'external'];
      let idx = 0;
      for (const layer of layerOrder) {
        const mods = layerGroups.get(layer) || [];
        if (!mods.length) continue;
        const fnCount = mods.reduce((acc, m) => acc + m.functions.length, 0);
        const pos =
          layoutMode === 'layered'
            ? { x: 80 + idx * 310, y: 180 }
            : {
                x: 420 + Math.cos((idx / 4) * Math.PI * 2) * 240,
                y: 220 + Math.sin((idx / 4) * Math.PI * 2) * 160,
              };
        nodeList.push({
          id: `layer:${layer}`,
          type: 'codeMapNode',
          position: pos,
          data: {
            label: `${layer.charAt(0).toUpperCase() + layer.slice(1)} Layer`,
            sublabel: mods.map((m) => m.name).join(', '),
            layer,
            badge: `${mods.length} modules`,
            fnCount,
            kind: layer === 'external' ? 'external' : 'module',
            selected: selectedNodeId === `layer:${layer}`,
            highlighted: q ? mods.some((m) => m.name.toLowerCase().includes(q)) : false,
          },
        });
        idx++;
      }

      // Aggregate cross-layer edges
      const layerEdgesSeen = new Set<string>();
      for (const imp of [...graph.importEdges, ...graph.callEdges]) {
        const fromMod = graph.modules.find((m) => m.name === imp.fromModule);
        const toMod = graph.modules.find((m) => m.name === imp.toModule);
        if (!fromMod || !toMod || fromMod.layer === toMod.layer) continue;
        if (!visibleLayers[fromMod.layer] || !visibleLayers[toMod.layer]) continue;
        const key = `${fromMod.layer}->${toMod.layer}`;
        if (layerEdgesSeen.has(key)) continue;
        layerEdgesSeen.add(key);
        edgeList.push({
          id: `le:${key}`,
          source: `layer:${fromMod.layer}`,
          target: `layer:${toMod.layer}`,
          animated: true,
          style: { stroke: '#7c5837', strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#7c5837' },
        });
      }
    } else if (abstraction === 'module') {
      const cols: Record<ArchLayer, GraphModule[]> = {
        presentation: [],
        business: [],
        data: [],
        external: [],
      };
      for (const m of filteredModules) {
        cols[m.layer].push(m);
      }

      const layerX: Record<ArchLayer, number> = {
        presentation: 60,
        business: 380,
        data: 720,
        external: 1030,
      };

      let totalIdx = 0;
      const totalMods = filteredModules.length || 1;
      for (const layer of ALL_LAYERS) {
        const list = cols[layer];
        list.forEach((m, rowIdx) => {
          const pos =
            layoutMode === 'layered'
              ? { x: layerX[layer], y: 60 + rowIdx * 135 }
              : {
                  x: 480 + Math.cos((totalIdx / totalMods) * Math.PI * 2) * 320,
                  y: 250 + Math.sin((totalIdx / totalMods) * Math.PI * 2) * 210,
                };
          totalIdx++;
          nodeList.push({
            id: m.id,
            type: 'codeMapNode',
            position: pos,
            data: {
              label: m.name,
              sublabel: m.file,
              layer: m.layer,
              badge: m.language,
              file: m.file,
              line: 1,
              fnCount: m.functions.length,
              kind: m.layer === 'external' ? 'external' : 'module',
              selected: selectedNodeId === m.id,
              highlighted: q ? m.name.toLowerCase().includes(q) : false,
            },
          });
        });
      }

      // Data store nodes if data layer visible
      if (visibleLayers.data || visibleLayers.external) {
        graph.dataStores.forEach((st, i) => {
          if (!visibleLayers[st.layer]) return;
          const pos =
            layoutMode === 'layered'
              ? { x: st.layer === 'external' ? 1030 : 720, y: 60 + (cols[st.layer].length + i) * 135 }
              : { x: 860, y: 120 + i * 130 };
          nodeList.push({
            id: st.id,
            type: 'codeMapNode',
            position: pos,
            data: {
              label: st.name,
              sublabel: `${st.referencedBy.length} operation${st.referencedBy.length === 1 ? '' : 's'}`,
              layer: st.layer,
              badge: st.kind,
              kind: 'store',
              selected: selectedNodeId === st.id,
              highlighted: q ? st.name.toLowerCase().includes(q) : false,
            },
          });
        });
      }

      const nodeIds = new Set(nodeList.map((n) => n.id));
      const seenEdge = new Set<string>();

      for (const imp of graph.importEdges) {
        if (!nodeIds.has(imp.from) || !nodeIds.has(imp.to)) continue;
        const k = `${imp.from}->${imp.to}`;
        seenEdge.add(k);
        edgeList.push({
          id: imp.id,
          source: imp.from,
          target: imp.to,
          label: 'imports',
          labelStyle: { fill: '#463a2c', fontSize: 10 },
          labelBgStyle: { fill: '#fffaf0', fillOpacity: 0.85 },
          style: { stroke: '#8a6231', strokeWidth: 1.5, strokeDasharray: '5 4' },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#8a6231' },
        });
      }

      for (const call of graph.callEdges) {
        if (!call.fromModule || !call.toModule || call.fromModule === call.toModule) continue;
        const fromId = `mod:${call.fromModule}`;
        const toId = `mod:${call.toModule}`;
        if (!nodeIds.has(fromId) || !nodeIds.has(toId)) continue;
        const k = `call:${fromId}->${toId}`;
        if (seenEdge.has(k)) continue;
        seenEdge.add(k);
        edgeList.push({
          id: k,
          source: fromId,
          target: toId,
          animated: call.certainty === 'confirmed',
          style: {
            stroke: call.certainty === 'unresolved' ? '#da7e62' : '#7c5837',
            strokeWidth: 2,
            strokeDasharray: call.certainty === 'confirmed' ? undefined : '5 4',
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: call.certainty === 'unresolved' ? '#da7e62' : '#7c5837',
          },
        });
      }

      for (const de of graph.dataEdges) {
        const modId = `mod:${de.fromModule}`;
        const storeId = de.from.startsWith('store:') ? de.from : de.to;
        if (!nodeIds.has(modId) || !nodeIds.has(storeId)) continue;
        const src = de.from.startsWith('store:') ? storeId : modId;
        const tgt = de.from.startsWith('store:') ? modId : storeId;
        const k = `data:${src}->${tgt}:${de.label}`;
        if (seenEdge.has(k)) continue;
        seenEdge.add(k);
        const color = de.label === 'READ' ? '#0e7a5c' : de.label === 'WRITE' ? '#da7e62' : '#0e7a5c';
        edgeList.push({
          id: k,
          source: src,
          target: tgt,
          label: de.label,
          labelStyle: { fill: color, fontSize: 10, fontWeight: 600 },
          labelBgStyle: { fill: '#fffaf0', fillOpacity: 0.9 },
          style: { stroke: color, strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color },
        });
      }
    } else {
      // Function abstraction level
      const modSet = new Set(filteredModules.map((m) => m.id));
      const fns = graph.functions.filter(
        (f) => f.moduleId !== 'mod:unresolved' && modSet.has(f.moduleId)
      );

      const layerX: Record<ArchLayer, number> = {
        presentation: 60,
        business: 390,
        data: 740,
        external: 1060,
      };
      const layerRow: Record<ArchLayer, number> = {
        presentation: 0,
        business: 0,
        data: 0,
        external: 0,
      };

      fns.forEach((fn, idx) => {
        const row = layerRow[fn.layer]++;
        const pos =
          layoutMode === 'layered'
            ? { x: layerX[fn.layer], y: 50 + row * 108 }
            : {
                x: 500 + Math.cos((idx / (fns.length || 1)) * Math.PI * 2) * 360,
                y: 280 + Math.sin((idx / (fns.length || 1)) * Math.PI * 2) * 250,
              };
        nodeList.push({
          id: fn.id,
          type: 'codeMapNode',
          position: pos,
          data: {
            label: `${fn.name}()`,
            sublabel: `${fn.file}:${fn.line}`,
            layer: fn.layer,
            badge: fn.moduleId.replace(/^mod:/, ''),
            file: fn.file,
            line: fn.line,
            kind: 'function',
            selected: selectedNodeId === fn.id,
            highlighted: q ? fn.name.toLowerCase().includes(q) : false,
          },
        });
      });

      const nodeIds = new Set(nodeList.map((n) => n.id));
      for (const c of graph.callEdges) {
        if (!nodeIds.has(c.from) || !nodeIds.has(c.to)) continue;
        edgeList.push({
          id: c.id,
          source: c.from,
          target: c.to,
          animated: c.certainty === 'confirmed',
          style: {
            stroke: c.certainty === 'confirmed' ? '#0e7a5c' : '#8a5a24',
            strokeWidth: 1.75,
            strokeDasharray: c.certainty === 'confirmed' ? undefined : '4 4',
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: c.certainty === 'confirmed' ? '#0e7a5c' : '#8a5a24',
          },
        });
      }
    }

    return { nodes: nodeList, edges: edgeList };
  }, [graph, visibleLayers, abstraction, layoutMode, hideUtilityNoise, searchQuery, selectedNodeId]);

  const selectedModule: GraphModule | undefined = useMemo(
    () => graph.modules.find((m) => m.id === selectedNodeId),
    [graph, selectedNodeId]
  );

  const selectedFn: ParsedFunction | undefined = useMemo(
    () => graph.functions.find((f) => f.id === selectedNodeId),
    [graph, selectedNodeId]
  );

  const selectedStore = useMemo(
    () => graph.dataStores.find((s) => s.id === selectedNodeId),
    [graph, selectedNodeId]
  );

  return (
    <>
    <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)_310px] lg:h-[calc(100dvh-var(--cm-dock-offset,76px))] lg:min-h-[540px]">
      {/* Left Filters Panel (PDF Screen 2) */}
      <aside className="min-h-0 border-b lg:border-b-0 lg:border-r border-indigo-400/15 bg-[#1c1712] p-4 overflow-y-auto space-y-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-300">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Architecture Controls</span>
          </div>
          <div className="relative mt-3">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Ask: where's the search?" aria-label="Search the map in plain language"
              className="w-full rounded-lg border border-indigo-400/20 bg-[#1c1712] pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>
          {searchQuery.trim() && (
            <ul className="mt-2 space-y-1" aria-label="Search matches">
              {searchGraph(graph, searchQuery, 6).map((hit) => (
                <li key={hit.id}>
                  <button
                    onClick={() => { setSelectedNodeId(hit.id); setSearchQuery(''); }}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-cyan-400/20 bg-cyan-500/5 px-2.5 py-1.5 text-left text-xs text-slate-200 transition hover:border-cyan-400/50 cursor-pointer"
                  >
                    <span className="truncate font-mono">{hit.label}</span>
                    <span className="shrink-0 text-[10px] uppercase text-cyan-300">{hit.kind}</span>
                  </button>
                </li>
              ))}
              {searchGraph(graph, searchQuery, 6).length === 0 && (
                <li className="px-1 py-1 text-[11px] text-slate-500">No matches in the parsed files.</li>
              )}
            </ul>
          )}
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Layers
          </h3>
          <div className="space-y-1.5">
            {ALL_LAYERS.map((layer) => (
              <label
                key={layer}
                className="flex items-center justify-between rounded-lg border border-indigo-400/10 bg-[#1a1511]/70 px-3 py-1.5 text-xs text-slate-200 cursor-pointer hover:border-indigo-400/35"
              >
                <span className="flex items-center gap-2 capitalize">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: LAYER_COLORS[layer] }} aria-hidden="true" />
                  <input
                    type="checkbox"
                    checked={visibleLayers[layer]}
                    onChange={() => toggleLayer(layer)}
                    className="accent-indigo-500 rounded"
                  />
                  {layer}
                </span>
                <span
                  className="font-mono text-[10px] text-slate-400"
                  title="Modules + data stores in this layer (matches canvas nodes)"
                >
                  {graph.modules.filter((m) => m.layer === layer).length +
                    graph.dataStores.filter((s) => s.layer === layer).length}
                </span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Abstraction Level
          </h3>
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-indigo-400/20 bg-[#120f0c] p-1">
            {(['system', 'module', 'function'] as const).map((lvl) => (
              <button
                key={lvl}
                onClick={() => setAbstraction(lvl)}
                className={`rounded-lg py-1.5 text-[11px] font-medium capitalize transition cursor-pointer ${
                  abstraction === lvl
                    ? 'bg-indigo-500 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Layout Engine
          </h3>
          <select
            value={layoutMode}
            onChange={(e) => setLayoutMode(e.target.value as 'stack' | 'atlas3d' | 'layered' | 'radial')}
            className="w-full rounded-lg border border-indigo-400/20 bg-[#1c1712] px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
          >
            <option value="stack">Glass Layer Stack</option>
            <option value="atlas3d">3D Atlas (terrain)</option>
            <option value="layered">Auto (Layered Architecture)</option>
            <option value="radial">Radial Topology</option>
          </select>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Intelligent Simplification
          </h3>
          <label className="flex items-center gap-2 rounded-lg border border-indigo-400/15 bg-[#1a1511]/70 px-3 py-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={hideUtilityNoise}
              onChange={(e) => setHideUtilityNoise(e.target.checked)}
              className="accent-indigo-500"
            />
            <span>Hide utility/config leaf noise</span>
          </label>
        </div>
      </aside>

      {/* Center Interactive Graph Canvas */}
      <div className="relative min-h-[440px] lg:min-h-0 bg-[var(--cm-surface-obsidian)]" data-lenis-prevent>
        <div className="pointer-events-none absolute left-4 top-3 z-10 flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-indigo-400/25 bg-[#14110e]/90 px-3 py-1 text-[11px] font-medium text-slate-200 backdrop-blur">
            {nodes.length} nodes · {edges.length} edges · {abstraction.toUpperCase()} view
          </span>
          <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300 backdrop-blur">
            Parser-verified
          </span>
        </div>

        {layoutMode === 'atlas3d' ? (
          <Suspense fallback={<div className="flex h-full min-h-[560px] items-center justify-center font-mono text-xs text-[#7c5837]">Loading 3D Atlas…</div>}>
            <Atlas3DView
              graph={graph}
              visibleLayers={visibleLayers}
              hideUtilityNoise={hideUtilityNoise}
              searchQuery={searchQuery}
              selectedNodeId={selectedNodeId}
              onSelect={setSelectedNodeId}
            />
          </Suspense>
        ) : layoutMode === 'stack' ? (
          <LayerStackView
            graph={graph}
            visibleLayers={visibleLayers}
            hideUtilityNoise={hideUtilityNoise}
            searchQuery={searchQuery}
            selectedNodeId={selectedNodeId}
            onSelect={setSelectedNodeId}
          />
        ) : (
        <ReactFlow
          key={`${layoutMode}-${abstraction}`}
          nodes={nodes}
          edges={edges}
          nodeTypes={graphNodeTypes}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          onNodeClick={(_, node) => setSelectedNodeId(node.id)}
          minZoom={0.25}
          maxZoom={2.2}
        >
          <Background color="rgba(122, 90, 55, 0.2)" gap={24} />
          <Controls />
          <MiniMap
            pannable
            zoomable
            style={{ width: 112, height: 78 }}
            nodeColor={(n) => {
              const l = (n.data as CodeNodeData)?.layer;
              if (l === 'presentation') return '#0e7a5c';
              if (l === 'data') return '#0e7a5c';
              if (l === 'external') return '#8a5a24';
              return '#7c5837';
            }}
          />
        </ReactFlow>
        )}
      </div>

      {/* Right Node Inspector Drawer */}
      <aside className="min-h-0 border-t lg:border-t-0 lg:border-l border-indigo-400/15 bg-[#1c1712] p-4 overflow-y-auto space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
            Component Inspector
          </span>
          <Eye className="h-4 w-4 text-slate-500" />
        </div>

        {selectedModule ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-indigo-400/25 bg-[#1c1712] p-3.5">
              <div className="text-sm font-bold text-white">{selectedModule.name}</div>
              <div className="mt-1 font-mono text-[11px] text-cyan-300 break-all">
                {selectedModule.file}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 text-[10px] uppercase text-indigo-200">
                  {selectedModule.layer} layer
                </span>
                <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                  {selectedModule.language}
                </span>
                <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                  {selectedModule.lineCount} lines
                </span>
              </div>

              <p className="mt-3 text-xs leading-relaxed text-slate-300">
                {explainModule(graph, selectedModule)}
              </p>
              <button
                onClick={() => onJumpToSource(selectedModule.file, 1)}
                className="mt-3 w-full flex items-center justify-center gap-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 py-2 text-xs font-semibold text-white transition cursor-pointer"
              >
                <Code2 className="h-3.5 w-3.5" />
                Open in Source Navigation
              </button>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Functions ({selectedModule.functions.length})
              </h4>
              <div className="space-y-1.5">
                {selectedModule.functions.map((fn) => (
                  <div
                    key={fn.id}
                    className="rounded-lg border border-indigo-400/15 bg-[#171410] p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-slate-100 truncate">
                        {fn.name}()
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        L{fn.line}–{fn.endLine}
                      </span>
                    </div>
                    <div className="mt-2 flex gap-1.5">
                      <button
                        onClick={() => onJumpToSource(fn.file, fn.line)}
                        className="flex-1 rounded-md border border-indigo-400/25 bg-white/5 py-1 text-[10px] text-indigo-200 hover:bg-indigo-500/20 cursor-pointer"
                      >
                        Source
                      </button>
                      <button
                        onClick={() => onInspectFunction(fn.id)}
                        className="flex-1 flex items-center justify-center gap-1 rounded-md border border-cyan-400/25 bg-cyan-500/10 py-1 text-[10px] text-cyan-200 hover:bg-cyan-500/20 cursor-pointer"
                      >
                        <GitFork className="h-3 w-3" /> Call Graph
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Dependencies
              </h4>
              <div className="space-y-1.5 text-xs">
                {graph.importEdges
                  .filter((e) => e.from === selectedModule.id || e.to === selectedModule.id)
                  .map((e) => (
                    <button
                      key={e.id}
                      onClick={() => onJumpToSource(e.file, e.line)}
                      className="w-full flex items-center justify-between rounded-lg border border-indigo-400/10 bg-[#171410] px-2.5 py-1.5 text-left hover:border-indigo-400/40 cursor-pointer"
                    >
                      <span className="truncate text-slate-200">
                        {e.fromModule} → {e.toModule}
                      </span>
                      <span className="font-mono text-[10px] text-cyan-300">L{e.line}</span>
                    </button>
                  ))}
              </div>
            </div>
          </div>
        ) : selectedFn ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-indigo-400/25 bg-[#1c1712] p-3.5">
              <div className="font-mono text-sm font-bold text-white">{selectedFn.name}()</div>
              <div className="mt-1 font-mono text-[11px] text-cyan-300">
                {selectedFn.file}:{selectedFn.line}–{selectedFn.endLine}
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-300">
                {explainFunction(graph, selectedFn)}
              </p>
              <div className="mt-3 flex flex-col gap-2">
                <button
                  onClick={() => onJumpToSource(selectedFn.file, selectedFn.line)}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-indigo-500 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Code2 className="h-3.5 w-3.5" /> Jump to Definition
                </button>
                <button
                  onClick={() => onInspectFunction(selectedFn.id)}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/10 py-2 text-xs font-semibold text-cyan-200 cursor-pointer"
                >
                  <GitFork className="h-3.5 w-3.5" /> Focus in Call Graph
                </button>
              </div>
            </div>
          </div>
        ) : selectedStore ? (
          <div className="rounded-xl border border-emerald-400/25 bg-[#1e1914] p-3.5 space-y-2">
            <div className="text-sm font-bold text-white">{selectedStore.name}</div>
            <div className="text-xs text-emerald-300">{selectedStore.kind}</div>
            <div className="space-y-1.5 pt-2">
              {selectedStore.referencedBy.map((ref, idx) => (
                <button
                  key={idx}
                  onClick={() => onJumpToSource(ref.file, ref.line)}
                  className="w-full flex items-center justify-between rounded-lg bg-black/25 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-black/40 cursor-pointer"
                >
                  <span className="font-mono text-[11px]">{ref.op}</span>
                  <span className="font-mono text-[10px] text-cyan-300 truncate max-w-[170px]">
                    {ref.file}:{ref.line}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-indigo-400/15 bg-[#171410] p-4 text-xs text-slate-400 space-y-2">
            <div className="flex items-center gap-2 text-slate-200 font-semibold">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              <span>Select any node</span>
            </div>
            <p>
              Click any module, layer, function, or database node on the canvas to inspect its
              dependencies and jump directly to source code.
            </p>
            <div className="pt-2 border-t border-indigo-400/10 space-y-1 text-[11px]">
              <div className="flex items-center gap-1.5 text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Solid edge: confirmed relationship
              </div>
              <div className="flex items-center gap-1.5 text-[#e0927b]">
                <AlertCircle className="h-3.5 w-3.5" /> Dashed coral: unresolved / dynamic
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
    <InsightsPanel graph={graph} onSelectNode={setSelectedNodeId} onJumpToSource={onJumpToSource} />
    </>
  );
}
