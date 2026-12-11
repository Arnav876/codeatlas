import type { Certainty, CodeGraph, ParsedFunction } from './types';

export interface AiCitation {
  label: string;
  file: string;
  line: number;
  fnId?: string;
  moduleId?: string;
  certainty: Certainty;
}

export interface AiTraceNode {
  id: string;
  label: string;
  sublabel: string;
  layer: string;
  file?: string;
  line?: number;
}

export interface AiTraceEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  certainty: Certainty;
}

export interface AiAnswer {
  question: string;
  headline: string;
  summary: string;
  steps: Array<{
    title: string;
    detail: string;
    citation?: AiCitation;
  }>;
  citations: AiCitation[];
  traceNodes: AiTraceNode[];
  traceEdges: AiTraceEdge[];
  uncertaintyNote?: string;
  followUps: string[];
  groundedOnly: boolean;
}

export function answerQuestion(graph: CodeGraph, rawQuestion: string): AiAnswer {
  const q = rawQuestion.trim();
  const lower = q.toLowerCase();

  // 1. Workflow question: "Show the customer-transaction workflow" / "workflow" / "transaction"
  if (
    /workflow|customer.?transaction|checkout|end.?to.?end|transfer flow|how does.*transaction/i.test(lower)
  ) {
    return buildWorkflowAnswer(graph, q);
  }

  // 2. Data flow to database: "How does data reach the database?" / "data flow" / "persist" / "database"
  if (/data\s*flow|reach.*database|database|persist|read|write|storage/i.test(lower)) {
    return buildDataFlowAnswer(graph, q);
  }

  // 3. Unresolved / dynamic / uncertain calls
  if (/unresolved|dynamic|uncertain|inferred|reflection/i.test(lower)) {
    return buildUnresolvedAnswer(graph, q);
  }

  // 4. Reverse dependency / change impact: "Which modules depend on X?" / "What happens if X changes?"
  const depMatch =
    q.match(/(?:depend\s+on|calls|callers\s+of|affect(?:ed)?\s+by|change(?:s)?\s+(?:in|if)|impact\s+of)\s+([a-zA-Z0-9_.-]+(?:\(\))?)/i) ||
    q.match(/if\s+([a-zA-Z0-9_.-]+)\s+changes/i);

  if (depMatch) {
    const targetToken = depMatch[1].replace(/\(\)$/, '');
    return buildImpactOrCallerAnswer(graph, q, targetToken);
  }

  // 5. Callees question: "What does X call?"
  const calleeMatch = q.match(/what\s+does\s+([a-zA-Z0-9_.-]+(?:\(\))?)\s+call/i);
  if (calleeMatch) {
    return buildCalleeAnswer(graph, q, calleeMatch[1].replace(/\(\)$/, ''));
  }

  // 6. Direct symbol / module lookup in question
  for (const mod of graph.modules) {
    if (lower.includes(mod.name.toLowerCase()) || lower.includes(mod.file.toLowerCase())) {
      return buildImpactOrCallerAnswer(graph, q, mod.name);
    }
  }
  for (const fn of graph.functions) {
    if (fn.moduleId !== 'mod:unresolved' && lower.includes(fn.name.toLowerCase())) {
      return buildImpactOrCallerAnswer(graph, q, fn.name);
    }
  }

  // 7. Architecture summary fallback
  if (/architecture|overview|modules|structure|summary|cobol|fortran|java|python/i.test(lower)) {
    return buildOverviewAnswer(graph, q);
  }

  return {
    question: q,
    headline: 'Insufficient evidence in parsed graph',
    summary: `Unknown — no matching symbol, workflow, or dependency was found in "${graph.projectName}" for that query. Try asking about a parsed module, function, workflow, or database path.`,
    steps: [],
    citations: [],
    traceNodes: [],
    traceEdges: [],
    uncertaintyNote:
      'CODEMAP strictly grounds answers in parsed AST symbols and edges rather than inventing dependencies.',
    followUps: buildDefaultFollowUps(graph),
    groundedOnly: true,
  };
}

