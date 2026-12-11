import { sanitizeErrorMessage } from './redact';

/**
 * BYOK provider adapters — direct browser fetch, no backend.
 *
 * The user's API key lives in sessionStorage in the UI layer and is only
 * ever sent to the provider the user picked. Nothing here logs, persists,
 * or transmits a key anywhere else.
 */

export type ProviderId =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'openrouter'
  | 'ollama'
  | 'custom';

export interface ProviderDef {
  id: ProviderId;
  label: string;
  defaultModel: string;
  needsKey: boolean;
  /** Fixed API base for hosted providers; editable for ollama/custom. */
  defaultBaseUrl: string;
  baseUrlEditable: boolean;
  keyHint: string;
}

export const PROVIDERS: ProviderDef[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultModel: 'gemini-3.5-flash-lite',
    needsKey: true,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    baseUrlEditable: false,
    keyHint: 'Key from Google AI Studio',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    needsKey: true,
    defaultBaseUrl: 'https://api.openai.com/v1',
    baseUrlEditable: false,
    keyHint: 'Key from platform.openai.com',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    defaultModel: 'claude-sonnet-4-5',
    needsKey: true,
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    baseUrlEditable: false,
    keyHint: 'Key from console.anthropic.com',
  },
  {
    id: 'groq',
    label: 'Groq',
    defaultModel: 'llama-3.3-70b-versatile',
    needsKey: true,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    baseUrlEditable: false,
    keyHint: 'Key from console.groq.com',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultModel: 'openai/gpt-4o-mini',
    needsKey: true,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    baseUrlEditable: false,
    keyHint: 'Key from openrouter.ai',
  },
  {
    id: 'ollama',
    label: 'Ollama (local, no key)',
    defaultModel: 'llama3.1',
    needsKey: false,
    defaultBaseUrl: 'http://localhost:11434',
    baseUrlEditable: true,
    keyHint: 'No key — runs on your machine',
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-compatible',
    defaultModel: 'gpt-4o-mini',
    needsKey: true,
    defaultBaseUrl: '',
    baseUrlEditable: true,
    keyHint: 'Any OpenAI-compatible endpoint',
  },
];

export function providerDef(id: ProviderId): ProviderDef {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];
}

export interface ProviderConfig {
  provider: ProviderId;
  model: string;
  apiKey?: string;
  /** Overrides the provider default (required for custom). */
  baseUrl?: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  maxTokens?: number;
  temperature?: number;
  /**
   * The reply must be one JSON object (the agent's action protocol).
   * For Gemini this sets responseMimeType=application/json, which also
   * stops the model drifting into native function-call output.
   */
  jsonMode?: boolean;
  /** Internal fallback: omit Gemini toolConfig if the API rejects it. */
  omitGeminiToolConfig?: boolean;
  /** Backoff before the automatic 503 retry (injectable for tests). */
  retryDelayMs?: number;
}

export class ProviderError extends Error {
  readonly kind: 'config' | 'http' | 'network' | 'parse';
  readonly status?: number;
  /** Provider finish/block reason when known (e.g. Gemini MAX_TOKENS). */
  readonly finishReason?: string;
  constructor(
    kind: ProviderError['kind'],
    message: string,
    status?: number,
    finishReason?: string,
  ) {
    super(message);
    this.name = 'ProviderError';
    this.kind = kind;
    this.status = status;
    this.finishReason = finishReason;
  }
}

/**
 * Gemini thinking models spend output budget on hidden thought tokens, so
 * a small maxOutputTokens can return finishReason=MAX_TOKENS with no text
 * part at all. Keep thinking minimal for the agent's JSON-action loop:
 * Gemini 3.x uses thinkingLevel, Gemini 2.5 Flash uses thinkingBudget.
 */
function geminiThinkingConfig(model: string): Record<string, unknown> | undefined {
  const m = model.toLowerCase();
  if (/^gemini-3/.test(m)) return { thinkingLevel: 'low' };
  if (/^gemini-2\.5-.*flash/.test(m)) return { thinkingBudget: 0 };
  return undefined;
}

