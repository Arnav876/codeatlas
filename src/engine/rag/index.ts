import type { CodeGraph, GraphModule, ParsedFunction } from '../types';
import {
  embeddingProviderFromConfig,
  ExtractiveGenerationProvider,
  generationProviderFromConfig,
  LocalTfidfEmbeddingProvider,
} from './providers';
import {
  bm25Scores,
  buildBm25Index,
  cosineSimilarity,
  expandQueryTokens,
  tokenize,
  type Bm25Index,
} from './text';
import type {
  IndexCodebaseOptions,
  QueryRagOptions,
  RagAnswer,
  RagChunk,
  RagIndex,
  RetrievedChunk,
} from './types';

export * from './types';
export {
  ApiEmbeddingProvider,
  ApiGenerationProvider,
  ExtractiveGenerationProvider,
  LocalTfidfEmbeddingProvider,
  embeddingProviderFromConfig,
  generationProviderFromConfig,
} from './providers';

/**
 * CodeAtlas RAG pipeline (engine vertical — UI consumes this contract):
 *
 *   CodeGraph ──chunk──▶ function/section chunks with file:line metadata
 *             ──embed──▶ local TF-IDF hashing vectors (offline, no key)
 *   question  ──retrieve──▶ hybrid vector + BM25, reranked top-k
 *             ──generate──▶ extractive, citation-backed answer
 *                            (optional LLM only if a key is configured)
 *
 * Nothing leaves the browser in the default configuration.
 */

const MAX_FUNCTION_CHUNK_LINES = 80;
const SECTION_WINDOW_LINES = 40;
const SECTION_OVERLAP_LINES = 8;
const MIN_SECTION_LINES = 4;
/** Below this hybrid score an answer would be guessing, so we say so. */
const NO_MATCH_THRESHOLD = 0.08;

// ---------------------------------------------------------------- chunking

function sliceLines(content: string, startLine: number, endLine: number): string {
  const lines = content.split('\n');
  const start = Math.max(1, startLine);
  const end = Math.min(lines.length, Math.max(start, endLine));
  return lines.slice(start - 1, end).join('\n');
}

function makeChunk(
  partial: Omit<RagChunk, 'searchText'> & { context: string },
): RagChunk {
  const { context, ...chunk } = partial;
  return {
    ...chunk,
    searchText: `${chunk.title} ${chunk.file} ${chunk.moduleName} ${chunk.layer} ${context}\n${chunk.content}`,
  };
}

function chunkModule(graph: CodeGraph, module: GraphModule): RagChunk[] {
  const content = graph.files[module.file] ?? '';
  if (!content.trim()) return [];
  const totalLines = content.split('\n').length;
  const chunks: RagChunk[] = [];
  const functions = [...module.functions].sort((a, b) => a.line - b.line);

  const pushSection = (
    kind: 'file-header' | 'section',
    startLine: number,
    endLine: number,
    title: string,
  ) => {
    for (
      let start = startLine;
      start <= endLine;
      start += SECTION_WINDOW_LINES - SECTION_OVERLAP_LINES
    ) {
      const end = Math.min(endLine, start + SECTION_WINDOW_LINES - 1);
      if (end - start + 1 < MIN_SECTION_LINES && chunks.length > 0) break;
      const text = sliceLines(content, start, end);
      if (!text.trim()) break;
      chunks.push(
        makeChunk({
          id: `chunk:${module.file}:${start}-${end}`,
          kind,
          title,
          file: module.file,
          startLine: start,
          endLine: end,
          moduleId: module.id,
          moduleName: module.name,
          layer: module.layer,
          language: module.language,
          content: text,
          context: module.classes.join(' '),
        }),
      );
      if (end >= endLine) break;
    }
  };

  if (functions.length === 0) {
    pushSection('section', 1, totalLines, module.name);
    return chunks;
  }

  // Imports / class declaration / fields before the first function.
  const firstFnLine = functions[0].line;
  if (firstFnLine > MIN_SECTION_LINES) {
    pushSection('file-header', 1, firstFnLine - 1, `${module.name} (file header)`);
  }

  let coveredUntil = firstFnLine - 1;
  for (const fn of functions) {
    // Non-function code between functions (constants, helpers the adapter
    // did not surface) still deserves a searchable chunk.
    if (fn.line > coveredUntil + MIN_SECTION_LINES) {
      pushSection('section', coveredUntil + 1, fn.line - 1, `${module.name} (section)`);
    }
    chunks.push(...chunkFunction(graph, module, fn, content, totalLines));
    coveredUntil = Math.max(coveredUntil, Math.min(fn.endLine, totalLines));
  }
  if (totalLines > coveredUntil + MIN_SECTION_LINES) {
    pushSection('section', coveredUntil + 1, totalLines, `${module.name} (section)`);
  }
  return chunks;
}

