import { describe, expect, it, vi } from 'vitest';
import { inferLayerFromName } from '../src/engine/adapters/shared';
import { confirmedConnectionCount, explainModule, guidedTour } from '../src/engine/insights';
import { chatCompletion } from '../src/engine/agent';
import { indexCodebaseLocal, queryRag } from '../src/engine/rag';
import { buildPresetGraph, PRESET_PROJECTS } from '../src/data/presets';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('audit fixes: classification', () => {
  it('classifies src/external/PaymentGatewayClient as external, ApiGateway as presentation', () => {
    expect(inferLayerFromName('src/external/PaymentGatewayClient.java', '').layer).toBe('external');
    expect(inferLayerFromName('src/presentation/ApiGateway.java', '').layer).toBe('presentation');
  });

  it('sample preset: PaymentGatewayClient module is external', () => {
    const graph = buildPresetGraph(PRESET_PROJECTS[0].id);
    const mod = graph.modules.find((m) => m.name === 'PaymentGatewayClient');
    expect(mod?.layer).toBe('external');
  });
});

describe('audit fixes: counts + inspector copy', () => {
  it('guided tour uses drawn unique confirmed connections, not raw edge count', () => {
    const graph = buildPresetGraph(PRESET_PROJECTS[0].id);
    const drawn = confirmedConnectionCount(graph);
    expect(drawn).toBeLessThan(graph.stats.confirmedEdges);
    expect(guidedTour(graph)[0].body).toContain(`${drawn} confirmed connections`);
  });

  it('explainModule never self-references', () => {
    const graph = buildPresetGraph(PRESET_PROJECTS[0].id);
    for (const mod of graph.modules) {
      const text = explainModule(graph, mod);
      expect(text).not.toContain(`Called from ${mod.name}`);
      expect(text).not.toContain(`calls into ${mod.name}`);
    }
  });
});

describe('audit fixes: BYOK 503 hardening', () => {
  it('retries once on 503 and succeeds', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: 'model overloaded', status: 'UNAVAILABLE' } }, 503),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"action":"final","answer":"ok"}' }] } }],
        }),
      );
    const out = await chatCompletion(
      { provider: 'gemini', model: 'gemini-3.5-flash-lite', apiKey: 'test-key' },
      [{ role: 'user', content: 'hi' }],
      { fetchFn: fetchFn as unknown as typeof fetch, retryDelayMs: 0, jsonMode: true },
    );
    expect(out).toContain('"ok"');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('persistent 503 gives friendly error, never raw JSON', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ error: { message: '{"raw":"json blob"}', status: 'UNAVAILABLE' } }, 503),
    );
    await expect(
      chatCompletion(
        { provider: 'gemini', model: 'gemini-3.5-flash-lite', apiKey: 'test-key' },
        [{ role: 'user', content: 'hi' }],
        { fetchFn: fetchFn as unknown as typeof fetch, retryDelayMs: 0 },
      ),
    ).rejects.toThrow(/temporarily overloaded.*Retry/);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

describe('audit fixes: RAG summary', () => {
  it('one-line summary names top hit with file:line and citation', async () => {
    const graph = buildPresetGraph(PRESET_PROJECTS[0].id);
    const index = indexCodebaseLocal(graph);
    const ans = await queryRag(index, 'Where is the balance checked before a transfer?');
    expect(ans.noMatch).toBe(false);
    expect(ans.summary).toMatch(/checkBalance/);
    expect(ans.summary).toMatch(/AccountService\.java:\d+/);
    expect(ans.summary).toContain('[1]');
    expect(ans.question).toContain('balance checked');
  });

  it('no-match summary is empty', async () => {
    const graph = buildPresetGraph(PRESET_PROJECTS[0].id);
    const index = indexCodebaseLocal(graph);
    const ans = await queryRag(index, 'quantum chromodynamics lattice gauge');
    if (ans.noMatch) expect(ans.summary).toBe('');
  });
});
