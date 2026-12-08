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

export const cobolAdapter: LanguageAdapter = {
  id: 'cobol',
  label: 'COBOL',
  extensions: ['.cbl', '.cob', '.cpy'],
  status: 'active',
  description: 'Legacy COBOL adapter: parses PROGRAM-ID, COPY copybooks, PROCEDURE DIVISION paragraphs, PERFORM/CALL, and EXEC SQL/file I/O.',
  parseFile(file: SourceFileInput): ParsedFileUnit {
    const lines = file.content.split(/\r?\n/);
    const modName = cleanModuleName(file.path);
    const { layer, entityKind } = inferLayerFromName(file.path, file.content);

    const classes: string[] = [];
    const imports: ParsedImport[] = [];
    const functions: ParsedFunction[] = [];
    const calls: ParsedCall[] = [];
    const dataOps: ParsedDataOp[] = [];

    let inProcedure = false;
    let activePara: { name: string; line: number } | null = null;
    let programName = modName;

    for (let i = 0; i < lines.length; i++) {
      const lineNo = i + 1;
      const raw = lines[i];
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('*') || trimmed.startsWith('*>')) continue;

      const progMatch = trimmed.match(/^PROGRAM-ID\.\s*([A-Z0-9-]+)\.?/i);
      if (progMatch) {
        programName = progMatch[1];
        classes.push(programName);
      }

      const copyMatch = trimmed.match(/^COPY\s+([A-Z0-9-]+)\.?/i);
      if (copyMatch) {
        imports.push({
          target: copyMatch[1],
          symbols: [copyMatch[1]],
          line: lineNo,
          evidence: trimmed,
        });
      }

      if (/^PROCEDURE\s+DIVISION/i.test(trimmed)) {
        inProcedure = true;
        continue;
      }

      if (!inProcedure) continue;

      // Paragraph header like `1000-MAIN-PROCESS.` or `VALIDATE-CUSTOMER.`
      const paraMatch = trimmed.match(/^([A-Z0-9][A-Z0-9-]{2,})\.\s*$/i);
      if (paraMatch && !/^(EXIT|STOP|GOBACK|END-IF|END-PERFORM)$/i.test(paraMatch[1])) {
        if (activePara) {
          functions.push({
            id: `fn:${modName}.${activePara.name}`,
            name: activePara.name,
            qualifiedName: `${modName}.${activePara.name}`,
            moduleId: `mod:${modName}`,
            className: programName,
            file: file.path,
            line: activePara.line,
            endLine: lineNo - 1,
            signature: `${activePara.name} SECTION`,
            layer,
            isEntryPoint: activePara.name.includes('MAIN') || functions.length === 0,
          });
        }
        activePara = { name: paraMatch[1], line: lineNo };
        continue;
      }

      if (!activePara) continue;

      // Static external program CALL 'SUBPROG'
      const staticCall = trimmed.match(/\bCALL\s+['"]([A-Z0-9-]+)['"]/i);
      if (staticCall) {
        calls.push({
          callerFnName: activePara.name,
          callerClassName: programName,
          targetName: staticCall[1],
          receiverName: staticCall[1],
          line: lineNo,
          evidence: trimmed,
        });
      }

      // Dynamic CALL WS-TARGET-PROG (unresolved)
      const dynCall = trimmed.match(/\bCALL\s+(WS-[A-Z0-9-]+|[A-Z][A-Z0-9-]+)\b/i);
      if (dynCall && !staticCall) {
        calls.push({
          callerFnName: activePara.name,
          callerClassName: programName,
          targetName: dynCall[1],
          line: lineNo,
          evidence: trimmed,
          isDynamic: true,
          dynamicReason: `COBOL dynamic CALL via working-storage variable ${dynCall[1]}`,
        });
      }

      // Internal PERFORM paragraph
      const performMatch = trimmed.match(/\bPERFORM\s+([A-Z0-9][A-Z0-9-]{2,})\b/i);
      if (performMatch && !/^(UNTIL|VARYING|TIMES)$/i.test(performMatch[1])) {
        calls.push({
          callerFnName: activePara.name,
          callerClassName: programName,
          targetName: performMatch[1],
          line: lineNo,
          evidence: trimmed,
        });
      }

      // Data ops: EXEC SQL or READ/WRITE/REWRITE
      if (/\b(READ|SELECT|FETCH)\b/i.test(trimmed)) {
        dataOps.push({
          fnName: activePara.name,
          op: 'READ',
          storeName: /ACCT|ACCOUNT/i.test(trimmed) ? 'VSAM / DB2 Account Table' : 'Mainframe VSAM / DB2 Store',
          line: lineNo,
          evidence: trimmed,
          certainty: 'confirmed',
        });
      }
      if (/\b(WRITE|REWRITE|INSERT|UPDATE)\b/i.test(trimmed)) {
        dataOps.push({
          fnName: activePara.name,
          op: 'WRITE',
          storeName: /TXN|TRANS|LOG/i.test(trimmed) ? 'DB2 Transaction Ledger' : 'Mainframe VSAM / DB2 Store',
          line: lineNo,
          evidence: trimmed,
          certainty: 'confirmed',
        });
      }
    }

    if (activePara) {
      functions.push({
        id: `fn:${modName}.${activePara.name}`,
        name: activePara.name,
        qualifiedName: `${modName}.${activePara.name}`,
        moduleId: `mod:${modName}`,
        className: programName,
        file: file.path,
        line: activePara.line,
        endLine: lines.length,
        signature: `${activePara.name} SECTION`,
        layer,
        isEntryPoint: activePara.name.includes('MAIN') || functions.length === 0,
      });
    }

    return {
      path: file.path,
      name: modName,
      language: 'cobol',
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
