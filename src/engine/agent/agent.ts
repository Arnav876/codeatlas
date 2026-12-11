import type { ChatMessage } from './providers';
import { TOOL_DESCRIPTIONS, type AgentTools, type CitationRef } from './tools';

/**
 * Provider-agnostic agent loop.
 *
 * Native tool-calling differs per provider, so the model is instructed to
 * reply with ONE strict JSON action per step. That keeps Gemini, Claude,
 * OpenAI-compatible endpoints and local Ollama models on the same loop.
 * The agent is read-only: it can search and read, never modify code.
 */

export type AgentModeId = 'ask' | 'find-bugs' | 'security' | 'explain-flow' | 'impact';

export interface AgentMode {
  id: AgentModeId;
  label: string;
  description: string;
  starter: string;
  framing: string;
}

export const AGENT_MODES: AgentMode[] = [
  {
    id: 'ask',
    label: 'Ask',
    description: 'General questions about the loaded codebase.',
    starter: 'How does the main workflow work, end to end?',
    framing:
      'Answer the question about this codebase. Search before answering; explain in plain English first, then the technical detail.',
  },
  {
    id: 'find-bugs',
    label: 'Find Bugs',
    description: 'Hunt for real defects with evidence and suggested fixes.',
    starter: 'Find bugs in the checkout / main transaction flow.',
    framing:
      'Hunt for real bugs: wrong conditions, missing error handling, null/empty cases, race or ordering issues, resource leaks, incorrect state updates. For each finding give: severity (critical/high/medium/low), the exact [file:line], evidence quoted from tool results, why it is wrong, a suggested fix as a diff in a code block, and your confidence. Do not invent bugs to fill a list — if a path looks correct, say so. Suggested fixes are proposals only; you cannot apply them.',
  },
  {
    id: 'security',
    label: 'Security Audit',
    description: 'Injection, auth, secrets, unsafe input handling.',
    starter: 'Audit this codebase for security issues.',
    framing:
      'Audit for security issues: injection (SQL/command/path), missing authentication or authorisation checks, secrets in code, unsafe deserialisation, unvalidated input reaching data stores or external calls, sensitive data in logs. For each finding give severity, exact [file:line], evidence, impact, and a suggested fix. Distinguish confirmed issues from things that merely look risky.',
  },
  {
    id: 'explain-flow',
    label: 'Explain Flow',
    description: 'Trace a workflow step by step across layers.',
    starter: 'Explain the customer-transaction workflow step by step.',
    framing:
      'Trace the requested flow step by step in execution order: entry point, each function called, data read/written, external calls, and where it can fail. Number the steps and cite [file:line] for each one. Use get_dependencies to follow the chain rather than guessing.',
  },
  {
    id: 'impact',
    label: 'Impact Analysis',
    description: 'What breaks if a function or module changes.',
    starter: 'What breaks if I change the payment function?',
    framing:
      'Analyse change impact. Identify the target symbol, use get_dependencies to find direct and transitive dependents, and report: what depends on it, which flows would break, risk level, and what to test after changing it. Cite [file:line] for each dependent you name.',
  },
];

export function agentMode(id: AgentModeId): AgentMode {
  return AGENT_MODES.find((m) => m.id === id) ?? AGENT_MODES[0];
}

export interface AgentAction {
  action: string;
  args?: Record<string, unknown>;
  answer?: string;
}

/**
 * Extract one JSON action from a model reply, tolerating code fences and
 * surrounding prose. Returns null when nothing parseable is present.
 */
export function parseAgentAction(text: string): AgentAction | null {
  if (!text?.trim()) return null;
  const candidates: string[] = [];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1]);
  candidates.push(text);

  for (const candidate of candidates) {
    for (const jsonText of extractJsonObjects(candidate)) {
      try {
        const parsed = JSON.parse(jsonText) as Record<string, unknown>;
        if (typeof parsed.action !== 'string' || !parsed.action.trim()) continue;
        const action: AgentAction = { action: parsed.action.trim() };
        if (parsed.args && typeof parsed.args === 'object' && !Array.isArray(parsed.args)) {
          action.args = parsed.args as Record<string, unknown>;
        }
        if (typeof parsed.answer === 'string') action.answer = parsed.answer;
        // Tolerate models that inline args at the top level.
        if (!action.args && action.action !== 'final') {
          const { action: _a, answer: _ans, ...rest } = parsed;
          if (Object.keys(rest).length) action.args = rest;
        }
        return action;
      } catch {
        // keep scanning for the next balanced object
      }
    }
  }
  return null;
}