function buildWorkflowAnswer(graph: CodeGraph, q: string): AiAnswer {
  const wf = graph.workflow;
  if (!wf.length) {
    return {
      question: q,
      headline: 'No entry-point workflow detected',
      summary: 'The analyzer could not identify a connected entry-point call chain in this codebase.',
      steps: [],
      citations: [],
      traceNodes: [],
      traceEdges: [],
      followUps: buildDefaultFollowUps(graph),
      groundedOnly: true,
    };
  }

  const steps = wf.map((w) => ({
    title: `${w.moduleId.replace(/^mod:/, '')}.${w.functionName}()`,
    detail: `Layer: ${w.layer}${w.opHint ? ` · ${w.opHint}` : ''} — traced statically from entry point`,
    citation: {
      label: `${w.file}:${w.line}`,
      file: w.file,
      line: w.line,
      fnId: w.fnId,
      moduleId: w.moduleId,
      certainty: w.certainty,
    },
  }));

  const wfSet = new Set(wf.map((w) => w.fnId));
  const traceNodes: AiTraceNode[] = wf.map((w) => ({
    id: w.fnId,
    label: `${w.functionName}()`,
    sublabel: `${w.file}:${w.line}`,
    layer: w.layer,
    file: w.file,
    line: w.line,
  }));

  const traceEdges: AiTraceEdge[] = graph.callEdges
    .filter((e) => wfSet.has(e.from) && wfSet.has(e.to))
    .map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      label: `L${e.line}`,
      certainty: e.certainty,
    }));

  // Include data store nodes touched by workflow functions
  const touchedStores = new Set<string>();
  for (const de of graph.dataEdges) {
    if (wfSet.has(de.from) || wfSet.has(de.to)) {
      const storeId = de.from.startsWith('store:') ? de.from : de.to;
      if (!touchedStores.has(storeId)) {
        touchedStores.add(storeId);
        const st = graph.dataStores.find((s) => s.id === storeId);
        if (st) {
          traceNodes.push({
            id: st.id,
            label: st.name,
            sublabel: st.kind,
            layer: st.layer,
          });
        }
      }
      traceEdges.push({
        id: de.id,
        from: de.from,
        to: de.to,
        label: de.label,
        certainty: de.certainty,
      });
    }
  }

  return {
    question: q,
    headline: `Traced ${wf.length}-step execution workflow`,
    summary: `The primary execution workflow starts at ${wf[0].moduleId.replace(/^mod:/, '')}.${wf[0].functionName}() and traverses ${wf.length} statically resolved functions${touchedStores.size ? ` across ${touchedStores.size} data store(s)` : ''}.`,
    steps,
    citations: steps.map((s) => s.citation!),
    traceNodes,
    traceEdges,
    uncertaintyNote:
      graph.stats.unresolvedEdges > 0
        ? `${graph.stats.unresolvedEdges} dynamic/unresolved call(s) exist elsewhere in the codebase and are excluded from confirmed steps.`
        : undefined,
    followUps: buildDefaultFollowUps(graph),
    groundedOnly: true,
  };
}

function buildDataFlowAnswer(graph: CodeGraph, q: string): AiAnswer {
  if (!graph.dataEdges.length) {
    return {
      question: q,
      headline: 'No explicit persistence or external API operations detected',
      summary: 'Static rules found no confirmed READ, WRITE, or API invocation operations in the parsed files.',
      steps: [],
      citations: [],
      traceNodes: [],
      traceEdges: [],
      followUps: buildDefaultFollowUps(graph),
      groundedOnly: true,
    };
  }

  const nodeMap = new Map<string, AiTraceNode>();
  const traceEdges: AiTraceEdge[] = [];
  const steps = graph.dataEdges.map((de) => {
    const fnId = de.from.startsWith('store:') ? de.to : de.from;
    const storeId = de.from.startsWith('store:') ? de.from : de.to;
    const fn = graph.functions.find((f) => f.id === fnId);
    const st = graph.dataStores.find((s) => s.id === storeId);

    if (fn && !nodeMap.has(fn.id)) {
      nodeMap.set(fn.id, {
        id: fn.id,
        label: `${fn.name}()`,
        sublabel: `${fn.file}:${fn.line}`,
        layer: fn.layer,
        file: fn.file,
        line: fn.line,
      });
    }
    if (st && !nodeMap.has(st.id)) {
      nodeMap.set(st.id, {
        id: st.id,
        label: st.name,
        sublabel: st.kind,
        layer: st.layer,
      });
    }

    traceEdges.push({
      id: de.id,
      from: de.from,
      to: de.to,
      label: `${de.label} · L${de.line}`,
      certainty: de.certainty,
    });

    return {
      title: `${de.label}: ${fn?.qualifiedName || fnId} ↔ ${st?.name || storeId}`,
      detail: de.evidence,
      citation: {
        label: `${de.file}:${de.line}`,
        file: de.file,
        line: de.line,
        fnId,
        certainty: de.certainty,
      },
    };
  });

  return {
    question: q,
    headline: `Found ${graph.dataEdges.length} data movement operation${graph.dataEdges.length === 1 ? '' : 's'} across ${graph.dataStores.length} store${graph.dataStores.length === 1 ? '' : 's'}`,
    summary: `Data enters through ${graph.modules.filter((m) => m.layer === 'presentation').map((m) => m.name).join(', ') || 'entry modules'} and flows through read/write persistence boundaries listed below.`,
    steps,
    citations: steps.map((s) => s.citation!),
    traceNodes: Array.from(nodeMap.values()),
    traceEdges,
    followUps: buildDefaultFollowUps(graph),
    groundedOnly: true,
  };
}

