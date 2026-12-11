import { describe, expect, it, vi } from 'vitest';
import { analyzeCodebase } from '../src/engine/analyzer';
import { indexCodebaseLocal } from '../src/engine/rag';
import {
  buildProviderRequest,
  chatCompletion,
  createAgentTools,
  isSensitivePath,
  parseAgentAction,
  parseProviderResponse,
  redactSecrets,
  runAgent,
  testConnection,
  verifyCitations,
} from '../src/engine/agent';

const FAKE_KEY = 'sk-test-FAKEKEY1234567890';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sampleGraph() {
  return analyzeCodebase({
    projectId: 'agent-test',
    projectName: 'AgentShop',
    description: 'agent fixture',
    sourceOrigin: 'local',
    files: [
      {
        path: 'orders.py',
        content: [
          'from payments import charge_card',
          '',
          'def place_order(cart):',
          '    total = sum(item.price for item in cart)',
          '    return charge_card(total)',
        ].join('\n'),
      },
      {
        path: 'payments.py',
        content: [
          'def charge_card(amount):',
          '    # Authorise the card payment with the bank',
          '    if amount <= 0:',
          '        raise ValueError("invalid amount")',
          '    return {"ok": True, "amount": amount}',
        ].join('\n'),
      },
    ],
  });
}