function chunkFunction(
  graph: CodeGraph,
  module: GraphModule,
  fn: ParsedFunction,
  content: string,
  totalLines: number,
): RagChunk[] {
  const startLine = Math.max(1, fn.line);
  const endLine = Math.min(totalLines, Math.max(startLine, fn.endLine));
  const title = fn.className ? `${fn.className}.${fn.name}` : fn.name;
  // Callees/callees context helps "what does X call / who calls X" queries.
  const related = graph.callEdges
    .filter((e) => e.fromFunction === fn.name || e.toFunction === fn.name)
    .map((e) => `${e.fromFunction ?? ''} ${e.toFunction ?? ''}`)
    .join(' ');
  const chunks: RagChunk[] = [];
  for (
    let start = startLine;
    start <= endLine;
    start += MAX_FUNCTION_CHUNK_LINES - SECTION_OVERLAP_LINES
  ) {
    const end = Math.min(endLine, start + MAX_FUNCTION_CHUNK_LINES - 1);
    chunks.push(
      makeChunk({
        id: `chunk:${fn.id}:${start}-${end}`,
        kind: 'function',
        title: endLine - startLine + 1 > MAX_FUNCTION_CHUNK_LINES
          ? `${title} (lines ${start}-${end})`
          : title,
        file: module.file,
        startLine: start,
        endLine: end,
        moduleId: module.id,
        moduleName: module.name,
        layer: fn.layer,
        language: module.language,
        functionId: fn.id,
        functionName: fn.name,
        className: fn.className,
        content: sliceLines(content, start, end),
        context: `${fn.signature} ${fn.qualifiedName} ${related}`,
      }),
    );
    if (end >= endLine) break;
  }
  return chunks;
}

/** Chunk every loaded file of a codebase. Exported for tests/inspection. */
export function chunkCodebase(graph: CodeGraph): RagChunk[] {
  const chunks: RagChunk[] = [];
  const coveredFiles = new Set<string>();
  for (const module of graph.modules) {
    coveredFiles.add(module.file);
    chunks.push(...chunkModule(graph, module));
  }
  // Files the analyzer did not turn into modules (docs, config, …) are
  // still answerable material, chunked as plain sections.
  for (const [path, content] of Object.entries(graph.files)) {
    if (coveredFiles.has(path) || !content.trim()) continue;
    const totalLines = content.split('\n').length;
    for (
      let start = 1;
      start <= totalLines;
      start += SECTION_WINDOW_LINES - SECTION_OVERLAP_LINES
    ) {
      const end = Math.min(totalLines, start + SECTION_WINDOW_LINES - 1);
      const text = sliceLines(content, start, end);
      if (!text.trim()) break;
      chunks.push(
        makeChunk({
          id: `chunk:${path}:${start}-${end}`,
          kind: 'section',
          title: path.split('/').pop() ?? path,
          file: path,
          startLine: start,
          endLine: end,
          moduleId: `file:${path}`,
          moduleName: path.split('/').pop() ?? path,
          layer: 'business',
          language: graph.primaryLanguage,
          content: text,
          context: '',
        }),
      );
      if (end >= totalLines) break;
    }
  }
  return chunks;
}