function resolveBaseUrl(config: ProviderConfig): string {
  const def = providerDef(config.provider);
  const raw = (config.baseUrl?.trim() || def.defaultBaseUrl).replace(/\/+$/, '');
  if (!raw) {
    throw new ProviderError(
      'config',
      'Enter a base URL for the custom provider, e.g. https://api.example.com/v1',
    );
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ProviderError('config', `Base URL is not a valid URL: ${raw}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ProviderError('config', 'Base URL must start with http:// or https://');
  }
  return raw;
}

function validateConfig(config: ProviderConfig): { model: string; baseUrl: string } {
  const def = providerDef(config.provider);
  const model = config.model.trim();
  if (!model) throw new ProviderError('config', 'Enter a model name.');
  if (def.needsKey && !config.apiKey?.trim()) {
    throw new ProviderError(
      'config',
      `Enter your ${def.label} API key first. It is stored only for this browser session and sent only to ${def.label}.`,
    );
  }
  return { model, baseUrl: resolveBaseUrl(config) };
}

export interface ProviderRequest {
  url: string;
  init: { method: string; headers: Record<string, string>; body?: string };
}

/** Build the exact HTTP request for a provider (exported for tests). */
export function buildProviderRequest(
  config: ProviderConfig,
  messages: ChatMessage[],
  options: ChatOptions = {},
): ProviderRequest {
  const { model, baseUrl } = validateConfig(config);
  const maxTokens = options.maxTokens ?? 2048;
  const temperature = options.temperature ?? 0.2;
  const key = config.apiKey?.trim() ?? '';
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const rest = messages.filter((m) => m.role !== 'system');

  switch (config.provider) {
    case 'gemini':
      return {
        url: `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
            contents: rest.map((m) => ({
              role: m.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: m.content }],
            })),
            // The agent speaks a plain-text JSON protocol, never native
            // function calling. Without this, Gemini 3.x reads the
            // tool-like system prompt, tries to emit a functionCall for
            // tools that were never declared, and the turn dies with
            // finishReason=MALFORMED_FUNCTION_CALL and no text.
            ...(options.omitGeminiToolConfig
              ? {}
              : { toolConfig: { functionCallingConfig: { mode: 'NONE' } } }),
            generationConfig: {
              temperature,
              ...(options.jsonMode ? { responseMimeType: 'application/json' } : {}),
              // Floor, not a target: thinking tokens count against this cap,
              // and 3072 was small enough to yield empty MAX_TOKENS replies.
              maxOutputTokens: Math.max(maxTokens, 8192),
              ...(geminiThinkingConfig(model)
                ? { thinkingConfig: geminiThinkingConfig(model) }
                : {}),
            },
          }),
        },
      };
    case 'anthropic':
      return {
        url: `${baseUrl}/messages`,
        init: {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
            // Required opt-in for calling the API directly from a browser.
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify({
            model,
            max_tokens: maxTokens,
            temperature,
            ...(system ? { system } : {}),
            messages: rest.map((m) => ({ role: m.role, content: m.content })),
          }),
        },
      };
    case 'ollama':
      return {
        url: `${baseUrl}/api/chat`,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages,
            stream: false,
            options: { temperature, num_predict: maxTokens },
          }),
        },
      };
    default: {
      // OpenAI-compatible: openai, groq, openrouter, custom.
      const url = baseUrl.endsWith('/chat/completions')
        ? baseUrl
        : `${baseUrl}/chat/completions`;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      };
      if (config.provider === 'openrouter') {
        headers['X-Title'] = 'CodeAtlas';
        if (typeof window !== 'undefined' && window.location?.origin) {
          headers['HTTP-Referer'] = window.location.origin;
        }
      }
      return {
        url,
        init: {
          method: 'POST',
          headers,
          body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
        },
      };
    }
  }
}