function buildImpactOrCallerAnswer(graph: CodeGraph, q: string, token: string): AiAnswer {
  const clean = token.replace(/\.[a-z0-9]+$/i, '').toLowerCase();

  // Check if token matches a function
  const fnMatch: ParsedFunction | undefined = graph.functions.find(
    (f) =>
      f.moduleId !== 'mod:unresolved' &&
      (f.name.toLowerCase() === clean || f.qualifiedName.toLowerCase() === token.toLowerCase())
  );

  if (fnMatch) {
    const incoming = graph.callEdges.filter((e) => e.to === fnMatch.id);
    const outgoing = graph.callEdges.filter((e) => e.from === fnMatch.id);

    const nodeMap = new Map<string, AiTraceNode>();
    nodeMap.set(fnMatch.id, {
      id: fnMatch.id,
      label: `${fnMatch.name}()`,
      sublabel: `${fnMatch.file}:${fnMatch.line}`,
      layer: fnMatch.layer,
      file: fnMatch.file,
      line: fnMatch.line,
    });

    const traceEdges: AiTraceEdge[] = [];
    const steps: AiAnswer['steps'] = [];

    for (const edge of incoming) {
      const caller = graph.functions.find((f) => f.id === edge.from);
      if (caller) {
        nodeMap.set(caller.id, {
          id: caller.id,
          label: `${caller.name}()`,
          sublabel: `${caller.file}:${caller.line}`,
          layer: caller.layer,
          file: caller.file,
          line: caller.line,
        });
      }
      traceEdges.push({
        id: edge.id,
        from: edge.from,
        to: edge.to,
        label: `calls @ L${edge.line}`,
        certainty: edge.certainty,
      });
      steps.push({
        title: `Caller: ${edge.fromModule}.${edge.fromFunction}()`,
        detail: `Calls ${fnMatch.name}() — ${edge.evidence}`,
        citation: {
          label: `${edge.file}:${edge.line}`,
          file: edge.file,
          line: edge.line,
          fnId: edge.from,
          certainty: edge.certainty,
        },
      });
    }

    for (const edge of outgoing) {
      const callee = graph.functions.find((f) => f.id === edge.to);
      if (callee) {
        nodeMap.set(callee.id, {
          id: callee.id,
          label: `${callee.name}()`,
          sublabel: `${callee.file}:${callee.line}`,
          layer: callee.layer,
          file: callee.file,
          line: callee.line,
        });
      }
      traceEdges.push({
        id: edge.id,
        from: edge.from,
        to: edge.to,
        label: `invokes @ L${edge.line}`,
        certainty: edge.certainty,
      });
    }

    return {
      question: q,
      headline: `Impact & Dependency Analysis for ${fnMatch.qualifiedName}()`,
      summary: `${incoming.length} upstream caller(s) directly depend on ${fnMatch.name}(), and it invokes ${outgoing.length} downstream target(s).`,
      steps,
      citations: steps.map((s) => s.citation!),
      traceNodes: Array.from(nodeMap.values()),
      traceEdges,
      uncertaintyNote: incoming.some((e) => e.certainty !== 'confirmed')
        ? 'Some callers are marked inferred or unresolved based on static symbol resolution limits.'
        : undefined,
      followUps: buildDefaultFollowUps(graph),
      groundedOnly: true,
    };
  }

  // Check if token matches a module
  const modMatch = graph.modules.find(
    (m) => m.name.toLowerCase() === clean || m.file.toLowerCase().includes(clean)
  );

  if (modMatch) {
    const incomingImports = graph.importEdges.filter((e) => e.to === modMatch.id);
    const incomingCalls = graph.callEdges.filter((e) => e.toModule === modMatch.name && e.fromModule !== modMatch.name);

    const nodeMap = new Map<string, AiTraceNode>();
    nodeMap.set(modMatch.id, {
      id: modMatch.id,
      label: modMatch.name,
      sublabel: modMatch.file,
      layer: modMatch.layer,
      file: modMatch.file,
      line: 1,
    });

    const traceEdges: AiTraceEdge[] = [];
    const steps: AiAnswer['steps'] = [];

    for (const imp of incomingImports) {
      const srcMod = graph.modules.find((m) => m.id === imp.from);
      if (srcMod) {
        nodeMap.set(srcMod.id, {
          id: srcMod.id,
          label: srcMod.name,
          sublabel: srcMod.file,
          layer: srcMod.layer,
          file: srcMod.file,
          line: imp.line,
        });
      }
      traceEdges.push({
        id: imp.id,
        from: imp.from,
        to: imp.to,
        label: `imports @ L${imp.line}`,
        certainty: imp.certainty,
      });
      steps.push({
        title: `${imp.fromModule} imports ${modMatch.name}`,
        detail: imp.evidence,
        citation: {
          label: `${imp.file}:${imp.line}`,
          file: imp.file,
          line: imp.line,
          moduleId: imp.from,
          certainty: imp.certainty,
        },
      });
    }

    for (const c of incomingCalls) {
      const srcModId = `mod:${c.fromModule}`;
      const srcMod = graph.modules.find((m) => m.id === srcModId);
      if (srcMod && !nodeMap.has(srcMod.id)) {
        nodeMap.set(srcMod.id, {
          id: srcMod.id,
          label: srcMod.name,
          sublabel: srcMod.file,
          layer: srcMod.layer,
          file: srcMod.file,
          line: c.line,
        });
      }
      traceEdges.push({
        id: c.id,
        from: srcModId,
        to: modMatch.id,
        label: `${c.fromFunction}→${c.toFunction}`,
        certainty: c.certainty,
      });
      steps.push({
        title: `${c.fromModule}.${c.fromFunction}() → ${modMatch.name}.${c.toFunction}()`,
        detail: c.evidence,
        citation: {
          label: `${c.file}:${c.line}`,
          file: c.file,
          line: c.line,
          fnId: c.from,
          certainty: c.certainty,
        },
      });
    }

    return {
      question: q,
      headline: `Change Impact: ${modMatch.name} (${modMatch.file})`,
      summary: `Modifying ${modMatch.file} impacts ${new Set([...incomingImports.map((i) => i.fromModule), ...incomingCalls.map((c) => c.fromModule)]).size} upstream module(s) with ${steps.length} grounded dependency reference(s).`,
      steps,
      citations: steps.map((s) => s.citation!),
      traceNodes: Array.from(nodeMap.values()),
      traceEdges,
      followUps: buildDefaultFollowUps(graph),
      groundedOnly: true,
    };
  }

  return {
    question: q,
    headline: `Symbol "${token}" not found`,
    summary: `Unknown — "${token}" does not match any parsed module or function in "${graph.projectName}".`,
    steps: [],
    citations: [],
    traceNodes: [],
    traceEdges: [],
    followUps: buildDefaultFollowUps(graph),
    groundedOnly: true,
  };
}

