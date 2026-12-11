import { useEffect, useMemo, useRef, useState } from 'react';
import type { ArchLayer, CodeGraph } from '../../engine/types';
import { normalizeQuery } from '../../engine/insights';
import { gsap } from '../../motion/gsap';

/**
 * LayerStackView — architecture as a stack of translucent glass planes.
 * Original implementation: one perspective-tilted plane per architecture
 * layer, glowing nodes for the modules/stores living on that plane, and
 * curved light-lines for the real import / call / data relationships
 * between them. Hover or focus a node to isolate its connections;
 * click to inspect it in the side panel.
 */

export const STACK_LAYER_COLORS: Record<ArchLayer, string> = {
  presentation: '#b98d5f',
  business: '#c07f3e',
  data: '#1f9d74',
  external: '#b4654f',
};

/** Darker variants so nodes/labels read on the cream planes by default. */
const STACK_LAYER_DARK: Record<ArchLayer, string> = {
  presentation: '#8a6231',
  business: '#96590f',
  data: '#0e7a5c',
  external: '#9c4a33',
};

const LAYER_ORDER: ArchLayer[] = ['presentation', 'business', 'data', 'external'];
const LAYER_TITLES: Record<ArchLayer, string> = {
  presentation: 'Presentation',
  business: 'Business Logic',
  data: 'Data',
  external: 'External',
};

const W = 980;
const H = 780;
const MAX_NODES_PER_PLANE = 14;
const MAX_EDGES = 72;

interface StackNode {
  id: string;
  label: string;
  sub: string;
  layer: ArchLayer;
  x: number;
  y: number;
  r: number;
  kind: 'module' | 'store';
}

interface StackEdge {
  id: string;
  from: string;
  to: string;
  color: string;
  dashed: boolean;
}