/** Extract the assistant text from a provider's JSON response. */
export function parseProviderResponse(provider: ProviderId, json: unknown): string {
  const root = (json ?? {}) as Record<string, any>;
  let text = '';
  if (provider === 'gemini') {
    const candidate = root.candidates?.[0];
    const finishReason =
      typeof candidate?.finishReason === 'string' ? candidate.finishReason : undefined;
    const blockReason =
      typeof root.promptFeedback?.blockReason === 'string'
        ? root.promptFeedback.blockReason
        : undefined;
    const parts = candidate?.content?.parts;
    let thoughtOnly = false;
    if (Array.isArray(parts)) {
      // Thought parts are reasoning, never the answer; exclude them.
      text = parts
        .filter((p: any) => p?.thought !== true)
        .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
        .join('');
      thoughtOnly =
        !text.trim() && parts.some((p: any) => p?.thought === true && p?.text);
      // Fallback: if the model still emitted a native functionCall part,
      // translate it into the agent's JSON-action text instead of failing.
      if (!text.trim()) {
        const call = parts.find(
          (p: any) => typeof p?.functionCall?.name === 'string' && p.functionCall.name.trim(),
        )?.functionCall;
        if (call) {
          const args =
            call.args && typeof call.args === 'object' && !Array.isArray(call.args)
              ? call.args
              : {};
          // Some models wrap the whole action inside args.
          text =
            typeof args.action === 'string'
              ? JSON.stringify(args)
              : JSON.stringify({ action: call.name.trim(), args });
          thoughtOnly = false;
        }
      }
    }
    const thoughtTokens = root.usageMetadata?.thoughtsTokenCount;
    const thoughtNote =
      typeof thoughtTokens === 'number' && thoughtTokens > 0
        ? ` (${thoughtTokens} thought tokens used)`
        : '';
    if (blockReason && !text.trim()) {
      throw new ProviderError(
        'parse',
        `Gemini blocked the request (${blockReason}).`,
        undefined,
        blockReason,
      );
    }
    if (finishReason === 'MAX_TOKENS' && !text.trim()) {
      throw new ProviderError(
        'parse',
        `Gemini ran out of output tokens before finishing (MAX_TOKENS)${thoughtNote}. Retrying with a larger budget usually fixes this.`,
        undefined,
        finishReason,
      );
    }
    if (!text.trim()) {
      const reason = finishReason ?? blockReason;
      throw new ProviderError(
        'parse',
        thoughtOnly
          ? `Gemini returned only thought tokens and no answer${thoughtNote}${reason ? ` (finishReason: ${reason})` : ''}.`
          : `Gemini returned an empty response${reason ? ` (finishReason: ${reason})` : ''}${thoughtNote}.`,
        undefined,
        reason,
      );
    }
    return text;
  } else if (provider === 'anthropic') {
    const blocks = root.content;
    if (Array.isArray(blocks)) {
      text = blocks
        .filter((b: any) => b?.type === 'text' && typeof b.text === 'string')
        .map((b: any) => b.text)
        .join('');
    }
  } else if (provider === 'ollama') {
    text = typeof root.message?.content === 'string' ? root.message.content : '';
  } else {
    const content = root.choices?.[0]?.message?.content;
    if (typeof content === 'string') text = content;
    else if (Array.isArray(content)) {
      text = content
        .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
        .join('');
    }
  }
  if (!text.trim()) {
    throw new ProviderError('parse', 'The provider returned an empty response.');
  }
  return text;
}

function extractErrorMessage(json: unknown, fallback: string): string {
  const root = (json ?? {}) as Record<string, any>;
  const candidates = [
    root.error?.message,
    typeof root.error === 'string' ? root.error : undefined,
    root.message,
    root.detail,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c;
  }
  return fallback;
}

function networkHint(config: ProviderConfig): string {
  if (config.provider === 'ollama') {
    return 'Could not reach Ollama. Is it running? Start it with `ollama serve`, pull the model (`ollama pull <model>`), and if the browser blocks the request, allow this origin via OLLAMA_ORIGINS.';
  }
  return `Network request to ${providerDef(config.provider).label} failed. This is usually a CORS block, an offline connection, or a wrong base URL — the provider must allow direct browser calls for BYOK to work.`;
}

