/**
 * Tokenisation + BM25 keyword scoring for the RAG layer.
 * Identifiers are split on camelCase / snake_case so a question like
 * "where is the balance checked?" can match `checkBalance`.
 */

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'what', 'where', 'when', 'which', 'who', 'whom', 'how', 'why',
  'does', 'do', 'did', 'done', 'in', 'on', 'at', 'to', 'from', 'of',
  'for', 'with', 'and', 'or', 'not', 'no', 'if', 'then', 'than', 'that',
  'this', 'it', 'its', 'as', 'by', 'into', 'about', 'show', 'me', 'tell',
  'explain', 'find', 'get', 'happens', 'happen', 'code', 'function',
  'file', 'class', 'method', 'please', 'can', 'could', 'would', 'should',
]);

/** Small domain synonym map so plain words reach code vocabulary. */
const SYNONYMS: Record<string, string[]> = {
  payment: ['transaction', 'pay', 'charge', 'settlement'],
  pay: ['payment', 'transaction', 'charge'],
  money: ['amount', 'balance', 'account'],
  balance: ['funds', 'checkbalance', 'amount'],
  login: ['auth', 'authenticate', 'session', 'user'],
  auth: ['login', 'authenticate', 'session'],
  database: ['repository', 'db', 'save', 'persist', 'store'],
  save: ['persist', 'store', 'repository', 'write'],
  email: ['notification', 'notify', 'receipt', 'send'],
  notify: ['notification', 'email', 'receipt'],
  order: ['checkout', 'cart', 'purchase'],
  checkout: ['order', 'cart', 'payment'],
  stock: ['inventory', 'reserve', 'quantity'],
  inventory: ['stock', 'reserve'],
  risk: ['exposure', 'ledger', 'calculate'],
  validate: ['check', 'verify', 'valid'],
  check: ['validate', 'verify'],
};

export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const raw of text.split(/[^A-Za-z0-9]+/)) {
    if (!raw) continue;
    // Split camelCase / PascalCase / acronym boundaries.
    const parts = raw
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .split(' ');
    for (const part of parts) {
      const token = part.toLowerCase();
      if (token.length < 2 || STOPWORDS.has(token)) continue;
      tokens.push(token);
    }
    // Keep the whole identifier too, so exact symbol names still match.
    const whole = raw.toLowerCase();
    if (whole.length >= 3 && !STOPWORDS.has(whole) && parts.length > 1) {
      tokens.push(whole);
    }
  }
  return tokens;
}

/** Query tokens plus synonym expansions (originals kept, expansions added). */
export function expandQueryTokens(question: string): string[] {
  const base = tokenize(question);
  const expanded = [...base];
  for (const token of base) {
    for (const synonym of SYNONYMS[token] ?? []) expanded.push(synonym);
  }
  return expanded;
}

export interface Bm25Index {
  docTokens: string[][];
  docLengths: number[];
  avgDocLength: number;
  documentFrequency: Map<string, number>;
}

export function buildBm25Index(texts: string[]): Bm25Index {
  const docTokens = texts.map(tokenize);
  const documentFrequency = new Map<string, number>();
  for (const tokens of docTokens) {
    for (const term of new Set(tokens)) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
  }
  const docLengths = docTokens.map((t) => t.length);
  const avgDocLength =
    docLengths.length > 0
      ? docLengths.reduce((sum, n) => sum + n, 0) / docLengths.length
      : 0;
  return { docTokens, docLengths, avgDocLength, documentFrequency };
}

/** Raw BM25 score of every document for the given query tokens. */
export function bm25Scores(index: Bm25Index, queryTokens: string[]): number[] {
  const k1 = 1.2;
  const b = 0.75;
  const totalDocs = index.docTokens.length;
  const uniqueQuery = [...new Set(queryTokens)];
  const idf = new Map<string, number>();
  for (const term of uniqueQuery) {
    const df = index.documentFrequency.get(term) ?? 0;
    idf.set(term, Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5)));
  }
  return index.docTokens.map((tokens, docIdx) => {
    if (tokens.length === 0) return 0;
    const termFreq = new Map<string, number>();
    for (const token of tokens) termFreq.set(token, (termFreq.get(token) ?? 0) + 1);
    const lengthNorm =
      1 - b + b * (index.docLengths[docIdx] / (index.avgDocLength || 1));
    let score = 0;
    for (const term of uniqueQuery) {
      const tf = termFreq.get(term) ?? 0;
      if (tf === 0) continue;
      score += (idf.get(term) ?? 0) * ((tf * (k1 + 1)) / (tf + k1 * lengthNorm));
    }
    return score;
  });
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
