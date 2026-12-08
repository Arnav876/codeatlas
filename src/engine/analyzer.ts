import { cobolAdapter } from './adapters/cobolAdapter';
import { fortranAdapter } from './adapters/fortranAdapter';
import { javaAdapter } from './adapters/javaAdapter';
import { pythonAdapter } from './adapters/pythonAdapter';
import { tsAdapter } from './adapters/tsAdapter';
import type {
  CodeGraph,
  DataStoreNode,
  GraphEdge,
  GraphModule,
  LanguageAdapter,
  ParsedFileUnit,
  ParsedFunction,
  SourceFileInput,
  SupportedLanguage,
  WorkflowStep,
} from './types';

export const LANGUAGE_ADAPTERS: LanguageAdapter[] = [
  javaAdapter,
  pythonAdapter,
  tsAdapter,
  cobolAdapter,
  fortranAdapter,
];

export function detectAdapter(path: string): LanguageAdapter | null {
  const lower = path.toLowerCase();
  for (const adapter of LANGUAGE_ADAPTERS) {
    if (adapter.extensions.some((ext) => lower.endsWith(ext))) {
      return adapter;
    }
  }
  return null;
}

export function analyzeCodebase(options: {
  projectId: string;
  projectName: string;
  description: string;
  sourceOrigin: 'preset' | 'github' | 'zip' | 'local';
  files: SourceFileInput[];
}): CodeGraph {
  const units: ParsedFileUnit[] = [];
  const fileMap: Record<string, string> = {};

  for (const f of options.files) {
    const adapter = detectAdapter(f.path);
    if (!adapter) continue;
    fileMap[f.path] = f.content;
    units.push(adapter.parseFile(f));
  }

  const modules: GraphModule[] = [];
  const functions: ParsedFunction[] = [];
  const modulesByName = new Map<string, ParsedFileUnit>();
  const fnsByModuleAndName = new Map<string, ParsedFunction>();
  const fnsByName = new Map<string, ParsedFunction[]>();

  for (const unit of units) {
    modulesByName.set(unit.name.toLowerCase(), unit);
    modules.push({
      id: `mod:${unit.name}`,
      name: unit.name,
      file: unit.path,
      language: unit.language,
      layer: unit.layer,
      entityKind: unit.entityKind,
      classes: unit.classes,
      functions: unit.functions,
      imports: unit.imports,
      lineCount: unit.lineCount,
    });
    for (const fn of unit.functions) {
      functions.push(fn);
      fnsByModuleAndName.set(`${unit.name.toLowerCase()}.${fn.name.toLowerCase()}`, fn);
      const list = fnsByName.get(fn.name.toLowerCase()) || [];
      list.push(fn);
      fnsByName.set(fn.name.toLowerCase(), list);
    }
  }

  // 1. Resolve Import Edges (module -> module)
  const importEdges: GraphEdge[] = [];
  const seenImports = new Set<string>();
  for (const unit of units) {
    for (const imp of unit.imports) {
      const targetUnit = modulesByName.get(imp.target.toLowerCase());
      if (!targetUnit || targetUnit.name === unit.name) continue;
      const key = `${unit.name}->${targetUnit.name}`;
      if (seenImports.has(key)) continue;
      seenImports.add(key);
      importEdges.push({
        id: `imp:${unit.name}:${targetUnit.name}`,
        from: `mod:${unit.name}`,
        to: `mod:${targetUnit.name}`,
        fromModule: unit.name,
        toModule: targetUnit.name,
        kind: 'IMPORTS',
        certainty: 'confirmed',
        file: unit.path,
        line: imp.line,
        evidence: imp.evidence,
      });
    }
  }

  // 2. Resolve Call Edges (function -> function, plus explicit unresolved/dynamic calls)
  const callEdges: GraphEdge[] = [];
  const unresolvedTargets = new Map<string, ParsedFunction>();
  const seenCalls = new Set<string>();

  for (const unit of units) {
    const importedTargets = new Set(unit.imports.map((i) => i.target.toLowerCase()));
    for (const call of unit.calls) {
      const callerFn = fnsByModuleAndName.get(`${unit.name.toLowerCase()}.${call.callerFnName.toLowerCase()}`);
      if (!callerFn) continue;

      if (call.isDynamic) {
        const dynId = `fn:unresolved.${call.targetName}@${unit.name}:${call.line}`;
        if (!unresolvedTargets.has(dynId)) {
          unresolvedTargets.set(dynId, {
            id: dynId,
            name: `${call.targetName}()`,
            qualifiedName: `unresolved.${call.targetName}`,
            moduleId: 'mod:unresolved',
            file: unit.path,
            line: call.line,
            endLine: call.line,
            signature: call.dynamicReason || 'Dynamic / unresolved call target',
            layer: 'external',
          });
        }
        callEdges.push({
          id: `call:${callerFn.id}->${dynId}:${call.line}`,
          from: callerFn.id,
          to: dynId,
          fromModule: unit.name,
          toModule: 'unresolved',
          fromFunction: callerFn.name,
          toFunction: `${call.targetName}()`,
          kind: 'CALLS',
          certainty: 'unresolved',
          file: unit.path,
          line: call.line,
          evidence: call.evidence,
          label: 'UNRESOLVED (dynamic)',
        });
        continue;
      }

      let resolvedTarget: ParsedFunction | undefined;
      let certainty: 'confirmed' | 'inferred' = 'confirmed';

      // Case A: receiver matches a module or class name (e.g., transactionService.processTransaction or db.get_user)
      if (call.receiverName) {
        const recLower = call.receiverName.toLowerCase();
        resolvedTarget = fnsByModuleAndName.get(`${recLower}.${call.targetName.toLowerCase()}`);
        if (!resolvedTarget) {
          // Try matching class name or module prefix
          for (const u of units) {
            if (
              u.classes.some((c) => c.toLowerCase() === recLower) ||
              u.name.toLowerCase() === recLower
            ) {
              resolvedTarget = fnsByModuleAndName.get(`${u.name.toLowerCase()}.${call.targetName.toLowerCase()}`);
              if (resolvedTarget) break;
            }
          }
        }
      }

      // Case B: local function in same module
      if (!resolvedTarget) {
        resolvedTarget = fnsByModuleAndName.get(`${unit.name.toLowerCase()}.${call.targetName.toLowerCase()}`);
      }

      // Case C: imported symbol / unique global function match
      if (!resolvedTarget) {
        const candidates = fnsByName.get(call.targetName.toLowerCase()) || [];
        if (candidates.length === 1) {
          resolvedTarget = candidates[0];
          const targetMod = resolvedTarget.moduleId.replace(/^mod:/, '').toLowerCase();
          if (!importedTargets.has(targetMod) && call.receiverName) {
            certainty = 'inferred';
          }
        } else if (candidates.length > 1) {
          const importedMatch = candidates.find((c) =>
            importedTargets.has(c.moduleId.replace(/^mod:/, '').toLowerCase())
          );
          if (importedMatch) {
            resolvedTarget = importedMatch;
          } else {
            // Ambiguous target -> mark as inferred to first candidate rather than claiming confirmed
            resolvedTarget = candidates[0];
            certainty = 'inferred';
          }
        }
      }

      // Case D: COBOL static CALL 'SUBPROG' -> match entry function of target module
      if (!resolvedTarget && unit.language === 'cobol') {
        const targetMod = modulesByName.get(call.targetName.toLowerCase());
        if (targetMod && targetMod.functions.length > 0) {
          resolvedTarget = targetMod.functions[0];
        }
      }

      if (!resolvedTarget) continue;

      const edgeKey = `${callerFn.id}->${resolvedTarget.id}:${call.line}`;
      if (seenCalls.has(edgeKey)) continue;
      seenCalls.add(edgeKey);

      callEdges.push({
        id: `call:${edgeKey}`,
        from: callerFn.id,
        to: resolvedTarget.id,
        fromModule: unit.name,
        toModule: resolvedTarget.moduleId.replace(/^mod:/, ''),
        fromFunction: callerFn.name,
        toFunction: resolvedTarget.name,
        kind: call.isExternalHint ? 'INVOKES_API' : 'CALLS',
        certainty,
        file: unit.path,
        line: call.line,
        evidence: call.evidence,
        label: certainty === 'inferred' ? 'inferred' : undefined,
      });
    }
  }

  for (const unresolvedFn of unresolvedTargets.values()) {
    functions.push(unresolvedFn);
  }

  // 3. Extract Data Store Nodes & Data Flow Edges (READS / WRITES / INVOKES_API)
  const storeMap = new Map<string, DataStoreNode>();
  const dataEdges: GraphEdge[] = [];
  const seenData = new Set<string>();

  for (const unit of units) {
    for (const op of unit.dataOps) {
      const fn = fnsByModuleAndName.get(`${unit.name.toLowerCase()}.${op.fnName.toLowerCase()}`);
      if (!fn) continue;
      const storeId = `store:${op.storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      let store = storeMap.get(storeId);
      if (!store) {
        store = {
          id: storeId,
          name: op.storeName,
          kind: op.op === 'API' ? 'ExternalSystem' : 'Database',
          layer: op.op === 'API' ? 'external' : 'data',
          referencedBy: [],
        };
        storeMap.set(storeId, store);
      }
      store.referencedBy.push({ file: unit.path, line: op.line, op: op.op, fnId: fn.id });

      const dKey = `${fn.id}:${op.op}:${storeId}:${op.line}`;
      if (seenData.has(dKey)) continue;
      seenData.add(dKey);

      dataEdges.push({
        id: `data:${dKey}`,
        from: op.op === 'READ' ? storeId : fn.id,
        to: op.op === 'READ' ? fn.id : storeId,
        fromModule: unit.name,
        toModule: op.storeName,
        fromFunction: fn.name,
        kind: op.op === 'READ' ? 'READS' : op.op === 'WRITE' ? 'WRITES' : 'INVOKES_API',
        certainty: op.certainty,
        file: unit.path,
        line: op.line,
        evidence: op.evidence,
        label: op.op,
      });
    }
  }

  // 4. Compute Primary Workflow (BFS/DFS from entry point e.g. submitTransfer, checkout, 1000-MAIN-PROCESS, main)
  const workflow: WorkflowStep[] = [];
  const entryFn =
    functions.find((f) => /submitTransfer|processTransaction|checkout|MAIN-PROCESS|PROGRAM/i.test(f.name)) ||
    functions.find((f) => f.isEntryPoint) ||
    functions[0];

  if (entryFn) {
    const visited = new Set<string>();
    const dfs = (fn: ParsedFunction) => {
      if (visited.has(fn.id) || fn.moduleId === 'mod:unresolved') return;
      visited.add(fn.id);
      const fnData = dataEdges.find((d) => d.from === fn.id || d.to === fn.id);
      workflow.push({
        step: workflow.length + 1,
        fnId: fn.id,
        moduleId: fn.moduleId,
        functionName: fn.name,
        file: fn.file,
        line: fn.line,
        layer: fn.layer,
        certainty: 'confirmed',
        opHint: workflow.length === 0 ? 'ENTRY' : fnData ? (fnData.label as 'READ' | 'WRITE' | 'API') : undefined,
      });

      const outgoing = callEdges
        .filter((e) => e.from === fn.id && e.certainty !== 'unresolved')
        .sort((a, b) => a.line - b.line);
      for (const edge of outgoing) {
        const nextFn = functions.find((f) => f.id === edge.to);
        if (nextFn) dfs(nextFn);
      }
    };
    dfs(entryFn);
  }

  const langCounts = new Map<SupportedLanguage, number>();
  for (const m of modules) {
    langCounts.set(m.language, (langCounts.get(m.language) || 0) + 1);
  }
  const languages = Array.from(langCounts.keys());
  const primaryLanguage =
    languages.sort((a, b) => (langCounts.get(b) || 0) - (langCounts.get(a) || 0))[0] || 'java';

  const allEdges = [...importEdges, ...callEdges, ...dataEdges];

  return {
    projectId: options.projectId,
    projectName: options.projectName,
    description: options.description,
    primaryLanguage,
    languages,
    analyzedAt: new Date().toISOString(),
    sourceOrigin: options.sourceOrigin,
    files: fileMap,
    modules,
    functions,
    dataStores: Array.from(storeMap.values()),
    importEdges,
    callEdges,
    dataEdges,
    workflow,
    stats: {
      fileCount: Object.keys(fileMap).length,
      moduleCount: modules.length,
      functionCount: functions.filter((f) => f.moduleId !== 'mod:unresolved').length,
      confirmedEdges: allEdges.filter((e) => e.certainty === 'confirmed').length,
      inferredEdges: allEdges.filter((e) => e.certainty === 'inferred').length,
      unresolvedEdges: allEdges.filter((e) => e.certainty === 'unresolved').length,
      dataOpsCount: dataEdges.length,
    },
  };
}