function buildCalleeAnswer(graph: CodeGraph, q: string, token: string): AiAnswer {
  const clean = token.toLowerCase();
  const fn = graph.functions.find(
    (f) => f.moduleId !== 'mod:unresolved' && (f.name.toLowerCase() === clean || f.qualifiedName.toLowerCase() === clean)
  );
  if (!fn) {
    return {
      question: q,
      headline: `Function "${token}" not found`,
      summary: `Unknown — no function named "${token}" was extracted from "${graph.projectName}".`,
      steps: [],
      citations: [],
      traceNodes: [],
      traceEdges: [],
      followUps: buildDefaultFollowUps(graph),
      groundedOnly: true,
    };
  }

  const outgoing = graph.callEdges.filter((e) => e.from === fn.id);
  const nodeMap = new Map<string, AiTraceNode>();
  nodeMap.set(fn.id, {
    id: fn.id,
    label: `${fn.name}()`,
    sublabel: `${fn.file}:${fn.line}`,
    layer: fn.layer,
    file: fn.file,
    line: fn.line,
  });

  const traceEdges: AiTraceEdge[] = [];
  const steps = outgoing.map((e) => {
    const target = graph.functions.find((f) => f.id === e.to);
    if (target) {
      nodeMap.set(target.id, {
        id: target.id,
        label: `${target.name}()`,
        sublabel: `${target.file}:${target.line}`,
        layer: target.layer,
        file: target.file,
        line: target.line,
      });
    }
    traceEdges.push({
      id: e.id,
      from: e.from,
      to: e.to,
      label: `L${e.line}`,
      certainty: e.certainty,
    });
    return {
      title: `${e.toModule}.${e.toFunction}()`,
      detail: e.evidence,
      citation: {
        label: `${e.file}:${e.line}`,
        file: e.file,
        line: e.line,
        fnId: e.to,
        certainty: e.certainty,
      },
    };
  });

  return {
    question: q,
    headline: `Outgoing calls from ${fn.qualifiedName}()`,
    summary: `${fn.name}() makes ${outgoing.length} statically detected call(s).`,
    steps,
    citations: steps.map((s) => s.citation!),
    traceNodes: Array.from(nodeMap.values()),
    traceEdges,
    followUps: buildDefaultFollowUps(graph),
    groundedOnly: true,
  };
}

