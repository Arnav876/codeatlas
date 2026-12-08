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

export const tsAdapter: LanguageAdapter = {
  id: 'typescript',
  label: 'TypeScript / JS',
  extensions: ['.ts', '.tsx', '.js', '.jsx'],
  status: 'active',
  description: 'Parses ES imports, functions/arrow handlers, API fetch calls, and store operations.',
  parseFile(file: SourceFileInput): ParsedFileUnit {
    const lines = file.content.split(/\r?\n/);
    const modName = cleanModuleName(file.path);
    const { layer, entityKind } = inferLayerFromName(file.path, file.content);

    const classes: string[] = [];
    const imports: ParsedImport[] = [];
    const functions: ParsedFunction[] = [];
    const calls: ParsedCall[] = [];
    const dataOps: ParsedDataOp[] = [];

    let braceDepth = 0;
    let activeFn: { name: string; line: number; signature: string; startDepth: number } | null = null;

    for (let i = 0; i < lines.length; i++) {
      const lineNo = i + 1;
      const raw = lines[i];
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('//')) continue;

      const impMatch = trimmed.match(/^import\s+(.+?)\s+from\s+['"]([^'"]+)['"]/);
      if (impMatch) {
        const rawTarget = impMatch[2].split('/').pop() || impMatch[2];
        const target = rawTarget.replace(/\.[tj]sx?$/, '');
        const syms = impMatch[1].replace(/[{}]/g, '').split(',').map((s) => s.trim()).filter(Boolean);
        imports.push({ target, symbols: syms, line: lineNo, evidence: trimmed });
      }

      const clsMatch = trimmed.match(/class\s+([A-Z][\w]*)/);
      if (clsMatch) classes.push(clsMatch[1]);

      if (!activeFn) {
        const fnMatch = trimmed.match(
          /^(?:export\s+)?(?:async\s+)?function\s+([a-zA-Z_$][\w$]*)\s*\(([^)]*)\)/
        );
        const arrowMatch = trimmed.match(
          /^(?:export\s+)?(?:const|let)\s+([a-zA-Z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>/
        );
        const m = fnMatch || arrowMatch;
        if (m) {
          activeFn = {
            name: m[1],
            line: lineNo,
            signature: `${m[1]}(${m[2].trim()})`,
            startDepth: braceDepth,
          };
        }
      }

      const opens = (raw.match(/\{/g) || []).length;
      const closes = (raw.match(/\}/g) || []).length;

      if (activeFn && lineNo > activeFn.line) {
        const callRegex = /(?:([a-zA-Z_$][\w$]*)\.)?([a-zA-Z_$][\w$]*)\s*\(/g;
        let cm: RegExpExecArray | null;
        while ((cm = callRegex.exec(trimmed)) !== null) {
          const receiver = cm[1];
          const target = cm[2];
          if (COMMON_KEYWORDS.has(target)) continue;
          if (receiver === 'console' || receiver === 'JSON') continue;
          calls.push({
            callerFnName: activeFn.name,
            targetName: target,
            receiverName: receiver,
            line: lineNo,
            evidence: trimmed,
            isExternalHint: target === 'fetch' || receiver === 'axios',
          });
        }

        if (/\bfetch\s*\(|axios\./.test(trimmed)) {
          dataOps.push({
            fnName: activeFn.name,
            op: 'API',
            storeName: 'HTTP API Endpoint',
            line: lineNo,
            evidence: trimmed,
            certainty: 'confirmed',
          });
        }
      }

      braceDepth += opens - closes;

      if (activeFn && braceDepth <= activeFn.startDepth && closes > 0 && lineNo > activeFn.line) {
        functions.push({
          id: `fn:${modName}.${activeFn.name}`,
          name: activeFn.name,
          qualifiedName: `${modName}.${activeFn.name}`,
          moduleId: `mod:${modName}`,
          file: file.path,
          line: activeFn.line,
          endLine: lineNo,
          signature: activeFn.signature,
          layer,
          isEntryPoint: layer === 'presentation' || activeFn.name === 'main',
        });
        activeFn = null;
      }
    }

    return {
      path: file.path,
      name: modName,
      language: 'typescript',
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
