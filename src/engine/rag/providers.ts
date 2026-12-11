import { tokenize } from './text';
import type {
  EmbeddingProvider,
  GenerationProvider,
  RagProviderConfig,
  RetrievedChunk,
} from './types';

/**
 * Providers for the RAG layer.
 *
 * Default: fully local. `LocalTfidfEmbeddingProvider` is a hashing
 * TF-IDF vectoriser implemented in TypeScript — it needs no API key,
 * no network and no model download, and user source never leaves the
 * browser. It is a lexical embedding, not a neural one: it matches on
 * shared vocabulary (helped by identifier splitting + synonyms), so it
 * will not understand a paraphrase with zero word overlap. That limit
 * is exactly what the optional API provider below removes.
 *
 * Optional: any OpenAI-compatible endpoint, enabled only when a caller
 * passes an API key in RagProviderConfig. Nothing here reads a key by
 * itself and no key is required to run CodeAtlas.
 */

const LOCAL_DIMENSIONS = 512;

function hashTerm(term: string): number {
  // FNV-1a, stable across runs so vectors are reproducible.
  let hash = 0x811c9dc5;
  for (let i = 0; i < term.length; i++) {
    hash ^= term.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export class LocalTfidfEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'local-tfidf-hashing';
  readonly isLocal = true;
  private idf = new Map<string, number>();
  private fittedDocCount = 0;

  fit(texts: string[]): void {
    const documentFrequency = new Map<string, number>();
    for (const text of texts) {
      for (const term of new Set(tokenize(text))) {
        documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
      }
    }
    this.fittedDocCount = texts.length;
    this.idf.clear();
    for (const [term, df] of documentFrequency) {
      this.idf.set(term, Math.log(1 + texts.length / (1 + df)) + 1);
    }
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    return texts.map((text) => this.embedText(text));
  }

  /** Synchronous single-text embedding (the local provider needs no I/O). */
  embedText(text: string): Float32Array {
    const vector = new Float32Array(LOCAL_DIMENSIONS);
    const termFreq = new Map<string, number>();
    for (const token of tokenize(text)) {
      termFreq.set(token, (termFreq.get(token) ?? 0) + 1);
    }
    for (const [term, tf] of termFreq) {
      const hash = hashTerm(term);
      const bucket = hash % LOCAL_DIMENSIONS;
      // Signed hashing: collisions cancel out instead of always adding.
      const sign = hash & 0x80000000 ? -1 : 1;
      const idf = this.idf.get(term) ?? (this.fittedDocCount > 0 ? 1.5 : 1);
      vector[bucket] += sign * (1 + Math.log(tf)) * idf;
    }
    let norm = 0;
    for (const value of vector) norm += value * value;
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (let i = 0; i < vector.length; i++) vector[i] /= norm;
    }
    return vector;
  }
}