describe('provider adapters', () => {
  it('builds an OpenAI-compatible request and parses the reply', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ choices: [{ message: { content: '{"action":"final","answer":"hi"}' } }] }),
    );
    const text = await chatCompletion(
      { provider: 'openai', model: 'gpt-4o-mini', apiKey: FAKE_KEY },
      [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hello' },
      ],
      { fetchFn: fetchFn as unknown as typeof fetch },
    );
    expect(text).toContain('"final"');
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${FAKE_KEY}`);
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('gpt-4o-mini');
    expect(body.messages).toHaveLength(2);
  });

  it('builds a Gemini request with key header and system instruction', () => {
    const req = buildProviderRequest(
      { provider: 'gemini', model: 'gemini-3.5-flash-lite', apiKey: FAKE_KEY },
      [
        { role: 'system', content: 'be terse' },
        { role: 'user', content: 'q' },
        { role: 'assistant', content: 'a' },
      ],
    );
    expect(req.url).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect(req.init.headers['x-goog-api-key']).toBe(FAKE_KEY);
    const body = JSON.parse(req.init.body ?? '{}');
    expect(body.systemInstruction.parts[0].text).toBe('be terse');
    expect(body.contents[1].role).toBe('model');
    // Thinking tokens count against the cap: floor + minimal thinking.
    expect(body.generationConfig.maxOutputTokens).toBeGreaterThanOrEqual(8192);
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
    // Native function calling disabled: agent protocol is plain-text JSON.
    expect(body.toolConfig).toEqual({ functionCallingConfig: { mode: 'NONE' } });
    expect(body.generationConfig.responseMimeType).toBeUndefined();
    const jsonReq = buildProviderRequest(
      { provider: 'gemini', model: 'gemini-3.5-flash-lite', apiKey: FAKE_KEY },
      [{ role: 'user', content: 'q' }],
      { jsonMode: true },
    );
    const jsonBody = JSON.parse(jsonReq.init.body ?? '{}');
    expect(jsonBody.generationConfig.responseMimeType).toBe('application/json');
    expect(jsonBody.toolConfig).toEqual({ functionCallingConfig: { mode: 'NONE' } });
    expect(
      parseProviderResponse('gemini', {
        candidates: [{ content: { parts: [{ text: 'one ' }, { text: 'two' }] } }],
      }),
    ).toBe('one two');
  });


  it('surfaces Gemini finish/block reasons instead of a generic empty error', () => {
    expect(() =>
      parseProviderResponse('gemini', {
        candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [] } }],
        usageMetadata: { thoughtsTokenCount: 3072 },
      }),
    ).toThrow(/MAX_TOKENS.*3072 thought tokens/);
    expect(() =>
      parseProviderResponse('gemini', {
        candidates: [
          {
            finishReason: 'STOP',
            content: { parts: [{ text: 'reasoning', thought: true }] },
          },
        ],
      }),
    ).toThrow(/only thought tokens/);
    expect(() =>
      parseProviderResponse('gemini', { promptFeedback: { blockReason: 'SAFETY' } }),
    ).toThrow(/blocked the request \(SAFETY\)/);
    expect(() =>
      parseProviderResponse('gemini', {
        candidates: [{ finishReason: 'STOP', content: { parts: [] } }],
      }),
    ).toThrow(/empty response \(finishReason: STOP\)/);
    // Thought parts never leak into the answer text.
    expect(
      parseProviderResponse('gemini', {
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [{ text: 'secret reasoning', thought: true }, { text: 'answer' }],
            },
          },
        ],
      }),
    ).toBe('answer');
  });

  it('retries a Gemini MAX_TOKENS empty reply once with a larger budget', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [] } }],
          usageMetadata: { thoughtsTokenCount: 8192 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          candidates: [
            { finishReason: 'STOP', content: { parts: [{ text: '{"action":"final"}' }] } },
          ],
        }),
      );
    const text = await chatCompletion(
      { provider: 'gemini', model: 'gemini-3.5-flash-lite', apiKey: FAKE_KEY },
      [{ role: 'user', content: 'How does the main workflow work, end to end?' }],
      { fetchFn: fetchFn as unknown as typeof fetch, maxTokens: 3072 },
    );
    expect(text).toContain('"final"');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const retryBody = JSON.parse(String(fetchFn.mock.calls[1][1].body));
    expect(retryBody.generationConfig.maxOutputTokens).toBeGreaterThanOrEqual(16384);
  });

  it('retries Gemini MALFORMED_FUNCTION_CALL with strict plain-text JSON instruction', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          candidates: [{ finishReason: 'MALFORMED_FUNCTION_CALL', content: { parts: [] } }],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          candidates: [
            {
              finishReason: 'STOP',
              content: { parts: [{ text: '{"action":"final","answer":"ok"}' }] },
            },
          ],
        }),
      );
    const text = await chatCompletion(
      { provider: 'gemini', model: 'gemini-3.5-flash-lite', apiKey: FAKE_KEY },
      [
        { role: 'system', content: 'Tools you can call: search_code' },
        { role: 'user', content: 'Find bugs in the checkout flow.' },
      ],
      { fetchFn: fetchFn as unknown as typeof fetch, maxTokens: 8192, jsonMode: true },
    );
    expect(text).toContain('"final"');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const retryBody = JSON.parse(String(fetchFn.mock.calls[1][1].body));
    expect(retryBody.toolConfig).toEqual({ functionCallingConfig: { mode: 'NONE' } });
    expect(retryBody.generationConfig.responseMimeType).toBe('application/json');
    expect(retryBody.generationConfig.temperature).toBe(0);
    const lastContent = retryBody.contents[retryBody.contents.length - 1];
    expect(lastContent.parts[0].text).toContain('no function-calling tools');
    expect(lastContent.parts[0].text).toContain('ONE plain-text JSON object');
  });

  it('translates a Gemini functionCall part into a JSON action', () => {
    const text = parseProviderResponse('gemini', {
      candidates: [
        {
          finishReason: 'MALFORMED_FUNCTION_CALL',
          content: {
            parts: [
              { functionCall: { name: 'search_code', args: { query: 'balance' } } },
            ],
          },
        },
      ],
    });
    expect(parseAgentAction(text)).toEqual({
      action: 'search_code',
      args: { query: 'balance' },
    });
    // Wrapped action inside args is unwrapped.
    const wrapped = parseProviderResponse('gemini', {
      candidates: [
        {
          content: {
            parts: [
              {
                functionCall: {
                  name: 'final',
                  args: { action: 'final', answer: 'done' },
                },
              },
            ],
          },
        },
      ],
    });
    expect(parseAgentAction(wrapped)).toEqual({ action: 'final', answer: 'done' });
  });

  it('builds an Anthropic request with browser-access headers', () => {
    const req = buildProviderRequest(
      { provider: 'anthropic', model: 'claude-sonnet-4-5', apiKey: FAKE_KEY },
      [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'q' },
      ],
    );
    expect(req.url).toBe('https://api.anthropic.com/v1/messages');
    expect(req.init.headers['x-api-key']).toBe(FAKE_KEY);
    expect(req.init.headers['anthropic-version']).toBe('2023-06-01');
    expect(req.init.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    const body = JSON.parse(req.init.body ?? '{}');
    expect(body.system).toBe('sys');
    expect(body.messages).toEqual([{ role: 'user', content: 'q' }]);
    expect(
      parseProviderResponse('anthropic', {
        content: [
          { type: 'text', text: 'hello ' },
          { type: 'tool_use', name: 'x' },
          { type: 'text', text: 'world' },
        ],
      }),
    ).toBe('hello world');
  });

  it('talks to Ollama without a key and checks the model via /api/tags', async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (String(url).endsWith('/api/tags')) {
        return jsonResponse({ models: [{ name: 'llama3.1:latest' }] });
      }
      return jsonResponse({ message: { content: 'local reply' } });
    });
    const cfg = { provider: 'ollama' as const, model: 'llama3.1' };
    const tested = await testConnection(cfg, {
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(tested.detail).toContain('available');
    const text = await chatCompletion(cfg, [{ role: 'user', content: 'q' }], {
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(text).toBe('local reply');
    const [, init] = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('reports a missing Ollama model with a pull hint', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ models: [] }));
    await expect(
      testConnection(
        { provider: 'ollama', model: 'qwen2.5-coder' },
        { fetchFn: fetchFn as unknown as typeof fetch },
      ),
    ).rejects.toThrow(/ollama pull qwen2.5-coder/);
  });

  it('never echoes the API key in provider errors', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ error: { message: `invalid key ${FAKE_KEY} provided` } }, 401),
    );
    await expect(
      chatCompletion(
        { provider: 'groq', model: 'llama-3.3-70b-versatile', apiKey: FAKE_KEY },
        [{ role: 'user', content: 'q' }],
        { fetchFn: fetchFn as unknown as typeof fetch },
      ),
    ).rejects.toThrow(/error 401/);
    try {
      await chatCompletion(
        { provider: 'groq', model: 'llama-3.3-70b-versatile', apiKey: FAKE_KEY },
        [{ role: 'user', content: 'q' }],
        { fetchFn: fetchFn as unknown as typeof fetch },
      );
    } catch (err) {
      expect((err as Error).message).not.toContain(FAKE_KEY);
      expect((err as Error).message).toContain('[REDACTED]');
    }
  });

  it('requires a key for hosted providers before any fetch', async () => {
    const fetchFn = vi.fn();
    await expect(
      chatCompletion({ provider: 'openai', model: 'gpt-4o-mini' }, [{ role: 'user', content: 'q' }], {
        fetchFn: fetchFn as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/API key/);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('secret redaction', () => {
  it('redacts keys, passwords, env values, bearer tokens and private keys', () => {
    const dirty = [
      `api_key = "${FAKE_KEY}"`,
      'password: hunter2secret',
      'DATABASE_PASSWORD=supersecretvalue',
      'Authorization: Bearer abcdef1234567890token',
      'const k = "AIzaSyA1234567890abcdefghijklmnopqrstuv";',
      'url = "postgres://user:p4ssw0rd@db.example.com/app"',
      '-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----',
    ].join('\n');
    const clean = redactSecrets(dirty);
    expect(clean).not.toContain(FAKE_KEY);
    expect(clean).not.toContain('hunter2secret');
    expect(clean).not.toContain('supersecretvalue');
    expect(clean).not.toContain('abcdef1234567890token');
    expect(clean).not.toContain('AIzaSyA');
    expect(clean).not.toContain('p4ssw0rd');
    expect(clean).not.toContain('MIIabc');
    expect(clean).toContain('[REDACTED]');
  });

  it('flags credential files but allows env examples', () => {
    expect(isSensitivePath('.env')).toBe(true);
    expect(isSensitivePath('config/.env.production')).toBe(true);
    expect(isSensitivePath('certs/server.pem')).toBe(true);
    expect(isSensitivePath('src/credentials.json')).toBe(true);
    expect(isSensitivePath('.env.example')).toBe(false);
    expect(isSensitivePath('src/payments.py')).toBe(false);
  });
});

describe('JSON action parser', () => {
  it('parses plain, fenced and prose-wrapped actions', () => {
    expect(parseAgentAction('{"action":"search_code","args":{"query":"x"}}')?.action).toBe(
      'search_code',
    );
    expect(
      parseAgentAction('```json\n{"action":"final","answer":"done"}\n```')?.answer,
    ).toBe('done');
    const prose = parseAgentAction(
      'Sure, let me look. {"action":"find_symbol","args":{"name":"charge_card"}} hope that helps',
    );
    expect(prose?.action).toBe('find_symbol');
    expect(prose?.args?.name).toBe('charge_card');
    // Braces inside strings must not break balancing.
    expect(
      parseAgentAction('{"action":"final","answer":"use {curly} braces"}')?.answer,
    ).toBe('use {curly} braces');
    expect(parseAgentAction('no json here')).toBeNull();
    expect(parseAgentAction('{"unrelated":true}')).toBeNull();
  });
});

describe('agent loop', () => {
  it('calls search_code, then finishes with verified and unverified citations', async () => {
    const graph = sampleGraph();
    const tools = createAgentTools(graph, indexCodebaseLocal(graph));
    const replies = [
      '{"action":"search_code","args":{"query":"charge_card payment amount"}}',
      JSON.stringify({
        action: 'final',
        answer:
          '## Finding\n`charge_card` rejects non-positive amounts [payments.py:1]. ' +
          'A made-up claim [ghost.py:99].',
      }),
    ];
    let call = 0;
    const seenSteps: string[] = [];
    const result = await runAgent({
      chat: async () => replies[call++],
      tools,
      mode: 'find-bugs',
      question: 'Find bugs in payments',
      onStep: (s) => seenSteps.push(s.summary),
    });
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].tool).toBe('search_code');
    expect(seenSteps[0]).toContain('search_code');
    expect(result.answer).toContain('charge_card');
    const verified = result.citations.find((c) => c.file === 'payments.py');
    expect(verified?.verified).toBe(true);
    expect(result.unverifiedCitations.map((c) => c.raw)).toContain('[ghost.py:99]');
  });

  it('repairs one non-JSON reply, then fails gracefully if it repeats', async () => {
    const graph = sampleGraph();
    const tools = createAgentTools(graph, indexCodebaseLocal(graph));
    const replies = ['I will search now, trust me.', '{"action":"final","answer":"ok"}'];
    let call = 0;
    const result = await runAgent({
      chat: async () => replies[call++],
      tools,
      mode: 'ask',
      question: 'q',
    });
    expect(result.answer).toBe('ok');

    await expect(
      runAgent({
        chat: async () => 'still not json',
        tools,
        mode: 'ask',
        question: 'q',
      }),
    ).rejects.toThrow(/valid JSON action/);
  });

  it('refuses to read credential files through get_code', async () => {
    const graph = sampleGraph();
    graph.files['.env'] = 'SECRET_TOKEN=should-never-leak';
    const tools = createAgentTools(graph, indexCodebaseLocal(graph));
    const res = await tools.execute('get_code', { file: '.env' });
    expect(res.text).toContain('Refused');
    expect(res.text).not.toContain('should-never-leak');
  });

  it('verifyCitations checks file and line range against tool refs', () => {
    const refs = [{ file: 'src/payments.py', line: 10, endLine: 20, label: 'src/payments.py:10-20' }];
    const citations = verifyCitations(
      'a [src/payments.py:12] b [payments.py:25] c [other.py:12]',
      refs,
    );
    expect(citations.map((c) => c.verified)).toEqual([true, false, false]);
  });
});
