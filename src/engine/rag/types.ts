import type { ArchLayer, SupportedLanguage } from '../types';

/**
 * Public contract for the CodeAtlas RAG layer.
 *
 * UI code should depend only on these types plus `indexCodebase` /
 * `queryRag` from `./index`. The default pipeline is fully local and
 * extractive: no API key, no network, and no LLM is involved unless a
 * caller explicitly configures an API provider (see providers.ts).
 */

export type RagChunkKind = 'function' | 'file-header' | 'section';

export interface RagChunk {
  id: string;
  kind: RagChunkKind;
  /** Human-readable title, e.g. `TransactionService.processTransaction`. */
  title: string;
  file: string;
  startLine: number;
  endLine: number;
  moduleId: string;
  moduleName: string;
  layer: ArchLayer;
  language: SupportedLanguage;
  functionId?: string;
  functionName?: string;
  className?: string;
  /** Exact source text of the chunk (what citations point at). */
  content: string;
  /**
   * Text actually embedded/searched: title + file + signature context
   * prepended to the source, so a query can match on names and paths
   * as well as on the code body.
   */
  searchText: string;
}

export interface RagCitation {
  /** 1-based marker used in the answer text, e.g. `[1]`. */
  marker: number;
  label: string;
  file: string;
  line: number;
  endLine: number;
  moduleId: string;
  functionId?: string;
  chunkId: string;
}

export interface RetrievedChunk {
  chunk: RagChunk;
  /** Final hybrid score after reranking, roughly 0..1 (higher is better). */
  score: number;
  /** Cosine similarity from the embedding provider, -1..1. */
  vectorScore: number;
  /** BM25 keyword score, normalised to 0..1 within this result set. */
  keywordScore: number;
  citation: RagCitation;
}

export type RagGenerationMode = 'extractive-local' | 'llm-api';

export interface RagAnswer {
  question: string;
  /** One-line templated summary from the top hit; '' on no-match. */
  summary: string;
  answer: string;
  citations: RagCitation[];
  retrieved: RetrievedChunk[];
  /** Files backing the answer, best first — for map highlighting. */
  highlightedFiles: string[];
  /** Module/function ids backing the answer — for map highlighting. */
  highlightedNodeIds: string[];
  /** True when nothing in the codebase matched well enough to answer. */
  noMatch: boolean;
  generation: RagGenerationMode;
  /** e.g. `local-tfidf-hashing` or the configured API model name. */
  embeddingProvider: string;
  generationProvider: string;
}

/** Anything that can turn text into dense vectors. */
export interface EmbeddingProvider {
  readonly name: string;
  readonly isLocal: boolean;
  /** Optional corpus fit step (the local TF-IDF provider uses it for IDF). */
  fit?(texts: string[]): void;
  embed(texts: string[]): Promise<Float32Array[]>;
}

/** Anything that can compose an answer from retrieved chunks. */
export interface GenerationProvider {
  readonly name: string;
  readonly mode: RagGenerationMode;
  generate(question: string, retrieved: RetrievedChunk[]): Promise<string>;
}

export interface RagProviderConfig {
  /**
   * API key for an OpenAI-compatible endpoint. When omitted (the default)
   * the pipeline stays fully local. Note: a key shipped in a browser app
   * is visible to anyone who loads the page — use a restricted/demo key.
   */
  apiKey?: string;
  /** OpenAI-compatible base URL. Defaults to https://api.openai.com/v1 */
  baseUrl?: string;
  embeddingModel?: string;
  chatModel?: string;
}

export interface RagIndex {
  projectId: string;
  projectName: string;
  chunks: RagChunk[];
  embeddingProvider: EmbeddingProvider;
  /** Chunk embeddings, aligned by index with `chunks`. */
  vectors: Float32Array[];
  stats: {
    fileCount: number;
    chunkCount: number;
    functionChunks: number;
    sectionChunks: number;
  };
}

export interface IndexCodebaseOptions {
  embeddingProvider?: EmbeddingProvider;
  config?: RagProviderConfig;
}

export interface QueryRagOptions {
  topK?: number;
  generationProvider?: GenerationProvider;
  config?: RagProviderConfig;
}
