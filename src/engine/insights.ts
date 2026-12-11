import type { ArchLayer, CodeGraph, GraphModule, ParsedFunction } from './types';

/**
 * Graph-grounded insight helpers: plain-English explanations, natural-
 * language search, change-impact analysis, a guided learning tour and a
 * plain-language domain grouping. Everything here is deterministic and
 * local — derived only from the parsed graph, no external model calls,
 * no tokens spent, source never leaves the browser.
 */

const LAYER_PLAIN: Record<ArchLayer, string> = {
  presentation: 'the part people or other systems talk to first (screens, APIs, entry points)',
  business: 'the core rules and workflows of the system',
  data: 'where information is stored and retrieved',
  external: 'a boundary to an outside system or service',
};

export function explainModule(graph: CodeGraph, mod: GraphModule): string {
  // Exclude self-references: a module calling its own functions must not
  // read as "Called from X. It calls into X."
  const callers = new Set(
    graph.callEdges
      .filter((e) => e.toModule === mod.name && e.fromModule && e.fromModule !== mod.name)
      .map((e) => e.fromModule)
  );
  const callees = new Set(
    graph.callEdges
      .filter((e) => e.fromModule === mod.name && e.toModule && e.toModule !== mod.name)
      .map((e) => e.toModule)
  );
  const dataOps = graph.dataEdges.filter((e) => e.fromModule === mod.name).length;
  const parts = [
    `${mod.name} lives in the ${mod.layer} layer — ${LAYER_PLAIN[mod.layer]}.`,
    `It defines ${mod.functions.length} function${mod.functions.length === 1 ? '' : 's'} across ${mod.lineCount} lines (${mod.file}).`,
  ];
  if (callers.size) parts.push(`Called from ${[...callers].slice(0, 4).join(', ')}.`);
  if (callees.size) parts.push(`It calls into ${[...callees].slice(0, 4).join(', ')}.`);
  if (dataOps) parts.push(`It touches data stores in ${dataOps} place${dataOps === 1 ? '' : 's'}.`);
  return parts.join(' ');
}

export function explainFunction(graph: CodeGraph, fn: ParsedFunction): string {
  const callers = graph.callEdges.filter((e) => e.to === fn.id);
  const callees = graph.callEdges.filter((e) => e.from === fn.id);
  const parts = [
    `${fn.name}() is in the ${fn.layer} layer (${fn.file}:${fn.line}–${fn.endLine}).`,
  ];
  if (fn.isEntryPoint) parts.push('It is an entry point — execution can start here.');
  parts.push(
    callers.length
      ? `${callers.length} known caller${callers.length === 1 ? '' : 's'} reach it.`
      : 'No callers were found in the parsed files.'
  );
  parts.push(
    callees.length
      ? `It calls ${callees.length} other function${callees.length === 1 ? '' : 's'}.`
      : 'It calls nothing else in the parsed files.'
  );
  const inferred = [...callers, ...callees].filter((e) => e.certainty === 'inferred').length;
  if (inferred) {
    parts.push(
      `${inferred} of those links are inferred (ambiguous name match), so treat them as likely, not certain.`
    );
  }
  return parts.join(' ');
}

