import type { CodeGraph, GraphEdge } from '../types';
import { retrieveChunks, type RagIndex } from '../rag';
import { changeImpact, searchGraph } from '../insights';
import { isSensitivePath, redactSecrets } from './redact';

/**
 * Agent tools: thin wrappers over the existing RAG index and code graph.
 * Every result is redacted, size-capped, and carries file:line refs so
 * the model's final citations can be verified against what it was shown.
 */

export interface CitationRef {
  file: string;
  line: number;
  endLine?: number;
  label: string;
}

export interface ToolResult {
  tool: string;
  /** One-line human summary for the step trace. */
  summary: string;
  /** Text handed back to the model. */
  text: string;
  refs: CitationRef[];
  resultCount: number;
}

export interface AgentTools {
  execute(name: string, args: Record<string, unknown>): Promise<ToolResult>;
}

export const TOOL_DESCRIPTIONS = [
  '- search_code {"query": string, "topK"?: number} — hybrid RAG search over function/class chunks; returns code with [file:start-end] refs. Start here for behaviour questions.',
  '- find_symbol {"name": string} — locate a function/module/class by name; returns signatures and locations.',
  '- get_dependencies {"name": string} — callers, callees, imports, data ops and reverse-dependency impact for a function or module.',
  '- get_code {"file": string, "startLine"?: number, "endLine"?: number} — read an exact line range (max 120 lines).',
  '- architecture_summary {} — layers, module counts, entry points, data stores.',
  '- static_checks {} — unresolved and inferred call edges the parser already found (possible dead/dynamic code, not proof of bugs).',
].join('\n');