/** Yield balanced {...} substrings, respecting JSON strings and escapes. */
function* extractJsonObjects(text: string): Generator<string> {
  for (let start = 0; start < text.length; start++) {
    if (text[start] !== '{') continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          yield text.slice(start, i + 1);
          break;
        }
      }
    }
  }
}

export interface VerifiedCitation {
  raw: string;
  file: string;
  line: number;
  endLine?: number;
  verified: boolean;
}

const CITATION_RE = /\[([^\]\s:]+\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?\]/g;

/**
 * Check every [path:line] citation in the final answer against refs the
 * tools actually returned. Unverified citations are flagged, not hidden.
 */
export function verifyCitations(answer: string, refs: CitationRef[]): VerifiedCitation[] {
  const seen = new Set<string>();
  const out: VerifiedCitation[] = [];
  for (const match of answer.matchAll(CITATION_RE)) {
    const [raw, file, lineStr, endStr] = match;
    if (seen.has(raw)) continue;
    seen.add(raw);
    const line = Number(lineStr);
    const endLine = endStr ? Number(endStr) : undefined;
    const verified = refs.some((ref) => {
      const sameFile =
        ref.file === file || ref.file.endsWith(`/${file}`) || file.endsWith(`/${ref.file}`);
      if (!sameFile) return false;
      const refEnd = ref.endLine ?? ref.line;
      return line >= ref.line && line <= refEnd;
    });
    out.push({ raw, file, line, endLine, verified });
  }
  return out;
}

export interface AgentStep {
  step: number;
  tool: string;
  summary: string;
  resultCount: number;
}

export interface AgentRunResult {
  answer: string;
  steps: AgentStep[];
  citations: VerifiedCitation[];
  unverifiedCitations: VerifiedCitation[];
  refs: CitationRef[];
}

export interface RunAgentOptions {
  /** Sends messages to the model, returns its raw reply text. */
  chat: (messages: ChatMessage[]) => Promise<string>;
  tools: AgentTools;
  mode: AgentModeId;
  question: string;
  projectName?: string;
  maxSteps?: number;
  signal?: AbortSignal;
  onStep?: (step: AgentStep) => void;
}

export class AgentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentError';
  }
}

const MAX_CONTEXT_CHARS = 60_000;

function systemPrompt(mode: AgentMode, projectName?: string): string {
  return [
    `You are the CodeAtlas agent${projectName ? ` analysing the loaded project "${projectName}"` : ''}. You explore code with tools and answer with evidence. You are read-only: you never modify code, and any fix you propose is a suggestion for the user to apply.`,
    '',
    `Mode: ${mode.label}. ${mode.framing}`,
    '',
    'Tools you can call:',
    TOOL_DESCRIPTIONS,
    '',
    'Protocol — reply with exactly ONE plain-text JSON object per message, nothing else:',
    '- To use a tool: {"action":"search_code","args":{"query":"..."}}',
    '- To finish: {"action":"final","answer":"your markdown answer"}',
    'You have NO native function-calling tools in this conversation: never emit a function call, functionCall part, or tool-use block. The JSON object above, as plain text, is the only way to use a tool.',
    'No prose outside the JSON. No code fences around the JSON.',
    '',
    'Rules:',
    '- Search/read with tools before making claims. Prefer search_code first, then get_dependencies/get_code to confirm.',
    '- Cite every code claim as [path:line] using only refs returned by tools. Never invent files, lines, or behaviour.',
    '- If the tools show nothing relevant, say that honestly in the final answer instead of guessing.',
    '- Label inferred/unresolved edges as uncertain, never as confirmed fact.',
    '- Keep the final answer structured markdown: headings, bullets, and code blocks where useful.',
    '- You have a limited number of tool steps; spend them on the most informative searches.',
  ].join('\n');
}

