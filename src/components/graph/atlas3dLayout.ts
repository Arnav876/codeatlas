import type { ArchLayer, CodeGraph } from '../../engine/types';

export const ATLAS_LAYER_ORDER: ArchLayer[] = ['presentation', 'business', 'data', 'external'];
export const ATLAS_MAX_NODES = 48;
export const ATLAS_MAX_EDGES = 90;

export interface AtlasNode {
  id: string;
  label: string;
  sub: string;
  layer: ArchLayer;
  kind: 'module' | 'store';
  weight: number;
  position: [number, number, number];
}
export interface AtlasEdge {
  id: string;
  from: string;
  to: string;
  kind: string;
  certainty: string;
}
export interface AtlasLayout {
  nodes: AtlasNode[];
  edges: AtlasEdge[];
  hiddenCount: number;
  truncatedEdges: number;
}

function seeded(text: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

/** Pure, deterministic layout: one terrain strip per architecture layer. */
export function buildAtlasLayout(
  graph: CodeGraph,
  visibleLayers: Record<ArchLayer, boolean>,
  hideUtilityNoise: boolean,
): AtlasLayout {
  const layers = ATLAS_LAYER_ORDER.filter((l) => visibleLayers[l]);
  const all: Omit<AtlasNode, 'position'>[] = [];
  for (const layer of layers) {
    for (const m of graph.modules) {
      if (m.layer !== layer) continue;
      if (hideUtilityNoise && /util|config|helper/i.test(m.name)) continue;
      all.push({ id: m.id, label: m.name, sub: m.file, layer, kind: 'module', weight: m.functions.length });
    }
    for (const s of graph.dataStores) {
      if (s.layer !== layer) continue;
      all.push({ id: s.id, label: s.name, sub: `${s.referencedBy.length} operation${s.referencedBy.length === 1 ? '' : 's'}`, layer, kind: 'store', weight: s.referencedBy.length });
    }
  }
  const sorted = [...all].sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label));
  const kept = sorted.slice(0, ATLAS_MAX_NODES);
  const byLayer = new Map<ArchLayer, typeof kept>();
  for (const n of kept) byLayer.set(n.layer, [...(byLayer.get(n.layer) ?? []), n]);

  const nodes: AtlasNode[] = [];
  layers.forEach((layer, li) => {
    const list = (byLayer.get(layer) ?? []).sort((a, b) => a.label.localeCompare(b.label));
    const cols = Math.max(1, Math.ceil(Math.sqrt(list.length * 2.2)));
    list.forEach((n, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const rows = Math.ceil(list.length / cols);
      const x = cols === 1 ? 0 : -8.5 + (col / (cols - 1)) * 17;
      const z = (li - (layers.length - 1) / 2) * 5.2 + (row - (rows - 1) / 2) * 1.55 + (seeded(n.id, 7) - 0.5) * 0.5;
      nodes.push({ ...n, position: [x + (seeded(n.id, 3) - 0.5) * 0.6, 0.55 + Math.min(1.1, n.weight * 0.09), z] });
    });
  });

  const ids = new Set(nodes.map((n) => n.id));
  const seen = new Set<string>();
  const edges: AtlasEdge[] = [];
  let truncatedEdges = 0;
  const raw = [
    ...graph.importEdges.map((e) => ({ ...e, from: e.from, to: e.to })),
    ...graph.callEdges,
    ...graph.dataEdges,
  ];
  const byName = new Map(nodes.map((n) => [n.label, n.id]));
  const resolve = (idOrName?: string) =>
    idOrName ? (ids.has(idOrName) ? idOrName : byName.get(idOrName) ?? byName.get(idOrName.replace(/^mod:/, ''))) : undefined;
  for (const e of raw) {
    const fromFn = graph.functions.find((f) => f.id === e.from);
    const toFn = graph.functions.find((f) => f.id === e.to);
    const f = resolve(e.from) ?? resolve(fromFn?.moduleId) ?? resolve(e.fromModule);
    const t = resolve(e.to) ?? resolve(toFn?.moduleId) ?? resolve(e.toModule);
    if (!f || !t || f === t || !ids.has(f) || !ids.has(t)) continue;
    const key = `${f}->${t}:${e.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (edges.length >= ATLAS_MAX_EDGES) { truncatedEdges++; continue; }
    edges.push({ id: key, from: f, to: t, kind: e.kind, certainty: e.certainty });
  }
  return { nodes, edges, hiddenCount: all.length - kept.length, truncatedEdges };
}
