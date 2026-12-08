import type {
  LanguageAdapter,
  ParsedCall,
  ParsedDataOp,
  ParsedFileUnit,
  ParsedFunction,
  ParsedImport,
  SourceFileInput,
} from '../types';
import { cleanModuleName, COMMON_KEYWORDS, inferLayerFromName } from './shared';

const PY_BUILTINS = new Set([
  ...COMMON_KEYWORDS,
  'VALUES', 'list', 'dict', 'bool', 'round', 'len', 'print',
]);

export const pythonAdapter: LanguageAdapter = {
  id: 'python',
  label: 'Python',
  extensions: ['.py'],
  status: 'active',
  description: 'Parses Python modules, imports, indentation-scoped def/async def blocks, direct & attribute calls, and data operations.',
  parseFile(file: SourceFileInput): ParsedFileUnit {
    const lines = file.content.split(/\r?\n/);
    const modName = cleanModuleName(file.path);
    const { layer, entityKind } = inferLayerFromName(file.path, file.content);

    const classes: string[] = [];
    const imports: ParsedImport[] = [];
    const functions: ParsedFunction[] = [];
    const calls: ParsedCall[] = [];
    const dataOps: ParsedDataOp[] = [];

    const rawFns: Array<{
      name: string;
      line: number;
      indent: number;
      signature: string;
      className?: string;
    }> = [];

    let currentClass: { name: string; indent: number } | undefined;

    for (let i = 0; i < lines.length; i++) {
      const lineNo = i + 1;
      const raw = lines[i];
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const indent = raw.search(/\S/);

      if (currentClass && indent <= currentClass.indent && !trimmed.startsWith('class ')) {
        currentClass = undefined;
      }

      const fromMatch = trimmed.match(/^from\s+([\w.]+)\s+import\s+(.+)$/);
      if (fromMatch) {
        const target = fromMatch[1].split('.')[0];
        const symbols = fromMatch[2]
          .split(',')
          .map((s) => s.trim().split(/\s+as\s+/)[0].trim())
          .filter(Boolean);
        imports.push({ target, symbols, line: lineNo, evidence: trimmed });
        continue;
      }

      const impMatch = trimmed.match(/^import\s+(.+)$/);
      if (impMatch) {
        const items = impMatch[1].split(',');
        for (const item of items) {
          const target = item.trim().split(/\s+as\s+/)[0].split('.')[0].trim();
          if (target) {
            imports.push({ target, symbols: [], line: lineNo, evidence: trimmed });
          }
        }
        continue;
      }

      const clsMatch = trimmed.match(/^class\s+([A-Za-z_][\w]*)/);
      if (clsMatch) {
        currentClass = { name: clsMatch[1], indent };
        classes.push(clsMatch[1]);
        continue;
      }

      const fnMatch = trimmed.match(/^(?:async\s+)?def\s+([a-zA-Z_][\w]*)\s*\(([^)]*)\)/);
      if (fnMatch) {
        rawFns.push({
          name: fnMatch[1],
          line: lineNo,
          indent,
          signature: `${fnMatch[1]}(${fnMatch[2].trim()})`,
          className: currentClass?.name,
        });
      }
    }

    // Compute endLine per function using indentation
    for (let idx = 0; idx < rawFns.length; idx++) {
      const fn = rawFns[idx];
      let endLine = fn.line;
      for (let l = fn.line; l < lines.length; l++) {
        const raw = lines[l];
        const tr = raw.trim();
        if (!tr || tr.startsWith('#')) continue;
        const ind = raw.search(/\S/);
        if (l + 1 > fn.line && ind <= fn.indent) {
          break;
        }
        endLine = l + 1;
      }

      functions.push({
        id: `fn:${modName}.${fn.name}`,
        name: fn.name,
        qualifiedName: `${modName}.${fn.name}`,
        moduleId: `mod:${modName}`,
        className: fn.className,
        file: file.path,
        line: fn.line,
        endLine,
        signature: fn.signature,
        layer,
        isEntryPoint: fn.name === 'checkout' || fn.name === 'main' || layer === 'presentation',
        isExternalBoundary: layer === 'external',
      });

      // Scan body lines for calls and data operations
      for (let l = fn.line; l < endLine; l++) {
        const lineNo = l + 1;
        const trimmed = lines[l].trim();
        if (!trimmed || trimmed.startsWith('#')) continue;

        if (/\b(getattr|eval|exec|__import__|importlib)\s*\(/.test(trimmed)) {
          calls.push({
            callerFnName: fn.name,
            callerClassName: fn.className,
            targetName: 'dynamicCall',
            line: lineNo,
            evidence: trimmed,
            isDynamic: true,
            dynamicReason: 'Dynamic Python dispatch (getattr/eval/importlib) cannot be resolved statically',
          });
        }

        const callRegex = /(?:([a-zA-Z_][\w]*)\.)?([a-zA-Z_][\w]*)\s*\(/g;
        let cm: RegExpExecArray | null;
        while ((cm = callRegex.exec(trimmed)) !== null) {
          const receiver = cm[1];
          const target = cm[2];
          if (PY_BUILTINS.has(target)) continue;
          if (receiver && ['f', 'json', 'os', 'sys', 'math'].includes(receiver)) continue;
          if (['USERS', 'PRODUCTS', 'ORDERS'].includes(receiver || '') && target === 'get') continue;

          calls.push({
            callerFnName: fn.name,
            callerClassName: fn.className,
            targetName: target,
            receiverName: receiver,
            line: lineNo,
            evidence: trimmed,
          });
        }

        // Data store READ / WRITE detection
        if (/\b(get_user|get_product|get_order|list_orders|check_stock|SELECT)\b/i.test(trimmed) || /\b(USERS|PRODUCTS|ORDERS)\.get\b/.test(trimmed)) {
          dataOps.push({
            fnName: fn.name,
            op: 'READ',
            storeName: inferPyStore(trimmed),
            line: lineNo,
            evidence: trimmed,
            certainty: 'confirmed',
          });
        }
        if (/\b(save_order|reserve_stock|release_stock|register_user|INSERT|UPDATE)\b/i.test(trimmed) || /\b(USERS|PRODUCTS|ORDERS)\[.*\]\s*[-+]?=/.test(trimmed)) {
          dataOps.push({
            fnName: fn.name,
            op: 'WRITE',
            storeName: inferPyStore(trimmed),
            line: lineNo,
            evidence: trimmed,
            certainty: 'confirmed',
          });
        }
      }
    }

    return {
      path: file.path,
      name: modName,
      language: 'python',
      layer,
      entityKind,
      classes,
      imports,
      functions,
      calls,
      dataOps,
      lineCount: lines.length,
    };
  },
};

function inferPyStore(line: string): string {
  if (/user/i.test(line)) return 'Users Store (db.USERS)';
  if (/product|stock/i.test(line)) return 'Products Store (db.PRODUCTS)';
  if (/order/i.test(line)) return 'Orders Store (db.ORDERS)';
  return 'In-Memory Store (db)';
}