/** One chat completion attempt against the chosen provider. */
async function chatCompletionAttempt(
  config: ProviderConfig,
  messages: ChatMessage[],
  options: ChatOptions = {},
): Promise<string> {
  const fetchFn = options.fetchFn ?? fetch;
  const request = buildProviderRequest(config, messages, options);
  let response: Response;
  try {
    response = await fetchFn(request.url, { ...request.init, signal: options.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new ProviderError('network', networkHint(config));
  }
  const raw = await response.text();
  let json: unknown = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    json = null;
  }
  if (!response.ok) {
    const label = providerDef(config.provider).label;
    if (response.status === 503 || response.status === 502 || response.status === 504) {
      // Transient overload (Gemini UNAVAILABLE): friendly copy, never the
      // raw provider JSON body.
      throw new ProviderError(
        'http',
        `${label} is temporarily overloaded (${response.status}). This is a provider-side hiccup, not your key or code — wait a few seconds and press Retry.`,
        response.status,
      );
    }
    if (response.status === 429) {
      throw new ProviderError(
        'http',
        `${label} rate limit hit (429). Wait a minute, then press Retry — free tiers cap requests per minute.`,
        response.status,
      );
    }
    const detail = sanitizeErrorMessage(
      extractErrorMessage(json, response.statusText || 'request failed'),
      config.apiKey,
    );
    // Never surface a raw JSON blob as the message.
    const clean = detail.trim().startsWith('{') || detail.trim().startsWith('[')
      ? 'the provider rejected the request'
      : detail;
    throw new ProviderError('http', `${label} error ${response.status}: ${clean}`, response.status);
  }
  return parseProviderResponse(config.provider, json);
}

/**
 * One chat completion. Gemini parse failures retry once:
 * - MALFORMED_FUNCTION_CALL: stricter plain-text JSON instruction,
 *   temperature 0, JSON mode on (the model tried native function calling
 *   for tools that were never declared).
 * - Empty/MAX_TOKENS: larger output budget.
 * - HTTP rejection naming toolConfig: retry without it (older endpoints).
 */
export async function chatCompletion(
  config: ProviderConfig,
  messages: ChatMessage[],
  options: ChatOptions = {},
): Promise<string> {
  try {
    return await chatCompletionAttempt(config, messages, options);
  } catch (err) {
    // Transient provider overload (503 UNAVAILABLE etc.): retry once with
    // backoff. If a non-default model was chosen, fall back to the
    // provider default model on the retry (overload is often per-model).
    if (
      err instanceof ProviderError &&
      err.kind === 'http' &&
      (err.status === 503 || err.status === 502 || err.status === 504)
    ) {
      const delay = options.retryDelayMs ?? 1500;
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
      const def = providerDef(config.provider);
      const fallbackConfig =
        config.model.trim() && config.model.trim() !== def.defaultModel
          ? { ...config, model: def.defaultModel }
          : config;
      return chatCompletionAttempt(fallbackConfig, messages, options);
    }
    if (config.provider !== 'gemini' || !(err instanceof ProviderError)) throw err;
    if (
      err.kind === 'http' &&
      err.status === 400 &&
      /tool_?config|functionCallingConfig/i.test(err.message) &&
      !options.omitGeminiToolConfig
    ) {
      return chatCompletionAttempt(config, messages, {
        ...options,
        omitGeminiToolConfig: true,
      });
    }
    const retryable =
      err.kind === 'parse' &&
      !/blocked|SAFETY|RECITATION|PROHIBITED/i.test(err.message);
    if (!retryable) throw err;
    if (err.finishReason === 'MALFORMED_FUNCTION_CALL') {
      return chatCompletionAttempt(
        config,
        [
          ...messages,
          {
            role: 'user',
            content:
              'IMPORTANT: You have no function-calling tools in this conversation. Do not emit a function call. Reply with exactly ONE plain-text JSON object and nothing else, e.g. {"action":"search_code","args":{"query":"..."}} or {"action":"final","answer":"..."}.',
          },
        ],
        { ...options, temperature: 0, jsonMode: true },
      );
    }
    return chatCompletionAttempt(config, messages, {
      ...options,
      maxTokens: Math.max(16384, (options.maxTokens ?? 2048) * 4),
    });
  }
}

/**
 * Minimal connectivity check. Hosted providers get a tiny chat ping;
 * Ollama is checked via /api/tags so no model has to load.
 */
export async function testConnection(
  config: ProviderConfig,
  options: ChatOptions = {},
): Promise<{ model: string; detail: string }> {
  const { model, baseUrl } = validateConfig(config);
  const fetchFn = options.fetchFn ?? fetch;
  if (config.provider === 'ollama') {
    let response: Response;
    try {
      response = await fetchFn(`${baseUrl}/api/tags`, { signal: options.signal });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      throw new ProviderError('network', networkHint(config));
    }
    if (!response.ok) {
      throw new ProviderError('http', `Ollama error ${response.status} from ${baseUrl}/api/tags`, response.status);
    }
    const json = (await response.json().catch(() => null)) as any;
    const names: string[] = Array.isArray(json?.models)
      ? json.models.map((m: any) => String(m?.name ?? ''))
      : [];
    const present = names.some((n) => n === model || n.startsWith(`${model}:`));
    if (!present) {
      throw new ProviderError(
        'config',
        `Ollama is running, but model "${model}" is not pulled yet. Run: ollama pull ${model}`,
      );
    }
    return { model, detail: `Ollama reachable, model ${model} is available.` };
  }
  const reply = await chatCompletion(
    config,
    [{ role: 'user', content: 'Reply with the single word: OK' }],
    { ...options, maxTokens: 16, temperature: 0 },
  );
  return { model, detail: `${providerDef(config.provider).label} replied: ${reply.trim().slice(0, 60)}` };
}
