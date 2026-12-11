import { describe, expect, it } from 'vitest';
import { buildPresetGraph, PRESET_PROJECTS } from '../src/data/presets';
import { buildAtlasLayout, ATLAS_MAX_EDGES, ATLAS_MAX_NODES } from '../src/components/graph/atlas3dLayout';

const allVisible = { presentation: true, business: true, data: true, external: true };

describe('3D Atlas layout', () => {
  it('places preset modules on layer strips with real edges', () => {
    const graph = buildPresetGraph(PRESET_PROJECTS[0].id);
    const layout = buildAtlasLayout(graph, allVisible, false);
    expect(layout.nodes.length).toBeGreaterThan(3);
    expect(layout.nodes.length).toBeLessThanOrEqual(ATLAS_MAX_NODES);
    expect(layout.edges.length).toBeGreaterThan(0);
    expect(layout.edges.length).toBeLessThanOrEqual(ATLAS_MAX_EDGES);
    const ids = new Set(layout.nodes.map((n) => n.id));
    for (const e of layout.edges) {
      expect(ids.has(e.from)).toBe(true);
      expect(ids.has(e.to)).toBe(true);
      expect(e.from).not.toBe(e.to);
    }
    // deterministic
    expect(buildAtlasLayout(graph, allVisible, false)).toEqual(layout);
  });

  it('respects layer visibility', () => {
    const graph = buildPresetGraph(PRESET_PROJECTS[0].id);
    const layout = buildAtlasLayout(graph, { ...allVisible, data: false, external: false }, false);
    expect(layout.nodes.every((n) => n.layer === 'presentation' || n.layer === 'business')).toBe(true);
  });
});
