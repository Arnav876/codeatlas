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

const JAVA_BUILTINS = new Set([
  ...COMMON_KEYWORDS,
  'requireNonNull', 'ofNullable', 'empty', 'orElseThrow', 'builder', 'build',
  'stream', 'map', 'filter', 'collect', 'toList', 'info', 'warn', 'error', 'debug',
  'now', 'randomUUID', 'compareTo', 'multiply', 'subtract', 'add', 'ZERO',
]);

export const javaAdapter: LanguageAdapter = {
  id: 'java',
  label: 'Java',
  extensions: ['.java'],
  status: 'active',
  description: 'Parses packages, imports, Spring/enterprise classes, method scopes, service calls, repository R/W, and reflection.',
  parseFile(file: SourceFileInput): ParsedFileUnit {
    const lines = file.content.split(/\r?\n/);
    const modName = cleanModuleName(file.path);
    const { layer, entityKind } = inferLayerFromName(file.path, file.content);

    let packageOrNamespace: string | undefined;
    const classes: string[] = [];
    const imports: ParsedImport[] = [];
    const functions: ParsedFunction[] = [];
    const calls: ParsedCall[] = [];
    const dataOps: ParsedDataOp[] = [];

    // Collect field dependency types: fieldName -> ClassName
    const fieldTypes: Record<string, string> = {};

    let currentClass: string | undefined;
    let braceDepth = 0;
    let activeMethod: {
      name: string;
      line: number;
      signature: string;
      startBraceDepth: number;
    } | null = null;

    const methodRegex =
      /^\s*(?:public|private|protected)?\s*(?:static\s+|final\s+|synchronized\s+)*([\w<>\[\],\s.?]+?)\s+([a-zA-Z_][\w]*)\s*\(([^)]*)\)\s*(?:throws\s+[\w,\s]+)?\{?\s*$/;

    for (let i = 0; i < lines.length; i++) {
      const lineNo = i + 1;
      const raw = lines[i];
      const trimmed = raw.trim();

      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
        continue;
      }

      const pkgMatch = trimmed.match(/^package\s+([\w.]+)\s*;/);
      if (pkgMatch) {
        packageOrNamespace = pkgMatch[1];
      }

      const impMatch = trimmed.match(/^import\s+(?:static\s+)?([\w.*]+)\s*;/);
      if (impMatch) {
        const parts = impMatch[1].split('.');
        const target = parts[parts.length - 1] === '*' ? parts[parts.length - 2] || impMatch[1] : parts[parts.length - 1];
        imports.push({
          target,
          symbols: [target],
          line: lineNo,
          evidence: trimmed,
        });
      }

      const clsMatch = trimmed.match(/(?:class|interface|record|enum)\s+([A-Z][\w]*)/);
      if (clsMatch) {
        currentClass = clsMatch[1];
        if (!classes.includes(currentClass)) classes.push(currentClass);
      }

      // Field declarations for resolving injected services like `private final AccountService accountService;`
      const fieldMatch = trimmed.match(/^(?:private|protected|public)?\s*(?:final\s+)?([A-Z][\w<>]*)\s+([a-z][\w]*)\s*;/);
      if (fieldMatch && !activeMethod) {
        fieldTypes[fieldMatch[2]] = fieldMatch[1].replace(/<.*>/, '');
      }

      // Check method declaration before updating braceDepth
      const mMatch = raw.match(methodRegex);
      if (
        !activeMethod &&
        mMatch &&
        !trimmed.startsWith('if ') &&
        !trimmed.startsWith('for ') &&
        !trimmed.startsWith('while ') &&
        !trimmed.startsWith('switch ') &&
        !trimmed.startsWith('catch ') &&
        !trimmed.startsWith('return ') &&
        mMatch[2] !== currentClass // skip constructor unless needed, or keep if desired
      ) {
        const fnName = mMatch[2];
        const prevLine = i > 0 ? lines[i - 1].trim() : '';
        const isEntryPoint =
          layer === 'presentation' ||
          prevLine.includes('Mapping') ||
          fnName === 'main' ||
          fnName.startsWith('submit') ||
          fnName.startsWith('handle');

        activeMethod = {
          name: fnName,
          line: lineNo,
          signature: `${fnName}(${mMatch[3].trim()})`,
          startBraceDepth: braceDepth,
        };

        // Detect calls inside method body
        void isEntryPoint;
      }

      // Track braces on this line
      const openBraces = (raw.match(/\{/g) || []).length;
      const closeBraces = (raw.match(/\}/g) || []).length;

      if (activeMethod) {
        // Scan for dynamic/reflection calls
        if (/Class\.forName|\.getMethod\(|\.invoke\(|ApplicationContext\.getBean/.test(trimmed)) {
          calls.push({
            callerFnName: activeMethod.name,
            callerClassName: currentClass,
            targetName: 'dynamicReflectiveCall',
            line: lineNo,
            evidence: trimmed,
            isDynamic: true,
            dynamicReason: 'Java reflection / dynamic bean lookup cannot be statically proven',
          });
        }

        // Scan for method calls inside activeMethod (skip declaration line itself)
        if (lineNo > activeMethod.line) {
          const callRegex = /(?:([a-zA-Z_][\w]*)\.)?([a-zA-Z_][\w]*)\s*\(/g;
          let cm: RegExpExecArray | null;
          while ((cm = callRegex.exec(trimmed)) !== null) {
            const receiver = cm[1];
            const fnTarget = cm[2];
            if (JAVA_BUILTINS.has(fnTarget)) continue;
            if (receiver && ['log', 'logger', 'System', 'Math', 'Objects', 'String', 'Collections'].includes(receiver)) {
              continue;
            }
            const resolvedReceiver = receiver ? fieldTypes[receiver] || receiver : undefined;
            const isExt =
              Boolean(resolvedReceiver && /gateway|client|external|sms|http|resttemplate|webclient/i.test(resolvedReceiver)) ||
              /http|gateway|webhook|sms/i.test(fnTarget);

            calls.push({
              callerFnName: activeMethod.name,
              callerClassName: currentClass,
              targetName: fnTarget,
              receiverName: resolvedReceiver,
              line: lineNo,
              evidence: trimmed,
              isExternalHint: isExt,
            });
          }

          // Detect Data Ops (Reads / Writes / External API)
          if (/\b(findBy|getBy|select|read|load|fetch|existsBy|query)\w*\s*\(/i.test(trimmed) || /\bSELECT\b/i.test(trimmed)) {
            const store = inferStoreName(trimmed, fieldTypes, modName);
            dataOps.push({
              fnName: activeMethod.name,
              op: 'READ',
              storeName: store,
              line: lineNo,
              evidence: trimmed,
              certainty: store.includes('Database') || /repo|dao|sql|db/i.test(trimmed) ? 'confirmed' : 'inferred',
            });
          }
          if (/\b(save|insert|update|delete|persist|debit|credit|write|commit)\w*\s*\(/i.test(trimmed) || /\b(INSERT|UPDATE|DELETE)\b/i.test(trimmed)) {
            const store = inferStoreName(trimmed, fieldTypes, modName);
            dataOps.push({
              fnName: activeMethod.name,
              op: 'WRITE',
              storeName: store,
              line: lineNo,
              evidence: trimmed,
              certainty: store.includes('Database') || /repo|dao|sql|db|save|persist/i.test(trimmed) ? 'confirmed' : 'inferred',
            });
          }
          if (/\b(charge|authorize|sendSms|dispatch|postForObject|exchange|invokeGateway)\w*\s*\(/i.test(trimmed)) {
            dataOps.push({
              fnName: activeMethod.name,
              op: 'API',
              storeName: inferExternalName(trimmed),
              line: lineNo,
              evidence: trimmed,
              certainty: 'confirmed',
            });
          }
        }
      }

      braceDepth += openBraces - closeBraces;

      if (activeMethod && braceDepth <= activeMethod.startBraceDepth && closeBraces > 0 && lineNo > activeMethod.line) {
        const prevLine = activeMethod.line >= 2 ? lines[activeMethod.line - 2].trim() : '';
        functions.push({
          id: `fn:${modName}.${activeMethod.name}`,
          name: activeMethod.name,
          qualifiedName: `${modName}.${activeMethod.name}`,
          moduleId: `mod:${modName}`,
          className: currentClass,
          file: file.path,
          line: activeMethod.line,
          endLine: lineNo,
          signature: activeMethod.signature,
          layer,
          isEntryPoint:
            layer === 'presentation' ||
            prevLine.includes('Mapping') ||
            activeMethod.name === 'main' ||
            activeMethod.name.startsWith('submit'),
          isExternalBoundary: layer === 'external',
        });
        activeMethod = null;
      }
    }

    return {
      path: file.path,
      name: modName,
      language: 'java',
      layer,
      entityKind,
      packageOrNamespace,
      classes,
      imports,
      functions,
      calls,
      dataOps,
      lineCount: lines.length,
    };
  },
};

function inferStoreName(line: string, fieldTypes: Record<string, string>, modName: string): string {
  for (const [field, type] of Object.entries(fieldTypes)) {
    if (line.includes(`${field}.`) && /repo|dao|db|store/i.test(type)) {
      return `${type.replace(/Repository|Repo|Dao/i, '')} Database`;
    }
  }
  if (/account/i.test(line)) return 'Account Database';
  if (/transaction|txn|order/i.test(line)) return 'Transaction Database';
  if (/customer|user/i.test(line)) return 'Customer Database';
  return `${modName.replace(/Repository|Service/i, '')} Database`;
}

function inferExternalName(line: string): string {
  if (/sms|notif/i.test(line)) return 'SMS / Notification Gateway';
  if (/payment|card|stripe|charge/i.test(line)) return 'Payment Gateway';
  return 'External API';
}