// ---------------------------------------------------------------- indexing

const bm25ByIndex = new WeakMap<RagIndex, Bm25Index>();

function finishIndex(
  graph: CodeGraph,
  chunks: RagChunk[],
  embeddingProvider: RagIndex['embeddingProvider'],
  vectors: Float32Array[],
): RagIndex {
  const index: RagIndex = {
    projectId: graph.projectId,
    projectName: graph.projectName,
    chunks,
    embeddingProvider,
    vectors,
    stats: {
      fileCount: Object.keys(graph.files).length,
      chunkCount: chunks.length,
      functionChunks: chunks.filter((c) => c.kind === 'function').length,
      sectionChunks: chunks.filter((c) => c.kind !== 'function').length,
    },
  };
  bm25ByIndex.set(index, buildBm25Index(chunks.map((c) => c.searchText)));
  return index;
}

/**
 * Synchronous, fully-local index — what the UI uses by default.
 * No key, no network, source stays in the browser.
 */
export function indexCodebaseLocal(graph: CodeGraph): RagIndex {
  const chunks = chunkCodebase(graph);
  const provider = new LocalTfidfEmbeddingProvider();
  const texts = chunks.map((c) => c.searchText);
  provider.fit(texts);
  const vectors = texts.map((text) => provider.embedText(text));
  return finishIndex(graph, chunks, provider, vectors);
}

/**
 * Index a codebase, optionally with an API embedding provider when a
 * key is configured. Falls back to the local provider if the API call
 * fails, so a bad key never breaks exploration.
 */
export async function indexCodebase(
  graph: CodeGraph,
  options: IndexCodebaseOptions = {},
): Promise<RagIndex> {
  const provider =
    options.embeddingProvider ?? embeddingProviderFromConfig(options.config);
  if (provider.isLocal && provider instanceof LocalTfidfEmbeddingProvider) {
    return indexCodebaseLocal(graph);
  }
  const chunks = chunkCodebase(graph);
  const texts = chunks.map((c) => c.searchText);
  try {
    provider.fit?.(texts);
    const vectors = await provider.embed(texts);
    return finishIndex(graph, chunks, provider, vectors);
  } catch {
    return indexCodebaseLocal(graph);
  }
}

// --------------------------------------------------------------- retrieval

/**
 * Hybrid retrieval: embedding cosine + BM25 keyword score, merged,
 * then reranked with exact-identifier boosts and a per-file diversity
 * penalty so one large file cannot fill the whole answer.
 */