function buildUnresolvedAnswer(graph: CodeGraph, q: string): AiAnswer {
  const uncertain = [...graph.callEdges, ...graph.dataEdges].filter((e) => e.certainty !== 'confirmed');
  if (!uncertain.length) {
    return {
      question: q,
      headline: 'All extracted edges are statically confirmed',
      summary: `All ${graph.stats.confirmedEdges} edges in "${graph.projectName}" were resolved directly from static imports and definitions.`,
      steps: [],
      citations: [],
      traceNodes: [],
      traceEdges: [],
      followUps: buildDefaultFollowUps(graph),
      groundedOnly: true,
    };
  }

  const steps = uncertain.map((e) => ({
    title: `[${e.certainty.toUpperCase()}] ${e.fromFunction || e.fromModule} → ${e.toFunction || e.toModule}`,
    detail: `${e.label || 'dynamic dispatch'} — ${e.evidence}`,
    citation: {
      label: `${e.file}:${e.line}`,
      file: e.file,
      line: e.line,
      certainty: e.certainty,
    },
  }));

  return {
    question: q,
    headline: `${uncertain.length} inferred or unresolved relationship(s) flagged`,
    summary: 'CODEMAP intentionally marks dynamic dispatch, reflection, and COBOL variable CALLs as unresolved instead of guessing targets.',
    steps,
    citations: steps.map((s) => s.citation!),
    traceNodes: [],
    traceEdges: [],
    uncertaintyNote: 'Unresolved edges require runtime profiling or explicit configuration wiring to prove.',
    followUps: buildDefaultFollowUps(graph),
    groundedOnly: true,
  };
}

function buildOverviewAnswer(graph: CodeGraph, q: string): AiAnswer {
  const steps = graph.modules.map((m) => ({
    title: `${m.name} (${m.layer.toUpperCase()})`,
    detail: `${m.file} · ${m.functions.length} functions · ${m.imports.length} imports`,
    citation: {
      label: `${m.file}:1`,
      file: m.file,
      line: 1,
      moduleId: m.id,
      certainty: 'confirmed' as Certainty,
    },
  }));

  return {
    question: q,
    headline: `Architecture overview of ${graph.projectName}`,
    summary: `${graph.stats.moduleCount} modules, ${graph.stats.functionCount} functions, and ${graph.stats.confirmedEdges} confirmed edges across languages: ${graph.languages.join(', ').toUpperCase()}.`,
    steps,
    citations: steps.map((s) => s.citation!),
    traceNodes: graph.modules.map((m) => ({
      id: m.id,
      label: m.name,
      sublabel: m.file,
      layer: m.layer,
      file: m.file,
      line: 1,
    })),
    traceEdges: graph.importEdges.map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      label: 'imports',
      certainty: e.certainty,
    })),
    followUps: buildDefaultFollowUps(graph),
    groundedOnly: true,
  };
}

export function buildDefaultFollowUps(graph: CodeGraph): string[] {
  const topFn = graph.workflow[1]?.functionName || graph.functions[0]?.name || 'processTransaction';
  const topMod = graph.modules.find((m) => m.layer === 'business')?.name || graph.modules[0]?.name || 'orders';
  return [
    'Show the customer-transaction workflow',
    `Which modules depend on ${topFn}()?`,
    'How does data reach the database?',
    `What happens if ${topMod} changes?`,
    'Show unresolved or dynamic calls',
  ];
}