/** Run the agent loop until the model returns a final answer. */
export async function runAgent(options: RunAgentOptions): Promise<AgentRunResult> {
  const mode = agentMode(options.mode);
  const maxSteps = Math.max(1, Math.min(12, options.maxSteps ?? 8));
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt(mode, options.projectName) },
    { role: 'user', content: options.question },
  ];
  const steps: AgentStep[] = [];
  const refs: CitationRef[] = [];
  let repairUsed = false;
  let budgetNoticeSent = false;

  const finish = (answer: string): AgentRunResult => {
    const citations = verifyCitations(answer, refs);
    return {
      answer,
      steps,
      citations,
      unverifiedCitations: citations.filter((c) => !c.verified),
      refs,
    };
  };

  // Tool steps plus room for one repair and one forced-final reply.
  for (let turn = 0; turn < maxSteps + 3; turn++) {
    if (options.signal?.aborted) {
      throw new DOMException('Agent run stopped.', 'AbortError');
    }
    trimContext(messages);
    const reply = await options.chat(messages);
    const action = parseAgentAction(reply);

    if (!action) {
      if (repairUsed) {
        throw new AgentError(
          'The model did not reply with a valid JSON action, even after a repair prompt. Try a stronger model, or re-run — smaller local models often struggle with this protocol.',
        );
      }
      repairUsed = true;
      messages.push({ role: 'assistant', content: reply.slice(0, 2000) });
      messages.push({
        role: 'user',
        content:
          'Your last reply was not a single JSON action. Reply with exactly one JSON object and nothing else, e.g. {"action":"search_code","args":{"query":"..."}} or {"action":"final","answer":"..."}.',
      });
      continue;
    }

    if (action.action === 'final') {
      const answer = (action.answer ?? '').trim();
      if (!answer) {
        throw new AgentError('The model returned an empty final answer. Try re-running.');
      }
      return finish(answer);
    }

    if (steps.length >= maxSteps) {
      if (budgetNoticeSent) {
        return finish(
          `I reached the ${maxSteps}-step tool budget before the model produced a final answer. Steps taken:\n\n${steps
            .map((s) => `- ${s.summary}`)
            .join('\n')}\n\nRe-run with a narrower question to get a full answer.`,
        );
      }
      budgetNoticeSent = true;
      messages.push({ role: 'assistant', content: reply.slice(0, 2000) });
      messages.push({
        role: 'user',
        content:
          'Tool step budget exhausted. Reply now with {"action":"final","answer":"..."} using only the evidence already gathered, citing [path:line] refs from tool results.',
      });
      continue;
    }

    const result = await options.tools.execute(action.action, action.args ?? {});
    refs.push(...result.refs);
    const step: AgentStep = {
      step: steps.length + 1,
      tool: result.tool,
      summary: result.summary,
      resultCount: result.resultCount,
    };
    steps.push(step);
    options.onStep?.(step);
    messages.push({ role: 'assistant', content: reply.slice(0, 2000) });
    messages.push({
      role: 'user',
      content: `TOOL_RESULT ${result.tool}:\n${result.text}\n\nContinue with one JSON action, or finish with {"action":"final","answer":"..."}.`,
    });
  }

  throw new AgentError('The agent loop ended without a final answer. Try re-running.');
}

/** Keep the transcript bounded by shrinking the oldest tool results. */
function trimContext(messages: ChatMessage[]): void {
  let total = messages.reduce((sum, m) => sum + m.content.length, 0);
  for (let i = 2; i < messages.length && total > MAX_CONTEXT_CHARS; i++) {
    const m = messages[i];
    if (m.role === 'user' && m.content.startsWith('TOOL_RESULT') && m.content.length > 800) {
      const shrunk = `${m.content.slice(0, 800)}\n…[older tool result trimmed for context]`;
      total -= m.content.length - shrunk.length;
      messages[i] = { ...m, content: shrunk };
    }
  }
}
