import type {
  LanguageAdapter,
  ParsedCall,
  ParsedDataOp,
  ParsedFileUnit,
  ParsedFunction,
  ParsedImport,
  SourceFileInput,
} from '../types';
import { cleanModuleName, inferLayerFromName } from './shared';

export const fortranAdapter: LanguageAdapter = {
  id: 'fortran',
  label: 'FORTRAN',
  extensions: ['.f90', '.f95', '.f', '.for'],
  status: 'active',
  description: 'Legacy FORTRAN adapter: parses PROGRAM, MODULE, USE dependencies, SUBROUTINE/FUNCTION units, CALLs, and file I/O.',
  parseFile(file: SourceFileInput): ParsedFileUnit {
    const lines = file.content.split(/\r?\n/);
    const modName = cleanModuleName(file.path);
    const { layer, entityKind } = inferLayerFromName(file.path, file.content);

    const classes: string[] = [];
    const imports: ParsedImport[] = [];
    const functions: ParsedFunction[] = [];
    const calls: ParsedCall[] = [];
    const dataOps: ParsedDataOp[] = [];

    let activeUnit: { name: string; line: number; signature: string } | null = null;

    for (let i = 0; i < lines.length; i++) {
      const lineNo = i + 1;
      const trimmed = lines[i].trim();
      if (!trimmed || trimmed.startsWith('!') || trimmed.startsWith('C ')) continue;

      const useMatch = trimmed.match(/^USE\s+([A-Z0-9_]+)/i);
      if (useMatch) {
        imports.push({ target: useMatch[1], symbols: [useMatch[1]], line: lineNo, evidence: trimmed });
      }

      const unitMatch = trimmed.match(/^(?:PROGRAM|SUBROUTINE|FUNCTION)\s+([A-Z0-9_]+)\s*(\([^)]*\))?/i);
      if (unitMatch && !/^END/i.test(trimmed)) {
        activeUnit = {
          name: unitMatch[1],
          line: lineNo,
          signature: `${unitMatch[1]}${unitMatch[2] || '()'}`,
        };
        continue;
      }

      if (/^END\s+(?:PROGRAM|SUBROUTINE|FUNCTION)/i.test(trimmed) && activeUnit) {
        functions.push({
          id: `fn:${modName}.${activeUnit.name}`,
          name: activeUnit.name,
          qualifiedName: `${modName}.${activeUnit.name}`,
          moduleId: `mod:${modName}`,
          file: file.path,
          line: activeUnit.line,
          endLine: lineNo,
          signature: activeUnit.signature,
          layer,
          isEntryPoint: /^PROGRAM/i.test(lines[activeUnit.line - 1].trim()),
        });
        activeUnit = null;
        continue;
      }

      if (activeUnit) {
        const callMatch = trimmed.match(/\bCALL\s+([A-Z0-9_]+)\s*\(/i);
        if (callMatch) {
          calls.push({
            callerFnName: activeUnit.name,
            targetName: callMatch[1],
            line: lineNo,
            evidence: trimmed,
          });
        }
        if (/\bREAD\s*\(/i.test(trimmed)) {
          dataOps.push({
            fnName: activeUnit.name,
            op: 'READ',
            storeName: 'FORTRAN Unit Dataset',
            line: lineNo,
            evidence: trimmed,
            certainty: 'confirmed',
          });
        }
        if (/\bWRITE\s*\(/i.test(trimmed)) {
          dataOps.push({
            fnName: activeUnit.name,
            op: 'WRITE',
            storeName: 'FORTRAN Ledger Output',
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
      language: 'fortran',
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