/** Strip question phrasing so "where's the search?" searches for "search". */
export function normalizeQuery(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/'s\b/g, '')
    .replace(/[?'"]/g, ' ')
    .replace(
      /\b(where|what|which|who|how|is|are|the|a|an|does|do|find|show|me|locate|handles?|handling|code|for|in|of|to)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export interface SearchHit {
  id: string;
  kind: 'module' | 'function' | 'store';
  label: string;
  detail: string;
  file?: string;
  line?: number;
}

export function searchGraph(graph: CodeGraph, rawQuery: string, limit = 12): SearchHit[] {
  const q = normalizeQuery(rawQuery);
  if (!q) return [];
  const tokens = q.split(' ').filter(Boolean);
  const score = (text: string) => {
    const t = text.toLowerCase();
    let s = 0;
    for (const tok of tokens) {
      if (t === tok) s += 10;
      else if (t.startsWith(tok)) s += 6;
      else if (t.includes(tok)) s += 4;
      else if (tok.length > 3 && t.includes(tok.slice(0, -1))) s += 1;
    }
    return s;
  };
  const hits: Array<SearchHit & { score: number }> = [];
  for (const m of graph.modules) {
    const s = Math.max(score(m.name), score(m.file));
    if (s) hits.push({ id: m.id, kind: 'module', label: m.name, detail: `${m.layer} · ${m.file}`, file: m.file, line: 1, score: s });
  }
  for (const f of graph.functions) {
    if (f.moduleId === 'mod:unresolved') continue;
    const s = Math.max(score(f.name), score(f.qualifiedName));
    if (s) hits.push({ id: f.id, kind: 'function', label: `${f.name}()`, detail: `${f.file}:${f.line}`, file: f.file, line: f.line, score: s });
  }
  for (const st of graph.dataStores) {
    const s = score(st.name);
    if (s) hits.push({ id: st.id, kind: 'store', label: st.name, detail: st.kind, score: s });
  }
  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score: _score, ...hit }) => hit);
}

export interface ImpactResult {
  targetLabel: string;
  /** Modules/functions that (transitively) depend on the target. */
  affected: Array<{ id: string; label: string; depth: number; file?: string; line?: number }>;
  maxDepth: number;
  risk: 'low' | 'medium' | 'high';
  note: string;
}

/** Reverse-dependency walk: everything a change to `targetId` can hit. */
export function changeImpact(graph: CodeGraph, targetId: string, maxDepth = 4): ImpactResult {
  const mod = graph.modules.find((m) => m.id === targetId);
  const fn = graph.functions.find((f) => f.id === targetId);
  const targetLabel = mod?.name ?? (fn ? `${fn.name}()` : targetId);

  // Seed set: the target itself, plus (for a module) its functions.
  const seed = new Set<string>([targetId]);
  if (mod) for (const f of mod.functions) seed.add(f.id);

  const edges = [...graph.callEdges, ...graph.importEdges];
  const visited = new Map<string, number>();
  let frontier = [...seed];
  for (let depth = 1; depth <= maxDepth; depth++) {
    const next: string[] = [];
    for (const e of edges) {
      if (frontier.includes(e.to) && !seed.has(e.from) && !visited.has(e.from)) {
        visited.set(e.from, depth);
        next.push(e.from);
      }
      // Module-level edges: a caller module of a seed function counts too.
      if (mod && e.toModule === mod.name && e.fromModule && e.fromModule !== mod.name) {
        const callerMod = graph.modules.find((m) => m.name === e.fromModule);
        if (callerMod && !visited.has(callerMod.id)) {
          visited.set(callerMod.id, depth);
          next.push(callerMod.id);
        }
      }
    }
    frontier = next;
    if (!frontier.length) break;
  }

  const labelOf = (id: string) => {
    const m = graph.modules.find((x) => x.id === id);
    if (m) return { label: m.name, file: m.file, line: 1 };
    const f = graph.functions.find((x) => x.id === id);
    if (f) return { label: `${f.name}()`, file: f.file, line: f.line };
    return { label: id };
  };
  const affected = [...visited.entries()]
    .map(([id, depth]) => ({ id, depth, ...labelOf(id) }))
    .sort((a, b) => a.depth - b.depth || a.label.localeCompare(b.label));
  const depthReached = affected.reduce((m, a) => Math.max(m, a.depth), 0);
  const risk = affected.length >= 12 || depthReached >= 3 ? 'high' : affected.length >= 4 ? 'medium' : 'low';
  return {
    targetLabel,
    affected,
    maxDepth: depthReached,
    risk,
    note:
      affected.length === 0
        ? 'Nothing in the parsed files depends on this — a change here looks contained. Dynamic or unresolved calls are not counted.'
        : `${affected.length} dependent${affected.length === 1 ? '' : 's'} within ${depthReached} hop${depthReached === 1 ? '' : 's'}. Inferred links are included; unresolved/dynamic calls cannot be traced.`,
  };
}

export interface TourStep {
  title: string;
  body: string;
  focusId?: string;
  file?: string;
  line?: number;
}


/**
 * Confirmed connections as drawn on the canvas: unique module->module and
 * module->store links. stats.confirmedEdges counts every raw edge
 * (imports + calls + data, duplicates included), which overstates what
 * the map shows (sample: 40 raw vs 29 drawn).
 */
export function confirmedConnectionCount(graph: CodeGraph): number {
  const seen = new Set<string>();
  for (const e of graph.importEdges) {
    if (e.certainty === 'confirmed' && e.from !== e.to) seen.add(`${e.from}->${e.to}`);
  }
  for (const e of graph.callEdges) {
    if (e.certainty !== 'confirmed' || !e.fromModule || !e.toModule) continue;
    if (e.fromModule === e.toModule) continue;
    seen.add(`mod:${e.fromModule}->mod:${e.toModule}`);
  }
  for (const e of graph.dataEdges) {
    if (e.certainty !== 'confirmed') continue;
    const storeId = e.from.startsWith('store:') ? e.from : e.to;
    seen.add(`mod:${e.fromModule}->${storeId}`);
  }
  return seen.size;
}

/** Guided walkthrough in learning order: entry → layers → flow → stores → risk. */
export function guidedTour(graph: CodeGraph): TourStep[] {
  const steps: TourStep[] = [];
  const byLayer = (layer: ArchLayer) => graph.modules.filter((m) => m.layer === layer);
  const entry = graph.functions.find((f) => f.isEntryPoint) ?? graph.workflow[0]
    ? graph.functions.find((f) => f.id === graph.workflow[0]?.fnId)
    : undefined;

  steps.push({
    title: `Start with the whole picture — ${graph.projectName}`,
    body: `${graph.stats.fileCount} files became ${graph.stats.moduleCount} modules and ${graph.stats.functionCount} functions, with ${confirmedConnectionCount(graph)} confirmed connections. Everything in this tour is read from that map.`,
  });
  if (entry) {
    steps.push({
      title: `Where it begins: ${entry.name}()`,
      body: explainFunction(graph, entry),
      focusId: entry.id,
      file: entry.file,
      line: entry.line,
    });
  }
  for (const layer of ['presentation', 'business', 'data', 'external'] as ArchLayer[]) {
    const mods = byLayer(layer);
    if (!mods.length) continue;
    steps.push({
      title: `The ${layer} layer (${mods.length} module${mods.length === 1 ? '' : 's'})`,
      body: `This is ${LAYER_PLAIN[layer]}. Key pieces: ${mods.slice(0, 4).map((m) => m.name).join(', ')}.`,
      focusId: mods[0].id,
      file: mods[0].file,
      line: 1,
    });
  }
  if (graph.workflow.length) {
    const flow = graph.workflow.slice(0, 5).map((w) => w.functionName).join(' → ');
    steps.push({
      title: 'Follow one request end to end',
      body: `The main traced flow runs ${flow}. Open Data Flow to see each hop with its file and line.`,
      focusId: graph.workflow[0].fnId,
      file: graph.workflow[0].file,
      line: graph.workflow[0].line,
    });
  }
  if (graph.dataStores.length) {
    steps.push({
      title: 'Where the data lives',
      body: `${graph.dataStores.map((s) => s.name).slice(0, 4).join(', ')} — ${graph.stats.dataOpsCount} read/write/API operation${graph.stats.dataOpsCount === 1 ? '' : 's'} point here.`,
      focusId: graph.dataStores[0].id,
    });
  }
  const busiest = [...graph.modules].sort(
    (a, b) =>
      graph.callEdges.filter((e) => e.toModule === b.name).length -
      graph.callEdges.filter((e) => e.toModule === a.name).length
  )[0];
  if (busiest) {
    const impact = changeImpact(graph, busiest.id);
    steps.push({
      title: `Handle with care: ${busiest.name}`,
      body: `The most-depended-on module. Changing it can reach ${impact.affected.length} dependents (${impact.risk} risk). Check the impact panel before editing it.`,
      focusId: busiest.id,
      file: busiest.file,
      line: 1,
    });
  }
  if (graph.stats.unresolvedEdges || graph.stats.inferredEdges) {
    steps.push({
      title: 'What the map cannot promise',
      body: `${graph.stats.inferredEdges} links are inferred from ambiguous names and ${graph.stats.unresolvedEdges} calls are dynamic/unresolved. They are labelled on the map — never silently guessed.`,
    });
  }
  steps.push({
    title: 'You have the shape of it',
    body: 'Use search to jump to any piece, click a node for a plain-English card, and ask the AI view workflow or impact questions — all answered locally from this graph.',
  });
  return steps;
}

const DOMAIN_HINTS: Array<{ domain: string; pattern: RegExp }> = [
  { domain: 'Accounts & identity', pattern: /user|account|customer|auth|login|session/i },
  { domain: 'Orders & transactions', pattern: /order|transaction|checkout|cart|booking/i },
  { domain: 'Payments & money', pattern: /pay|billing|invoice|ledger|risk|price/i },
  { domain: 'Catalogue & inventory', pattern: /product|inventory|stock|catalog|item/i },
  { domain: 'Search & discovery', pattern: /search|index|query|recommend/i },
  { domain: 'Data & storage', pattern: /db|database|repo|store|persist|dao/i },
  { domain: 'Interface & API', pattern: /api|controller|route|handler|screen|view|ui/i },
  { domain: 'Platform & utilities', pattern: /config|util|helper|common|core|main|app/i },
];

export interface DomainGroup {
  domain: string;
  modules: GraphModule[];
}

/** Plain-language business/domain grouping, by name hints + layer fallback. */
export function domainGroups(graph: CodeGraph): DomainGroup[] {
  const groups = new Map<string, GraphModule[]>();
  for (const mod of graph.modules) {
    const hint = DOMAIN_HINTS.find((h) => h.pattern.test(`${mod.name} ${mod.file}`));
    const domain =
      hint?.domain ??
      (mod.layer === 'data'
        ? 'Data & storage'
        : mod.layer === 'presentation'
          ? 'Interface & API'
          : mod.layer === 'external'
            ? 'Outside systems'
            : 'Core logic');
    groups.set(domain, [...(groups.get(domain) ?? []), mod]);
  }
  return [...groups.entries()]
    .map(([domain, modules]) => ({ domain, modules }))
    .sort((a, b) => b.modules.length - a.modules.length);
}

export function mappedCounters(graph: CodeGraph) {
  return {
    files: graph.stats.fileCount,
    pieces: graph.stats.moduleCount + graph.stats.functionCount + graph.dataStores.length,
    connections:
      graph.importEdges.length + graph.callEdges.length + graph.dataEdges.length,
  };
}
