export type SupportedLanguage = 'java' | 'python' | 'typescript' | 'cobol' | 'fortran';

export type ArchLayer = 'presentation' | 'business' | 'data' | 'external';

export type EntityKind =
  | 'Repository'
  | 'File'
  | 'Module'
  | 'Class'
  | 'Function'
  | 'Variable'
  | 'API'
  | 'Database'
  | 'ExternalSystem';

export type EdgeKind =
  | 'CONTAINS'
  | 'IMPORTS'
  | 'CALLS'
  | 'READS'
  | 'WRITES'
  | 'DEPENDS_ON'
  | 'INVOKES_API';

export type Certainty = 'confirmed' | 'inferred' | 'unresolved';

export interface SourceFileInput {
  path: string;
  content: string;
}

export interface ParsedImport {
  target: string; // module, package, class, or copybook name
  symbols: string[];
  line: number;
  evidence: string;
}

export interface ParsedFunction {
  id: string;
  name: string;
  qualifiedName: string;
  moduleId: string;
  className?: string;
  file: string;
  line: number;
  endLine: number;
  signature: string;
  layer: ArchLayer;
  isEntryPoint?: boolean;
  isExternalBoundary?: boolean;
}

export interface ParsedCall {
  callerFnName: string;
  callerClassName?: string;
  targetName: string;
  receiverName?: string; // e.g., transactionService, db, accountRepo
  line: number;
  evidence: string;
  isDynamic?: boolean;
  isExternalHint?: boolean;
  dynamicReason?: string;
}

export interface ParsedDataOp {
  fnName: string;
  op: 'READ' | 'WRITE' | 'API';
  storeName: string;
  line: number;
  evidence: string;
  certainty: Certainty;
}

export interface ParsedFileUnit {
  path: string;
  name: string;
  language: SupportedLanguage;
  layer: ArchLayer;
  entityKind: EntityKind;
  packageOrNamespace?: string;
  classes: string[];
  imports: ParsedImport[];
  functions: ParsedFunction[];
  calls: ParsedCall[];
  dataOps: ParsedDataOp[];
  lineCount: number;
}

export interface LanguageAdapter {
  id: SupportedLanguage;
  label: string;
  extensions: string[];
  status: 'active' | 'adapter-ready';
  description: string;
  parseFile(file: SourceFileInput): ParsedFileUnit;
}

export interface GraphModule {
  id: string;
  name: string;
  file: string;
  language: SupportedLanguage;
  layer: ArchLayer;
  entityKind: EntityKind;
  classes: string[];
  functions: ParsedFunction[];
  imports: ParsedImport[];
  lineCount: number;
}

export interface GraphEdge {
  id: string;
  from: string; // moduleId or fnId or storeId
  to: string;
  fromModule?: string;
  toModule?: string;
  fromFunction?: string;
  toFunction?: string;
  kind: EdgeKind;
  certainty: Certainty;
  file: string;
  line: number;
  evidence: string;
  label?: string;
  count?: number;
}

export interface DataStoreNode {
  id: string;
  name: string;
  kind: 'Database' | 'ExternalSystem' | 'API';
  layer: ArchLayer;
  referencedBy: Array<{ file: string; line: number; op: 'READ' | 'WRITE' | 'API'; fnId: string }>;
}

export interface WorkflowStep {
  step: number;
  fnId: string;
  moduleId: string;
  functionName: string;
  file: string;
  line: number;
  layer: ArchLayer;
  certainty: Certainty;
  opHint?: 'READ' | 'WRITE' | 'API' | 'ENTRY';
  evidence?: string;
}

export interface CodeGraph {
  projectId: string;
  projectName: string;
  description: string;
  primaryLanguage: SupportedLanguage;
  languages: SupportedLanguage[];
  analyzedAt: string;
  sourceOrigin: 'preset' | 'github' | 'zip' | 'local';
  files: Record<string, string>; // path -> content
  modules: GraphModule[];
  functions: ParsedFunction[];
  dataStores: DataStoreNode[];
  importEdges: GraphEdge[];
  callEdges: GraphEdge[];
  dataEdges: GraphEdge[];
  workflow: WorkflowStep[];
  stats: {
    fileCount: number;
    moduleCount: number;
    functionCount: number;
    confirmedEdges: number;
    inferredEdges: number;
    unresolvedEdges: number;
    dataOpsCount: number;
  };
}
