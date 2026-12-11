import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  FileCode2,
  KeyRound,
  Play,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { CodeGraph } from '../../engine/types';
import type { RagIndex } from '../../engine/rag';
import {
  AGENT_MODES,
  PROVIDERS,
  agentMode,
  chatCompletion,
  createAgentTools,
  providerDef,
  runAgent,
  testConnection,
  type AgentModeId,
  type AgentRunResult,
  type AgentStep,
  type ProviderConfig,
  type ProviderId,
} from '../../engine/agent';

interface ByokAgentPanelProps {
  graph: CodeGraph;
  ragIndex: RagIndex;
  onJumpToSource: (file: string, line?: number) => void;
}

const inputClass =
  'w-full rounded-lg border border-[rgba(230,195,165,0.22)] bg-[#120f0c] px-3 py-2 text-xs text-[#faf3e9] placeholder:text-slate-500 focus:border-[#d99a5b] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d99a5b]/60';
const labelClass = 'block text-[10px] font-semibold uppercase tracking-wider text-[#d8c6ab] mb-1';

function sessionGet(key: string): string {
  try {
    return window.sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}
function sessionSet(key: string, value: string) {
  try {
    if (value) window.sessionStorage.setItem(key, value);
    else window.sessionStorage.removeItem(key);
  } catch {
    // sessionStorage unavailable (private mode) — key stays in memory only.
  }
}

/**
 * BYOK agent panel. The API key is kept in sessionStorage only (cleared
 * when the tab closes) and sent only to the provider the user picks.
 * Only retrieved code chunks leave the browser, never the whole repo.
 */
export function ByokAgentPanel({ graph, ragIndex, onJumpToSource }: ByokAgentPanelProps) {
  const [open, setOpen] = useState(true);
  const [provider, setProvider] = useState<ProviderId>(
    () => (sessionGet('codeatlas-byok-provider') as ProviderId) || 'gemini',
  );
  const [model, setModel] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [mode, setMode] = useState<AgentModeId>('find-bugs');
  const [question, setQuestion] = useState(agentMode('find-bugs').starter);
  const [testState, setTestState] = useState<
    { kind: 'idle' } | { kind: 'busy' } | { kind: 'ok' | 'error'; message: string }
  >({ kind: 'idle' });
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [result, setResult] = useState<AgentRunResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const def = providerDef(provider);

  // Load per-provider settings from session storage when provider changes.
  useEffect(() => {
    const d = providerDef(provider);
    const savedModel = sessionGet(`codeatlas-byok-model:${provider}`);
    // Migrate retired/invalid Gemini defaults; respect any other saved model.
    const migrated =
      provider === 'gemini' &&
      ['gemini-2.5-flash', 'gemini-hydrogen'].includes(savedModel)
        ? d.defaultModel
        : savedModel;
    setModel(migrated || d.defaultModel);
    setShowAdvanced(Boolean(migrated && migrated !== d.defaultModel));
    setBaseUrl(sessionGet(`codeatlas-byok-baseurl:${provider}`) || d.defaultBaseUrl);
    setApiKey(sessionGet(`codeatlas-byok-key:${provider}`));
    setTestState({ kind: 'idle' });
    sessionSet('codeatlas-byok-provider', provider);
  }, [provider]);

  // A new project invalidates the previous run's evidence.
  useEffect(() => {
    setResult(null);
    setSteps([]);
    setError(null);
  }, [graph]);

  const config = (): ProviderConfig => ({
    provider,
    model,
    apiKey: apiKey.trim() || undefined,
    baseUrl: def.baseUrlEditable ? baseUrl.trim() || undefined : undefined,
  });

  const onKeyChange = (value: string) => {
    setApiKey(value);
    sessionSet(`codeatlas-byok-key:${provider}`, value);
  };
  const clearKey = () => {
    setApiKey('');
    sessionSet(`codeatlas-byok-key:${provider}`, '');
    setTestState({ kind: 'idle' });
  };

  const runTest = async () => {
    setTestState({ kind: 'busy' });
    try {
      const res = await testConnection(config());
      setTestState({ kind: 'ok', message: res.detail });
    } catch (err) {
      setTestState({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    }
  };

  const run = async () => {
    const q = question.trim();
    if (!q || running) return;
    if (def.needsKey && !apiKey.trim()) {
      setError(
        `Enter your ${def.label} API key first (${def.keyHint}). It stays in this browser session and is sent only to ${def.label}.`,
      );
      return;
    }
    setError(null);
    setResult(null);
    setSteps([]);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const cfg = config();
    try {
      const tools = createAgentTools(graph, ragIndex);
      const res = await runAgent({
        chat: (messages) =>
          chatCompletion(cfg, messages, {
            signal: controller.signal,
            maxTokens: 8192,
            jsonMode: true,
          }),
        tools,
        mode,
        question: q,
        projectName: graph.projectName,
        maxSteps: 8,
        signal: controller.signal,
        onStep: (step) => setSteps((prev) => [...prev, step]),
      });
      setResult(res);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setError('Run stopped.');
      } else {
        setError(err instanceof Error ? err.message : 'Agent run failed.');
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="border-b border-[rgba(230,195,165,0.16)] bg-[#14110e] px-5 py-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex items-center gap-2 text-xs font-bold text-white rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d99a5b]/70 cursor-pointer"
        >
          <Bot className="h-4 w-4 text-[#d99a5b]" />
          BYOK AI Agent
          <span className="font-normal text-slate-400">
            — bring your own key; it searches the code, traces dependencies, hunts bugs
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-400 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
          />
        </button>
        <span className="shrink-0 rounded-full border border-[#d99a5b]/40 bg-[#d99a5b]/10 px-2.5 py-1 text-[11px] font-medium text-[#7c5837]">
          Read-only · max 8 tool steps
        </span>
      </div>

      {open && (
        <>
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-400">
            <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d99a5b]" />
            <span>
              Your key is stored in <strong className="text-slate-200">sessionStorage only</strong>{' '}
              (cleared when this tab closes), never sent anywhere except the provider you pick,
              and never saved to files or Git. The agent sends only the code chunks it retrieves —
              not the whole repo — with secrets redacted and credential files excluded.
            </span>
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label htmlFor="byok-provider" className={labelClass}>Provider</label>
              <select
                id="byok-provider"
                value={provider}
                onChange={(e) => setProvider(e.target.value as ProviderId)}
                className={inputClass}
              >
                {PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end pb-0.5">
              <button
                type="button"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-[#7c5837] hover:bg-[#d99a5b]/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d99a5b]/70 cursor-pointer"
              >
                Advanced
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${showAdvanced ? 'rotate-180' : ''}`}
                />
              </button>
              {!showAdvanced && (
                <span className="ml-1 truncate text-[11px] text-slate-400" title={model}>
                  Model: {model || def.defaultModel} (auto)
                </span>
              )}
            </div>
            {showAdvanced && (
              <div className="sm:col-span-2">
                <label htmlFor="byok-model" className={labelClass}>Model (advanced)</label>
                <input
                  id="byok-model"
                  type="text"
                  value={model}
                  onChange={(e) => {
                    setModel(e.target.value);
                    sessionSet(`codeatlas-byok-model:${provider}`, e.target.value);
                  }}
                  placeholder={def.defaultModel}
                  className={inputClass}
                  autoComplete="off"
                  spellCheck={false}
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Auto-selected default: {def.defaultModel}. Only change this if you
                  know the exact model id your key can use.
                </p>
              </div>
            )}
            {def.baseUrlEditable && (
              <div className="sm:col-span-2">
                <label htmlFor="byok-baseurl" className={labelClass}>
                  Base URL{provider === 'custom' ? ' (required)' : ''}
                </label>
                <input
                  id="byok-baseurl"
                  type="url"
                  value={baseUrl}
                  onChange={(e) => {
                    setBaseUrl(e.target.value);
                    sessionSet(`codeatlas-byok-baseurl:${provider}`, e.target.value);
                  }}
                  placeholder={
                    provider === 'ollama'
                      ? 'http://localhost:11434'
                      : 'https://api.example.com/v1'
                  }
                  className={inputClass}
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
            )}
            {def.needsKey ? (
              <div className="sm:col-span-2">
                <label htmlFor="byok-key" className={labelClass}>
                  API key — {def.keyHint}
                </label>
                <div className="flex gap-2">
                  <input
                    id="byok-key"
                    type="password"
                    value={apiKey}
                    onChange={(e) => onKeyChange(e.target.value)}
                    placeholder="Paste your key (session only)"
                    className={inputClass}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    onClick={clearKey}
                    disabled={!apiKey}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[rgba(230,195,165,0.25)] px-3 py-2 text-xs font-medium text-[#7c5837] hover:bg-[#d99a5b]/10 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d99a5b]/70 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear key
                  </button>
                </div>
              </div>
            ) : (
              <p className="sm:col-span-2 text-[11px] text-slate-400">
                No key needed. Ollama must be running locally (<code className="font-mono">ollama serve</code>,
                model pulled). If the browser blocks the call, allow this origin via{' '}
                <code className="font-mono">OLLAMA_ORIGINS</code>.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void runTest()}
              disabled={testState.kind === 'busy' || running}
              className="rounded-lg border border-[rgba(230,195,165,0.3)] px-3 py-1.5 text-xs font-semibold text-[#7c5837] hover:bg-[#d99a5b]/10 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d99a5b]/70 cursor-pointer"
            >
              {testState.kind === 'busy' ? 'Testing…' : 'Test connection'}
            </button>
            {testState.kind === 'ok' && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#63e6be]">
                <CheckCircle2 className="h-3.5 w-3.5" /> {testState.message}
              </span>
            )}
            {testState.kind === 'error' && (
              <span className="inline-flex items-start gap-1 text-[11px] text-[#e0927b]">
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {testState.message}
              </span>
            )}
          </div>

          <div>
            <span className={labelClass}>Mode</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Agent mode">
              {AGENT_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={mode === m.id}
                  title={m.description}
                  onClick={() => {
                    setMode(m.id);
                    setQuestion(m.starter);
                  }}
                  className={`rounded-full border px-3 py-1 text-[11px] font-medium transition motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d99a5b]/70 cursor-pointer ${
                    mode === m.id
                      ? 'border-[#d99a5b] bg-[#d99a5b]/20 text-white'
                      : 'border-[rgba(230,195,165,0.25)] bg-[#1c1712] text-[#d8c6ab] hover:border-[#d99a5b]/60 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="byok-question" className={labelClass}>
              {agentMode(mode).label} — {agentMode(mode).description}
            </label>
            <textarea
              id="byok-question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              rows={2}
              className={`${inputClass} resize-y`}
              placeholder="Ask the agent to investigate…"
            />
          </div>

          <div className="flex items-center gap-2">
            {running ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#da7e62] hover:bg-[#e0927b] px-4 py-2 text-xs font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#da7e62]/70 cursor-pointer"
              >
                <Square className="h-3.5 w-3.5" /> Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void run()}
                disabled={!question.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#a67c52] hover:bg-[#d99a5b] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d99a5b]/70 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" /> Run agent
              </button>
            )}
            {running && (
              <span className="text-[11px] text-slate-400 motion-safe:animate-pulse">
                Agent is exploring the codebase…
              </span>
            )}
            {def.needsKey && !apiKey.trim() && !running && (
              <span className="text-[11px] text-slate-400">
                Add a key above to run — or pick Ollama for a free local model.
              </span>
            )}
          </div>

          {steps.length > 0 && (
            <ol className="space-y-1" aria-label="Agent steps">
              {steps.map((s) => (
                <li
                  key={s.step}
                  className="flex items-center gap-2 rounded-lg border border-[rgba(230,195,165,0.12)] bg-[#12100e]/80 px-2.5 py-1.5 font-mono text-[11px] text-slate-300"
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#d99a5b]/25 text-[9px] font-bold text-[#7c5837]">
                    {s.step}
                  </span>
                  {s.summary}
                </li>
              ))}
            </ol>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#da7e62]/35 bg-[#da7e62]/10 p-3 text-xs leading-relaxed text-[#e0927b]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1">{error}</span>
              {!running && error !== 'Run stopped.' && (
                <button
                  type="button"
                  onClick={() => void run()}
                  className="shrink-0 rounded-lg border border-[#da7e62]/50 px-3 py-1.5 text-[11px] font-semibold text-[#a83e24] transition hover:bg-[#da7e62]/15 active:scale-[0.97] cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {result && (
            <div className="rounded-xl border border-[#d99a5b]/25 bg-[#12100e]/80 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#7c5837]">
                  {agentMode(mode).label} result · {def.label} · {model}
                </span>
                <span className="text-[10px] text-slate-400">
                  {result.citations.filter((c) => c.verified).length}/{result.citations.length}{' '}
                  citations verified
                </span>
              </div>
              <div className="text-xs leading-relaxed text-slate-200 space-y-2">
                {renderMarkdown(result.answer, result, onJumpToSource)}
              </div>
              {result.unverifiedCitations.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-[#da7e62]/35 bg-[#da7e62]/10 p-2.5 text-[11px] text-[#e0927b]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Unverified citations (not returned by any tool — treat as unproven):{' '}
                    {result.unverifiedCitations.map((c) => c.raw).join(', ')}
                  </span>
                </div>
              )}
              {result.citations.some((c) => c.verified) && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {result.citations
                    .filter((c) => c.verified)
                    .map((c) => (
                      <button
                        key={c.raw}
                        type="button"
                        onClick={() => onJumpToSource(c.file, c.line)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#63e6be]/30 bg-[#63e6be]/10 px-2 py-1 font-mono text-[10px] text-[#63e6be] hover:bg-[#63e6be]/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#63e6be]/60 cursor-pointer"
                      >
                        <FileCode2 className="h-3 w-3" /> {c.raw}
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------- safe markdown
// Small renderer: headings, bullets, numbered lists, code fences, inline
// code/bold, and clickable [path:line] citations. No HTML injection.

function renderMarkdown(
  text: string,
  result: AgentRunResult,
  onJumpToSource: (file: string, line?: number) => void,
): ReactNode[] {
  const blocks: ReactNode[] = [];
  const lines = text.split('\n');
  let i = 0;
  let key = 0;
  const inline = (s: string) => renderInline(s, result, onJumpToSource);

  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++; // closing fence
      blocks.push(
        <pre
          key={key++}
          className="overflow-x-auto rounded-lg border border-[rgba(230,195,165,0.15)] bg-[#0c0b0a] p-2.5 font-mono text-[11px] leading-relaxed text-slate-200"
        >
          {buf.join('\n')}
        </pre>,
      );
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      blocks.push(
        <h4 key={key++} className="pt-1 text-xs font-bold text-white">
          {inline(heading[2])}
        </h4>,
      );
      i++;
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={key++} className="list-disc space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx}>{inline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={key++} className="list-decimal space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx}>{inline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const buf: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(```|#{1,4}\s|[-*]\s|\d+[.)]\s)/.test(lines[i])
    ) {
      buf.push(lines[i++]);
    }
    blocks.push(<p key={key++}>{inline(buf.join(' '))}</p>);
  }
  return blocks;
}

const INLINE_RE =
  /(\[[^\]\s:]+\.[A-Za-z0-9]+:\d+(?:-\d+)?\])|(\*\*[^*]+\*\*)|(`[^`]+`)/g;

function renderInline(
  text: string,
  result: AgentRunResult,
  onJumpToSource: (file: string, line?: number) => void,
): ReactNode[] {
  const parts: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(INLINE_RE)) {
    const idx = match.index ?? 0;
    if (idx > last) parts.push(text.slice(last, idx));
    const token = match[0];
    if (match[1]) {
      const citation = result.citations.find((c) => c.raw === token);
      if (citation?.verified) {
        parts.push(
          <button
            key={key++}
            type="button"
            onClick={() => onJumpToSource(citation.file, citation.line)}
            title="Jump to source"
            className="mx-0.5 inline-flex items-center gap-0.5 rounded border border-[#63e6be]/30 bg-[#63e6be]/10 px-1 py-px align-baseline font-mono text-[10px] text-[#63e6be] hover:bg-[#63e6be]/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#63e6be]/60 cursor-pointer"
          >
            {token}
          </button>,
        );
      } else {
        parts.push(
          <span
            key={key++}
            title="Unverified citation — not returned by any tool"
            className="mx-0.5 rounded border border-[#da7e62]/40 bg-[#da7e62]/10 px-1 py-px font-mono text-[10px] text-[#e0927b]"
          >
            {token}?
          </span>,
        );
      }
    } else if (match[2]) {
      parts.push(
        <strong key={key++} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>,
      );
    } else {
      parts.push(
        <code
          key={key++}
          className="rounded bg-[#1c1712] px-1 py-px font-mono text-[11px] text-[#7c5837]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    last = idx + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