export async function retrieveChunks(
  index: RagIndex,
  question: string,
  topK = 5,
): Promise<RetrievedChunk[]> {
  if (index.chunks.length === 0 || !question.trim()) return [];
  const queryTokens = expandQueryTokens(question);
  if (queryTokens.length === 0) return [];

  const bm25 = bm25ByIndex.get(index) ??
    buildBm25Index(index.chunks.map((c) => c.searchText));
  bm25ByIndex.set(index, bm25);
  const keywordRaw = bm25Scores(bm25, queryTokens);
  const maxKeyword = Math.max(...keywordRaw, 0);

  let queryVector: Float32Array;
  if (index.embeddingProvider instanceof LocalTfidfEmbeddingProvider) {
    queryVector = index.embeddingProvider.embedText(queryTokens.join(' '));
  } else {
    [queryVector] = await index.embeddingProvider.embed([question]);
  }

  const questionLower = question.toLowerCase();
  const scored = index.chunks.map((chunk, i) => {
    const vectorScore = cosineSimilarity(queryVector, index.vectors[i]);
    const keywordScore = maxKeyword > 0 ? keywordRaw[i] / maxKeyword : 0;
    let score = 0.55 * Math.max(0, vectorScore) + 0.45 * keywordScore;
    // Exact symbol / file mentions are the strongest possible signal.
    if (chunk.functionName && questionLower.includes(chunk.functionName.toLowerCase())) {
      score += 0.35;
    }
    if (questionLower.includes(chunk.moduleName.toLowerCase())) score += 0.15;
    // Title terms (function/class names) outweigh body-only matches.
    const titleTokens = new Set(tokenize(chunk.title));
    const titleHits = queryTokens.filter((t) => titleTokens.has(t)).length;
    score += Math.min(0.2, titleHits * 0.07);
    return { chunk, score, vectorScore, keywordScore };
  });

  scored.sort((a, b) => b.score - a.score);

  const perFileCount = new Map<string, number>();
  const reranked = scored
    .map((item) => {
      const seen = perFileCount.get(item.chunk.file) ?? 0;
      perFileCount.set(item.chunk.file, seen + 1);
      return { ...item, score: item.score * Math.pow(0.92, seen) };
    })
    .sort((a, b) => b.score - a.score)
    .filter((item) => item.score >= NO_MATCH_THRESHOLD)
    .slice(0, Math.max(1, topK));

  return reranked.map((item, i) => ({
    ...item,
    citation: {
      marker: i + 1,
      label: `${item.chunk.file}:${item.chunk.startLine}-${item.chunk.endLine}`,
      file: item.chunk.file,
      line: item.chunk.startLine,
      endLine: item.chunk.endLine,
      moduleId: item.chunk.moduleId,
      functionId: item.chunk.functionId,
      chunkId: item.chunk.id,
    },
  }));
}


/**
 * One-line answer templated from the top retrieved chunk, e.g.
 * "Balance is checked in AccountService.checkBalance
 * (src/business/AccountService.java:12) [1]." Deterministic — no LLM.
 */
export function summarizeTopHit(retrieved: RetrievedChunk[]): string {
  const top = retrieved[0];
  if (!top) return '';
  const { chunk, citation } = top;
  const where = `${chunk.file}:${chunk.startLine}`;
  if (chunk.kind === 'function' && chunk.functionName) {
    const owner = chunk.className || chunk.moduleName;
    return `The best match is ${owner}.${chunk.functionName} (${where}) [${citation.marker}].`;
  }
  return `The best match is in ${chunk.moduleName} (${where}) [${citation.marker}].`;
}

// ------------------------------------------------------------------- query

/**
 * Ask a question about an indexed codebase. Default generation is
 * extractive and local; an LLM is used only when a key is configured,
 * and any API failure falls back to the extractive answer.
 */
export async function queryRag(
  index: RagIndex,
  question: string,
  options: QueryRagOptions = {},
): Promise<RagAnswer> {
  const retrieved = await retrieveChunks(index, question, options.topK ?? 5);
  const provider =
    options.generationProvider ?? generationProviderFromConfig(options.config);

  let answer: string;
  let generation = provider.mode;
  let generationProvider = provider.name;
  try {
    answer = await provider.generate(question, retrieved);
  } catch {
    const fallback = new ExtractiveGenerationProvider();
    answer = await fallback.generate(question, retrieved);
    generation = fallback.mode;
    generationProvider = `${fallback.name} (API generation failed, fell back)`;
  }

  const highlightedFiles: string[] = [];
  const highlightedNodeIds: string[] = [];
  for (const item of retrieved) {
    if (!highlightedFiles.includes(item.chunk.file)) {
      highlightedFiles.push(item.chunk.file);
    }
    for (const id of [item.chunk.functionId, item.chunk.moduleId]) {
      if (id && !highlightedNodeIds.includes(id)) highlightedNodeIds.push(id);
    }
  }

  return {
    question,
    summary: summarizeTopHit(retrieved),
    answer,
    citations: retrieved.map((r) => r.citation),
    retrieved,
    highlightedFiles,
    highlightedNodeIds,
    noMatch: retrieved.length === 0,
    generation,
    embeddingProvider: index.embeddingProvider.name,
    generationProvider,
  };
}
