import { describe, expect, it } from 'vitest';
import { analyzeCodebase } from '../src/engine/analyzer';
import {
  chunkCodebase,
  indexCodebase,
  indexCodebaseLocal,
  queryRag,
  retrieveChunks,
} from '../src/engine/rag';
import { buildPresetGraph } from '../src/data/presets';

function sampleGraph() {
  return analyzeCodebase({
    projectId: 'rag-test',
    projectName: 'RagShop',
    description: 'rag fixture',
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
          '',
          'def cancel_order(order_id):',
          '    return {"cancelled": order_id}',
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
      {
        path: 'inventory.py',
        content: [
          'def reserve_stock(sku, quantity):',
          '    # Hold inventory so checkout cannot oversell',
          '    return {"sku": sku, "reserved": quantity}',
        ].join('\n'),
      },
    ],
  });
}

describe('RAG chunking', () => {
  it('chunks by function with file, line range and layer metadata', () => {
    const chunks = chunkCodebase(sampleGraph());
    const charge = chunks.find((c) => c.functionName === 'charge_card');
    expect(charge).toBeDefined();
    expect(charge?.kind).toBe('function');
    expect(charge?.file).toBe('payments.py');
    expect(charge?.startLine).toBe(1);
    expect(charge?.endLine).toBeGreaterThanOrEqual(5);
    expect(charge?.content).toContain('charge_card');
    expect(charge?.moduleId.length).toBeGreaterThan(0);
    expect(charge?.layer).toBeDefined();
  });

  it('indexes locally with no API key and reports stats', () => {
    const index = indexCodebaseLocal(sampleGraph());
    expect(index.embeddingProvider.isLocal).toBe(true);
    expect(index.stats.chunkCount).toBe(index.chunks.length);
    expect(index.stats.functionChunks).toBeGreaterThanOrEqual(3);
    expect(index.vectors).toHaveLength(index.chunks.length);
  });
});

describe('RAG retrieval', () => {
  it('returns the expected file for a known query', async () => {
    const index = indexCodebaseLocal(sampleGraph());
    const hits = await retrieveChunks(index, 'where is the card payment authorised?', 3);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].chunk.file).toBe('payments.py');
    expect(hits[0].score).toBeGreaterThan(0);
    expect(hits[0].citation.label).toContain('payments.py:');
  });

  it('finds balance checking in the Java demo codebase', async () => {
    const index = await indexCodebase(buildPresetGraph('customer-transaction-java'));
    const hits = await retrieveChunks(index, 'where is the account balance checked before a transfer?', 5);
    expect(hits.length).toBeGreaterThan(0);
    const files = hits.map((h) => h.chunk.file);
    expect(
      files.some(
        (f) => f.includes('AccountService') || f.includes('TransactionService'),
      ),
    ).toBe(true);
  });

  it('exact symbol mention ranks that function first', async () => {
    const index = indexCodebaseLocal(sampleGraph());
    const hits = await retrieveChunks(index, 'what does reserve_stock do?', 3);
    expect(hits[0]?.chunk.functionName).toBe('reserve_stock');
  });
});

describe('RAG answers', () => {
  it('answers extractively with citations and highlighted files', async () => {
    const index = indexCodebaseLocal(sampleGraph());
    const answer = await queryRag(index, 'how is a card payment charged?');
    expect(answer.noMatch).toBe(false);
    expect(answer.generation).toBe('extractive-local');
    expect(answer.citations.length).toBeGreaterThan(0);
    expect(answer.answer).toContain('[1]');
    expect(answer.answer.toLowerCase()).toContain('no llm');
    expect(answer.highlightedFiles).toContain('payments.py');
    expect(answer.highlightedNodeIds.length).toBeGreaterThan(0);
    for (const citation of answer.citations) {
      expect(citation.file.length).toBeGreaterThan(0);
      expect(citation.line).toBeGreaterThanOrEqual(1);
      expect(citation.endLine).toBeGreaterThanOrEqual(citation.line);
    }
  });

  it('handles empty and no-match questions without inventing an answer', async () => {
    const index = indexCodebaseLocal(sampleGraph());
    const empty = await queryRag(index, '   ');
    expect(empty.noMatch).toBe(true);
    expect(empty.citations).toHaveLength(0);

    const noMatch = await queryRag(
      index,
      'quantum teleportation warp drive antimatter reactor',
    );
    expect(noMatch.noMatch).toBe(true);
    expect(noMatch.retrieved).toHaveLength(0);
    expect(noMatch.answer.toLowerCase()).toContain('no matching code');
  });
});