/** Deterministic 0..1 from a string, so node layout is stable per project. */
function seeded(text: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

/** Plane geometry: a slanted parallelogram, like a sheet of glass in perspective. */
function planePoints(index: number) {
  const y = 64 + index * 158;
  return {
    y,
    points: `196,${y + 44} 742,${y} 896,${y + 66} 350,${y + 112}`,
    // bilinear corners for placing nodes on the sheet
    tl: { x: 196, y: y + 44 },
    tr: { x: 742, y },
    br: { x: 896, y: y + 66 },
    bl: { x: 350, y: y + 112 },
  };
}

function pointOnPlane(index: number, u: number, v: number) {
  const p = planePoints(index);
  const topX = p.tl.x + (p.tr.x - p.tl.x) * u;
  const topY = p.tl.y + (p.tr.y - p.tl.y) * u;
  const botX = p.bl.x + (p.br.x - p.bl.x) * u;
  const botY = p.bl.y + (p.br.y - p.bl.y) * u;
  return { x: topX + (botX - topX) * v, y: topY + (botY - topY) * v };
}

interface LayerStackViewProps {
  graph: CodeGraph;
  visibleLayers: Record<ArchLayer, boolean>;
  hideUtilityNoise: boolean;
  searchQuery: string;
  selectedNodeId: string | null;
  onSelect: (id: string) => void;
}

export function LayerStackView({
  graph,
  visibleLayers,
  hideUtilityNoise,
  searchQuery,
  selectedNodeId,
  onSelect,
}: LayerStackViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [hoverLayer, setHoverLayer] = useState<ArchLayer | null>(null);
  const q = normalizeQuery(searchQuery);

  const { planes, nodes, edges, hiddenCounts } = useMemo(() => {
    const layers = LAYER_ORDER.filter((l) => visibleLayers[l]);
    const nodeList: StackNode[] = [];
    const hidden: Partial<Record<ArchLayer, number>> = {};

    layers.forEach((layer, planeIdx) => {
      const mods = graph.modules.filter(
        (m) =>
          m.layer === layer &&
          !(hideUtilityNoise && /util|config|helper/i.test(m.name))
      );
      const stores = graph.dataStores.filter((s) => s.layer === layer);
      const items = [
        ...mods.map((m) => ({
          id: m.id,
          label: m.name,
          sub: m.file,
          weight: m.functions.length,
          kind: 'module' as const,
        })),
        ...stores.map((s) => ({
          id: s.id,
          label: s.name,
          sub: s.kind,
          weight: s.referencedBy.length,
          kind: 'store' as const,
        })),
      ].sort((a, b) => b.weight - a.weight);

      hidden[layer] = Math.max(0, items.length - MAX_NODES_PER_PLANE);
      items.slice(0, MAX_NODES_PER_PLANE).forEach((item, i) => {
        // Spread nodes across the sheet; seeded jitter keeps it organic but stable.
        const u = 0.08 + 0.84 * ((i + 0.5) / Math.max(1, Math.min(items.length, MAX_NODES_PER_PLANE)));
        const v = 0.22 + 0.56 * seeded(item.id, 7);
        const pos = pointOnPlane(planeIdx, Math.min(0.95, u + (seeded(item.id, 13) - 0.5) * 0.05), v);
        nodeList.push({
          id: item.id,
          label: item.label,
          sub: item.sub,
          layer,
          x: pos.x,
          y: pos.y,
          r: Math.min(11, 4.5 + Math.sqrt(item.weight) * 1.6),
          kind: item.kind,
        });
      });
    });

    const nodeIds = new Set(nodeList.map((n) => n.id));
    const edgeList: StackEdge[] = [];
    const seen = new Set<string>();
    const push = (from: string, to: string, color: string, dashed: boolean) => {
      if (from === to || !nodeIds.has(from) || !nodeIds.has(to)) return;
      const key = `${from}->${to}`;
      if (seen.has(key)) return;
      seen.add(key);
      edgeList.push({ id: key, from, to, color, dashed });
    };

    for (const e of graph.callEdges) {
      if (e.fromModule && e.toModule) {
        push(
          `mod:${e.fromModule}`,
          `mod:${e.toModule}`,
          e.certainty === 'unresolved' ? '#b3402a' : '#7c5837',
          e.certainty !== 'confirmed'
        );
      }
    }
    for (const e of graph.importEdges) push(e.from, e.to, '#8a6231', true);
    for (const e of graph.dataEdges) {
      const storeId = e.from.startsWith('store:') ? e.from : e.to;
      const modId = `mod:${e.fromModule}`;
      if (e.from.startsWith('store:')) push(storeId, modId, '#0e7a5c', false);
      else push(modId, storeId, e.label === 'WRITE' ? '#b3402a' : '#0e7a5c', false);
    }

    return {
      planes: layers,
      nodes: nodeList,
      edges: edgeList.slice(0, MAX_EDGES),
      hiddenCounts: hidden,
    };
  }, [graph, visibleLayers, hideUtilityNoise]);

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const focusId = hoverId ?? selectedNodeId;
  const connected = useMemo(() => {
    if (!focusId || !nodeById.has(focusId)) return null;
    const set = new Set<string>([focusId]);
    for (const e of edges) {
      if (e.from === focusId) set.add(e.to);
      if (e.to === focusId) set.add(e.from);
    }
    return set;
  }, [focusId, edges, nodeById]);

  // Entrance: planes settle in from above, light-lines fade up after.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = gsap.context(() => {
      gsap.from('.stack-plane', {
        y: -46,
        opacity: 0,
        duration: 0.9,
        stagger: 0.14,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.stack-edge', {
        opacity: 0,
        duration: 1.1,
        delay: 0.45,
        stagger: { amount: 0.5, from: 'random' },
        ease: 'power2.out',
        clearProps: 'opacity',
      });
      gsap.from('.stack-node', {
        scale: 0,
        transformOrigin: 'center',
        duration: 0.55,
        delay: 0.3,
        stagger: { amount: 0.6, from: 'random' },
        ease: 'back.out(2.2)',
        clearProps: 'transform',
      });
    }, root);
    return () => ctx.revert();
  }, [graph.projectId, planes.length]);

  const hoverNode = hoverId ? nodeById.get(hoverId) : undefined;

  return (
    <div ref={rootRef} className="relative h-full min-h-[620px] w-full overflow-hidden bg-[#f3ead9]">
      {/* ambient glow backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 70% 42% at 55% 12%, rgba(94, 212, 169, 0.13), transparent 65%),' +
            'radial-gradient(ellipse 65% 40% at 50% 52%, rgba(218, 191, 177, 0.10), transparent 65%),' +
            'radial-gradient(ellipse 60% 36% at 55% 92%, rgba(208, 163, 94, 0.10), transparent 65%)',
        }}
      />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="relative h-full w-full"
        role="img"
        aria-label={`Layered architecture stack for ${graph.projectName}: ${planes
          .map((l) => LAYER_TITLES[l])
          .join(', ')}`}
        onMouseLeave={() => {
          setHoverId(null);
          setHoverLayer(null);
        }}
      >
        <defs>
          {planes.map((layer) => (
            <linearGradient key={layer} id={`stack-grad-${layer}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={STACK_LAYER_COLORS[layer]} stopOpacity="0.48" />
              <stop offset="55%" stopColor={STACK_LAYER_COLORS[layer]} stopOpacity="0.24" />
              <stop offset="100%" stopColor={STACK_LAYER_COLORS[layer]} stopOpacity="0.38" />
            </linearGradient>
          ))}
          <filter id="stack-glow" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* glass planes */}
        {planes.map((layer, i) => {
          const p = planePoints(i);
          const color = STACK_LAYER_COLORS[layer];
          const count = graph.modules.filter((m) => m.layer === layer).length;
          const storeCount = graph.dataStores.filter((s) => s.layer === layer).length;
          const dimmed = hoverLayer !== null && hoverLayer !== layer && !hoverId;
          return (
            <g
              key={layer}
              className="stack-plane"
              opacity={dimmed ? 0.45 : 1}
              style={{ transition: 'opacity 0.35s ease' }}
              onMouseEnter={() => setHoverLayer(layer)}
            >
              {/* soft under-glow / thickness */}
              <polygon points={p.points} fill={color} opacity="0.10" transform="translate(0 14)" filter="url(#stack-glow)" />
              <polygon
                points={p.points}
                fill={`url(#stack-grad-${layer})`}
                stroke={color}
                strokeOpacity={hoverLayer === layer ? 0.95 : 0.8}
                strokeWidth={hoverLayer === layer ? 2 : 1.5}
                style={{ cursor: 'pointer', transition: 'stroke-opacity 0.25s ease' }}
                onClick={() => {
                  const first = nodes.find((n) => n.layer === layer);
                  if (first) onSelect(first.id);
                }}
              >
                <title>{`${LAYER_TITLES[layer]} layer — ${count} modules. Click to inspect.`}</title>
              </polygon>
              {/* label rail */}
              <text x="28" y={p.y + 58} fill={STACK_LAYER_DARK[layer]} fontSize="18" fontWeight="800" letterSpacing="0.04em">
                {LAYER_TITLES[layer]}
              </text>
              <text x="28" y={p.y + 80} fill="#463a2c" fontSize="12.5" fontWeight="600">
                {count} {count === 1 ? 'module' : 'modules'}{storeCount ? ` · ${storeCount} store${storeCount === 1 ? '' : 's'}` : ''}
                {hiddenCounts[layer] ? ` · +${hiddenCounts[layer]} more` : ''}
              </text>
              <line x1="28" y1={p.y + 92} x2="168" y2={p.y + 92} stroke={color} strokeOpacity="0.4" strokeWidth="1" />
            </g>
          );
        })}

        {/* curved light-lines between related nodes */}
        {edges.map((e) => {
          const a = nodeById.get(e.from);
          const b = nodeById.get(e.to);
          if (!a || !b) return null;
          const active = connected !== null && (e.from === focusId || e.to === focusId);
          const dimmed = connected !== null && !active;
          const midY = (a.y + b.y) / 2;
          const bow = Math.max(28, Math.abs(b.y - a.y) * 0.35);
          const d = `M ${a.x} ${a.y} C ${a.x} ${midY + (a.y < b.y ? bow : -bow)}, ${b.x} ${midY + (a.y < b.y ? -bow : bow)}, ${b.x} ${b.y}`;
          return (
            <path
              key={e.id}
              className="stack-edge"
              d={d}
              fill="none"
              stroke={e.color}
              strokeWidth={active ? 2.4 : 1.5}
              strokeOpacity={dimmed ? 0.06 : active ? 0.95 : 0.58}
              strokeDasharray={e.dashed ? '4 5' : undefined}
              filter={active ? 'url(#stack-glow)' : undefined}
              style={{ transition: 'stroke-opacity 0.3s ease, stroke-width 0.3s ease' }}
            />
          );
        })}

        {/* glowing module / store nodes */}
        {nodes.map((n) => {
          const color = STACK_LAYER_DARK[n.layer];
          const isFocus = focusId === n.id;
          const dimmed = connected !== null && !connected.has(n.id);
          const searchHit = q !== '' && n.label.toLowerCase().includes(q);
          return (
            <g
              key={n.id}
              className="stack-node"
              role="button"
              tabIndex={0}
              aria-label={`${n.label}, ${LAYER_TITLES[n.layer]} layer`}
              opacity={dimmed ? 0.18 : 1}
              style={{ cursor: 'pointer', transition: 'opacity 0.3s ease', outline: 'none' }}
              onMouseEnter={() => {
                setHoverId(n.id);
                setHoverLayer(n.layer);
              }}
              onMouseLeave={() => setHoverId(null)}
              onFocus={() => setHoverId(n.id)}
              onBlur={() => setHoverId(null)}
              onClick={() => onSelect(n.id)}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter' || ev.key === ' ') {
                  ev.preventDefault();
                  onSelect(n.id);
                }
              }}
            >
              <title>{`${n.label} — ${n.sub}`}</title>
              <circle cx={n.x} cy={n.y} r={n.r + 7} fill={color} opacity={isFocus || searchHit ? 0.3 : 0.12} filter="url(#stack-glow)" />
              <circle
                cx={n.x}
                cy={n.y}
                r={isFocus ? n.r + 2.5 : n.r}
                fill={color}
                fillOpacity={0.96}
                stroke={searchHit ? '#2b2118' : '#fffaf0'}
                strokeWidth={isFocus || searchHit ? 2.4 : 1.6}
                style={{ transition: 'r 0.2s ease' }}
              />
              <circle cx={n.x} cy={n.y} r={Math.max(1.6, n.r * 0.32)} fill="#ffffff" opacity="0.95" />
              <text
                x={n.x}
                y={n.y - n.r - 9}
                textAnchor="middle"
                fill="#2b2118"
                fontSize={isFocus || searchHit ? 13 : 11}
                fontWeight={isFocus || searchHit ? 700 : 600}
                style={{ paintOrder: 'stroke', stroke: '#f7f1e6', strokeWidth: 4, pointerEvents: 'none' }}
              >
                {n.label.length > 22 ? `${n.label.slice(0, 21)}…` : n.label}
              </text>
            </g>
          );
        })}

        <text x={W / 2} y={H - 18} textAnchor="middle" fill="#463a2c" fontSize="13" fontWeight="600">
          {graph.projectName} — every plane is a layer, every light is a module, every line is a real
          import, call or data flow. Hover to trace, click to inspect.
        </text>
      </svg>

      {/* hover readout */}
      <div
        aria-live="polite"
        className={`pointer-events-none absolute bottom-4 left-4 max-w-[320px] rounded-xl border border-[rgba(122,90,55,0.3)] bg-[#181410]/90 px-3.5 py-2.5 backdrop-blur transition-opacity duration-200 ${
          hoverNode ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {hoverNode && (
          <>
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ background: STACK_LAYER_COLORS[hoverNode.layer] }}
                aria-hidden="true"
              />
              <span className="truncate text-sm font-semibold text-white">{hoverNode.label}</span>
              <span className="shrink-0 text-[10px] uppercase tracking-wider text-slate-400">
                {LAYER_TITLES[hoverNode.layer]}
              </span>
            </div>
            <div className="mt-0.5 truncate font-mono text-[11px] text-cyan-300">{hoverNode.sub}</div>
            <div className="mt-1 text-[11px] text-slate-400">
              {edges.filter((e) => e.from === hoverNode.id || e.to === hoverNode.id).length}{' '}
              connections lit — click to inspect
            </div>
          </>
        )}
      </div>
    </div>
  );
}