const MAX_CHUNK_CHARS = 1800;
const MAX_TOOL_CHARS = 9000;

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n…[truncated]` : text;
}

function strArg(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  return typeof v === 'string' ? v.trim() : '';
}

function numArg(args: Record<string, unknown>, key: string): number | undefined {
  const v = args[key];
  return typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : undefined;
}

function refOf(file: string, line: number, endLine?: number): CitationRef {
  return {
    file,
    line,
    endLine,
    label: endLine && endLine !== line ? `${file}:${line}-${endLine}` : `${file}:${line}`,
  };
}

export function createAgentTools(graph: CodeGraph, ragIndex: RagIndex): AgentTools {
  const fnById = new Map(graph.functions.map((f) => [f.id, f]));
  const modById = new Map(graph.modules.map((m) => [m.id, m]));

  const labelOf = (id: string): string => {
    const fn = fnById.get(id);
    if (fn) return `${fn.qualifiedName} [${fn.file}:${fn.line}]`;
    const mod = modById.get(id);
    if (mod) return `${mod.name} [${mod.file}:1]`;
    return id;
  };

  async function searchCode(args: Record<string, unknown>): Promise<ToolResult> {
    const query = strArg(args, 'query');
    if (!query) return empty('search_code', 'search_code needs a non-empty "query".');
    const topK = Math.min(8, Math.max(1, numArg(args, 'topK') ?? 5));
    const hits = (await retrieveChunks(ragIndex, query, topK)).filter(
      (h) => !isSensitivePath(h.chunk.file),
    );
    if (hits.length === 0) {
      return {
        tool: 'search_code',
        summary: `search_code "${query}" — no matches`,
        text: `No code chunks matched "${query}" well enough. Try different keywords or find_symbol.`,
        refs: [],
        resultCount: 0,
      };
    }
    const refs = hits.map((h) => refOf(h.chunk.file, h.chunk.startLine, h.chunk.endLine));
    const body = hits
      .map(
        (h, i) =>
          `--- [${refs[i].label}] ${h.chunk.title} (${h.chunk.layer}, score ${h.score.toFixed(2)})\n${truncate(redactSecrets(h.chunk.content), MAX_CHUNK_CHARS)}`,
      )
      .join('\n\n');
    return {
      tool: 'search_code',
      summary: `search_code "${query}" — ${hits.length} chunk${hits.length === 1 ? '' : 's'}`,
      text: truncate(body, MAX_TOOL_CHARS),
      refs,
      resultCount: hits.length,
    };
  }

  function findSymbol(args: Record<string, unknown>): ToolResult {
    const name = strArg(args, 'name');
    if (!name) return empty('find_symbol', 'find_symbol needs a "name".');
    const hits = searchGraph(graph, name, 10).filter(
      (h) => !h.file || !isSensitivePath(h.file),
    );
    if (hits.length === 0) {
      return {
        tool: 'find_symbol',
        summary: `find_symbol "${name}" — not found`,
        text: `No symbol matching "${name}" in the parsed graph. It may be external, dynamic, or in an unparsed file.`,
        refs: [],
        resultCount: 0,
      };
    }
    const refs: CitationRef[] = [];
    const lines = hits.map((h) => {
      const fn = fnById.get(h.id);
      if (h.file && h.line) refs.push(refOf(h.file, h.line, fn?.endLine));
      const sig = fn ? ` — ${fn.signature}` : '';
      const loc = h.file ? ` [${h.file}:${h.line ?? 1}]` : '';
      return `- ${h.kind} ${h.label}${loc} (${h.detail})${sig}`;
    });
    return {
      tool: 'find_symbol',
      summary: `find_symbol "${name}" — ${hits.length} match${hits.length === 1 ? '' : 'es'}`,
      text: truncate(lines.join('\n'), MAX_TOOL_CHARS),
      refs,
      resultCount: hits.length,
    };
  }

  function edgeLines(edges: GraphEdge[], direction: 'from' | 'to', refs: CitationRef[]): string[] {
    return edges.slice(0, 20).map((e) => {
      if (!isSensitivePath(e.file)) refs.push(refOf(e.file, e.line));
      const other = direction === 'from' ? e.from : e.to;
      return `- ${labelOf(other)} (${e.kind.toLowerCase()}, ${e.certainty}) at [${e.file}:${e.line}]`;
    });
  }

  function getDependencies(args: Record<string, unknown>): ToolResult {
    const name = strArg(args, 'name');
    if (!name) return empty('get_dependencies', 'get_dependencies needs a "name".');
    const hit = searchGraph(graph, name, 5).find((h) => h.kind !== 'store');
    if (!hit) {
      return {
        tool: 'get_dependencies',
        summary: `get_dependencies "${name}" — not found`,
        text: `No function or module matching "${name}". Use find_symbol or search_code first.`,
        refs: [],
        resultCount: 0,
      };
    }
    const mod = modById.get(hit.id);
    const fnIds = new Set<string>([hit.id]);
    if (mod) for (const f of mod.functions) fnIds.add(f.id);
    const refs: CitationRef[] = [];
    if (hit.file) refs.push(refOf(hit.file, hit.line ?? 1));

    const callers = graph.callEdges.filter((e) => fnIds.has(e.to));
    const callees = graph.callEdges.filter((e) => fnIds.has(e.from));
    const imports = graph.importEdges.filter(
      (e) => e.from === hit.id || (mod && e.fromModule === mod.name),
    );
    const importedBy = graph.importEdges.filter(
      (e) => e.to === hit.id || (mod && e.toModule === mod.name),
    );
    const dataOps = graph.dataEdges.filter((e) => fnIds.has(e.from));
    const impact = changeImpact(graph, hit.id);

    const sections: string[] = [
      `Target: ${hit.label}${hit.file ? ` [${hit.file}:${hit.line ?? 1}]` : ''} (${hit.detail})`,
    ];
    const add = (title: string, edges: GraphEdge[], dir: 'from' | 'to') => {
      sections.push(
        `${title} (${edges.length}):\n${edges.length ? edgeLines(edges, dir, refs).join('\n') : '- none found'}`,
      );
    };
    add('Callers', callers, 'from');
    add('Callees', callees, 'to');
    add('Imports', imports, 'to');
    add('Imported by', importedBy, 'from');
    add('Data operations', dataOps, 'to');
    sections.push(
      `Change impact: risk ${impact.risk}; ${impact.affected.length} dependent(s) within ${impact.maxDepth} hop(s). ${impact.note}`,
    );
    if (impact.affected.length) {
      sections.push(
        impact.affected
          .slice(0, 15)
          .map((a) => {
            if (a.file && a.line && !isSensitivePath(a.file)) refs.push(refOf(a.file, a.line));
            return `- depth ${a.depth}: ${a.label}${a.file ? ` [${a.file}:${a.line ?? 1}]` : ''}`;
          })
          .join('\n'),
      );
    }
    const count = callers.length + callees.length + imports.length + importedBy.length + dataOps.length;
    return {
      tool: 'get_dependencies',
      summary: `get_dependencies "${hit.label}" — ${count} edge${count === 1 ? '' : 's'}, impact ${impact.risk}`,
      text: truncate(sections.join('\n\n'), MAX_TOOL_CHARS),
      refs,
      resultCount: count,
    };
  }

  function getCode(args: Record<string, unknown>): ToolResult {
    const file = strArg(args, 'file');
    if (!file) return empty('get_code', 'get_code needs a "file".');
    if (isSensitivePath(file)) {
      return {
        tool: 'get_code',
        summary: `get_code ${file} — refused (sensitive file)`,
        text: `Refused: ${file} looks like a credential/env file and is never sent to a provider.`,
        refs: [],
        resultCount: 0,
      };
    }
    const exact = graph.files[file];
    const resolved =
      exact !== undefined
        ? file
        : Object.keys(graph.files).find(
            (p) => p.endsWith(`/${file}`) || file.endsWith(`/${p}`),
          );
    if (!resolved || isSensitivePath(resolved)) {
      return {
        tool: 'get_code',
        summary: `get_code ${file} — not in loaded codebase`,
        text: `File "${file}" is not in the loaded codebase. Use search_code to find the right path.`,
        refs: [],
        resultCount: 0,
      };
    }
    const allLines = graph.files[resolved].split('\n');
    const start = Math.max(1, numArg(args, 'startLine') ?? 1);
    const requestedEnd = numArg(args, 'endLine') ?? start + 119;
    const end = Math.min(allLines.length, start + 119, Math.max(start, requestedEnd));
    const numbered = allLines
      .slice(start - 1, end)
      .map((line, i) => `${start + i}: ${line}`)
      .join('\n');
    return {
      tool: 'get_code',
      summary: `get_code ${resolved}:${start}-${end}`,
      text: truncate(
        `[${resolved}:${start}-${end}]\n${redactSecrets(numbered)}`,
        MAX_TOOL_CHARS,
      ),
      refs: [refOf(resolved, start, end)],
      resultCount: end - start + 1,
    };
  }

  function architectureSummary(): ToolResult {
    const layers = ['presentation', 'business', 'data', 'external'] as const;
    const refs: CitationRef[] = [];
    const sections = [
      `Project: ${graph.projectName} (${graph.primaryLanguage}, ${graph.stats.fileCount} files, ${graph.stats.moduleCount} modules, ${graph.stats.functionCount} functions)`,
      `Edges: ${graph.stats.confirmedEdges} confirmed, ${graph.stats.inferredEdges} inferred, ${graph.stats.unresolvedEdges} unresolved; ${graph.stats.dataOpsCount} data ops.`,
    ];
    for (const layer of layers) {
      const mods = graph.modules.filter((m) => m.layer === layer);
      if (!mods.length) continue;
      sections.push(
        `${layer} (${mods.length} modules):\n${mods
          .slice(0, 25)
          .map((m) => {
            if (!isSensitivePath(m.file)) refs.push(refOf(m.file, 1));
            return `- ${m.name} [${m.file}:1] — ${m.functions.length} functions, ${m.lineCount} lines`;
          })
          .join('\n')}`,
      );
    }
    const entries = graph.functions.filter((f) => f.isEntryPoint).slice(0, 15);
    if (entries.length) {
      sections.push(
        `Entry points:\n${entries
          .map((f) => {
            refs.push(refOf(f.file, f.line, f.endLine));
            return `- ${f.qualifiedName} [${f.file}:${f.line}]`;
          })
          .join('\n')}`,
      );
    }
    if (graph.dataStores.length) {
      sections.push(
        `Data stores / external systems:\n${graph.dataStores
          .slice(0, 15)
          .map((s) => `- ${s.name} (${s.kind}, referenced ${s.referencedBy.length}x)`)
          .join('\n')}`,
      );
    }
    return {
      tool: 'architecture_summary',
      summary: `architecture_summary — ${graph.stats.moduleCount} modules`,
      text: truncate(sections.join('\n\n'), MAX_TOOL_CHARS),
      refs,
      resultCount: graph.stats.moduleCount,
    };
  }

  function staticChecks(): ToolResult {
    const unresolved = graph.callEdges.filter((e) => e.certainty === 'unresolved');
    const inferred = graph.callEdges.filter((e) => e.certainty === 'inferred');
    const refs: CitationRef[] = [];
    const fmt = (edges: GraphEdge[]) =>
      edges
        .slice(0, 20)
        .map((e) => {
          if (!isSensitivePath(e.file)) refs.push(refOf(e.file, e.line));
          return `- ${labelOf(e.from)} -> ${e.toFunction ?? e.to} [${e.file}:${e.line}] ${redactSecrets(e.evidence).slice(0, 160)}`;
        })
        .join('\n') || '- none';
    return {
      tool: 'static_checks',
      summary: `static_checks — ${unresolved.length} unresolved, ${inferred.length} inferred`,
      text: truncate(
        [
          'These come from the existing parser. Unresolved = dynamic/reflection target unknown statically (not proof of a bug). Inferred = ambiguous name resolved to the first candidate.',
          `Unresolved calls (${unresolved.length}):\n${fmt(unresolved)}`,
          `Inferred calls (${inferred.length}):\n${fmt(inferred)}`,
        ].join('\n\n'),
        MAX_TOOL_CHARS,
      ),
      refs,
      resultCount: unresolved.length + inferred.length,
    };
  }

  function empty(tool: string, message: string): ToolResult {
    return { tool, summary: `${tool} — invalid arguments`, text: message, refs: [], resultCount: 0 };
  }

  return {
    async execute(name, args) {
      switch (name) {
        case 'search_code':
          return searchCode(args);
        case 'find_symbol':
          return findSymbol(args);
        case 'get_dependencies':
          return getDependencies(args);
        case 'get_code':
          return getCode(args);
        case 'architecture_summary':
          return architectureSummary();
        case 'static_checks':
          return staticChecks();
        default:
          return {
            tool: name,
            summary: `${name} — unknown tool`,
            text: `Unknown tool "${name}". Available tools:\n${TOOL_DESCRIPTIONS}`,
            refs: [],
            resultCount: 0,
          };
      }
    },
  };
}
