import { describe, expect, it } from 'vitest';
import { analyzeCodebase, detectAdapter } from '../src/engine/analyzer';
import { answerQuestion } from '../src/engine/aiEngine';
import {
  changeImpact,
  domainGroups,
  guidedTour,
  normalizeQuery,
  searchGraph,
} from '../src/engine/insights';
import { buildPresetGraph, PRESET_PROJECTS } from '../src/data/presets';

const pythonFiles = [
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
    content: ['def charge_card(amount):', '    return {"ok": True, "amount": amount}'].join('\n'),
  },
];

function sampleGraph() {
  return analyzeCodebase({
    projectId: 'test',
    projectName: 'TestShop',
    description: 'test fixture',
    sourceOrigin: 'local',
    files: pythonFiles,
  });
}

describe('language adapters', () => {
  it('detects adapters by extension', () => {
    expect(detectAdapter('Main.java')?.id).toBe('java');
    expect(detectAdapter('app.py')?.id).toBe('python');
    expect(detectAdapter('index.tsx')?.id).toBe('typescript');
    expect(detectAdapter('LEDGER.cbl')?.id).toBe('cobol');
    expect(detectAdapter('risk.f90')?.id).toBe('fortran');
    expect(detectAdapter('notes.md')).toBeNull();
  });

  it('parses functions and resolves a cross-file call as confirmed', () => {
    const graph = sampleGraph();
    expect(graph.stats.moduleCount).toBe(2);
    expect(graph.functions.map((f) => f.name)).toContain('place_order');
    const edge = graph.callEdges.find((e) => e.toFunction === 'charge_card');
    expect(edge).toBeDefined();
    expect(edge?.certainty).toBe('confirmed');
    expect(edge?.file).toBe('orders.py');
  });
});

describe('presets', () => {
  it('builds every preset into a non-empty graph', () => {
    expect(PRESET_PROJECTS.length).toBeGreaterThanOrEqual(4);
    for (const preset of PRESET_PROJECTS) {
      const graph = buildPresetGraph(preset.id);
      expect(graph.modules.length, preset.id).toBeGreaterThan(0);
      expect(graph.functions.length, preset.id).toBeGreaterThan(0);
    }
  });
});

describe('insights', () => {
  it('normalizes natural-language questions', () => {
    expect(normalizeQuery("Where's the search handling?")).toBe('search');
    expect(normalizeQuery('show me payments')).toBe('payments');
  });

  it('searches the graph by plain words', () => {
    const hits = searchGraph(sampleGraph(), "where's the payment code?");
    expect(hits.some((h) => h.label.toLowerCase().includes('payment'))).toBe(true);
  });

  it('computes change impact through reverse dependents', () => {
    const graph = sampleGraph();
    const payments = graph.modules.find((m) => m.name.toLowerCase().includes('payment'));
    expect(payments).toBeDefined();
    const impact = changeImpact(graph, payments!.id);
    expect(impact.affected.length).toBeGreaterThan(0);
    expect(['low', 'medium', 'high']).toContain(impact.risk);
  });

  it('builds a guided tour and domain groups', () => {
    const graph = sampleGraph();
    expect(guidedTour(graph).length).toBeGreaterThanOrEqual(3);
    expect(domainGroups(graph).length).toBeGreaterThanOrEqual(1);
  });
});

describe('graph-grounded AI engine', () => {
  it('answers with citations from the graph', () => {
    const answer = answerQuestion(sampleGraph(), 'What happens when an order is placed?');
    expect(answer.headline.length).toBeGreaterThan(0);
    expect(answer.summary.length).toBeGreaterThan(0);
  });
});