/** OpenAI-compatible embeddings endpoint. Only constructed with a key. */
export class ApiEmbeddingProvider implements EmbeddingProvider {
  readonly isLocal = false;
  readonly name: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(config: Required<Pick<RagProviderConfig, 'apiKey'>> & RagProviderConfig) {
    this.apiKey = config.apiKey;
    this.baseUrl = (config.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '');
    this.model = config.embeddingModel ?? 'text-embedding-3-small';
    this.name = `api-embeddings:${this.model}`;
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    const response = await fetch(`${this.baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({ model: this.model, input: texts }),
    });
    if (!response.ok) {
      throw new Error(`Embedding API returned ${response.status}`);
    }
    const payload = (await response.json()) as {
      data: Array<{ index: number; embedding: number[] }>;
    };
    const vectors = new Array<Float32Array>(texts.length);
    for (const item of payload.data) {
      vectors[item.index] = Float32Array.from(item.embedding);
    }
    return vectors;
  }
}

/**
 * Default generation: extractive and citation-backed. It composes the
 * answer only from lines that exist in the retrieved chunks and says
 * so — it never invents behaviour the code does not show.
 */
export class ExtractiveGenerationProvider implements GenerationProvider {
  readonly name = 'extractive-local';
  readonly mode = 'extractive-local' as const;

  async generate(question: string, retrieved: RetrievedChunk[]): Promise<string> {
    if (retrieved.length === 0) {
      return `No matching code was found in this codebase for "${question}". Try naming a function, module or behaviour (for example "where is the balance checked?").`;
    }
    const lines: string[] = [
      `Based on the ${retrieved.length} most relevant code chunk${retrieved.length === 1 ? '' : 's'} retrieved locally (extractive answer — quoted from source, no LLM):`,
      '',
    ];
    for (const item of retrieved) {
      const { chunk, citation } = item;
      lines.push(
        `• ${chunk.title} (${chunk.layer} layer) [${citation.marker}] — ${citation.label}`,
      );
      for (const salient of salientLines(chunk.content)) {
        lines.push(`    ${salient}`);
      }
    }
    lines.push(
      '',
      'Open any citation to read the full chunk in source. Retrieval is lexical (local TF-IDF + BM25), so wording that shares no vocabulary with the code may miss.',
    );
    return lines.join('\n');
  }
}

/** Pick the lines of a chunk that carry behaviour: comments, guards, calls, returns. */
function salientLines(content: string, max = 3): string[] {
  const picked: string[] = [];
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line === '{' || line === '}' || line === '};') continue;
    if (
      line.startsWith('//') ||
      line.startsWith('#') ||
      line.startsWith('*') ||
      /\b(return|if|throw|raise|CALL|PERFORM|WRITE|READ)\b/.test(line) ||
      /[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(line)
    ) {
      picked.push(line.length > 110 ? `${line.slice(0, 107)}…` : line);
      if (picked.length >= max) break;
    }
  }
  return picked;
}

/**
 * Optional LLM generation over the same retrieved chunks. Only used
 * when a key is configured; queryRag falls back to extractive output
 * if the call fails, and the answer is labelled `llm-api`.
 */
export class ApiGenerationProvider implements GenerationProvider {
  readonly mode = 'llm-api' as const;
  readonly name: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(config: Required<Pick<RagProviderConfig, 'apiKey'>> & RagProviderConfig) {
    this.apiKey = config.apiKey;
    this.baseUrl = (config.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '');
    this.model = config.chatModel ?? 'gpt-4o-mini';
    this.name = `api-chat:${this.model}`;
  }

  async generate(question: string, retrieved: RetrievedChunk[]): Promise<string> {
    const context = retrieved
      .map(
        (item) =>
          `[${item.citation.marker}] ${item.citation.label} — ${item.chunk.title}\n${item.chunk.content}`,
      )
      .join('\n\n');
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.1,
        messages: [
          {
            role: 'system',
            content:
              'Answer only from the supplied code chunks. Cite every claim with its [n] marker. If the chunks do not answer the question, say so plainly. Never invent functions, files or behaviour.',
          },
          {
            role: 'user',
            content: `Question: ${question}\n\nCode chunks:\n${context}`,
          },
        ],
      }),
    });
    if (!response.ok) {
      throw new Error(`Chat API returned ${response.status}`);
    }
    const payload = (await response.json()) as {
      choices: Array<{ message: { content: string } }>;
    };
    const text = payload.choices[0]?.message.content?.trim();
    if (!text) throw new Error('Chat API returned an empty answer');
    return text;
  }
}

/** Local provider unless a key is configured — the only decision point. */
export function embeddingProviderFromConfig(
  config?: RagProviderConfig,
): EmbeddingProvider {
  if (config?.apiKey) return new ApiEmbeddingProvider({ ...config, apiKey: config.apiKey });
  return new LocalTfidfEmbeddingProvider();
}

export function generationProviderFromConfig(
  config?: RagProviderConfig,
): GenerationProvider {
  if (config?.apiKey) return new ApiGenerationProvider({ ...config, apiKey: config.apiKey });
  return new ExtractiveGenerationProvider();
}
