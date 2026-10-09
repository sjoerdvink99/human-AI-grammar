import { describe, expect, it } from 'vitest';
import { samplePlan } from '../shared/samplePlan';
import { pointInPolygon, polygonArea, validatePlan } from '../shared/geometry';
import { assignRooms, composeTables, modifyTables, renderPlanSvg, selectSpans, translateGraph } from '../shared/tools/tool1_core';
import { extractZones } from '../shared/tools/tool2_extract';
import { composeGraph, parseRuleSet, translateTables } from '../shared/tools/tool4_compiler';
import { extractJson, validateLabels } from '../server/model';
import type { Anchor, ContentLabel, Transcript } from '../shared/types';

const anchors: Anchor[] = [
  { id: 'a1', x: 175, y: 500 }, // Lobby
  { id: 'a2', x: 100, y: 100 }, // Gallery A
  { id: 'a3', x: 340, y: 100 }, // Gallery A, near wall
  { id: 'a4', x: 750, y: 450 }, // Sculpture Hall
];

const transcripts: Transcript[] = [
  { clipId: 'clip_a1', zoneId: 'zone_a1', text: 'Welcome to the museum. Turn left to begin.', source: 'tts-script' },
  { clipId: 'clip_a2', zoneId: 'zone_a2', text: 'This painting was created in the 17th century.', source: 'tts-script' },
  { clipId: 'clip_a3', zoneId: 'zone_a3', text: 'Please do not touch the canvas.', source: 'tts-script' },
  { clipId: 'clip_a4', zoneId: 'zone_a4', text: 'A bronze sculpture from 1902.', source: 'tts-script' },
];
const labels: ContentLabel[] = [
  { zoneId: 'zone_a1', category: 'welcome', confidence: 0.95, rationale: '', by: 'model' },
  { zoneId: 'zone_a2', category: 'exhibit', confidence: 0.9, rationale: '', by: 'model' },
  { zoneId: 'zone_a3', category: 'exhibit', confidence: 0.5, rationale: '', by: 'model' },
  { zoneId: 'zone_a4', category: 'exhibit', confidence: 0.9, rationale: '', by: 'model' },
];

describe('process 1', () => {
  it('renders the plan to SVG', () => {
    const svg = renderPlanSvg(samplePlan);
    expect(svg).toContain('<svg');
    expect(svg).toContain('Gallery A');
  });
  it('rejects concave rooms', () => {
    expect(() => validatePlan({ ...samplePlan, rooms: [{ id: 'x', name: 'X', polygon: [[0, 0], [10, 0], [5, 2], [10, 10], [0, 10]] }], doors: [] })).toThrow(/convex/);
  });
});

describe('process 2 tools', () => {
  const zones = extractZones(anchors, 60, samplePlan);
  it('clips zones to their room', () => {
    const z3 = zones.find((z) => z.anchorId === 'a3')!;
    expect(Math.max(...z3.polygon.map((p) => p[0]))).toBeLessThanOrEqual(350.01);
    expect(z3.area).toBeLessThan(polygonArea(zones[1].polygon));
  });
  it('assigns rooms', () => {
    const rooms = assignRooms(samplePlan, zones);
    expect(rooms.map((r) => r.room)).toEqual(['Lobby', 'Gallery A', 'Gallery A', 'Sculpture Hall']);
  });
  it('composes one table per room', () => {
    const tables = composeTables(zones, assignRooms(samplePlan, zones), transcripts, labels);
    expect(tables.map((t) => t.room)).toEqual(['Gallery A', 'Lobby', 'Sculpture Hall']);
    expect(tables[0].rows).toHaveLength(2);
  });
});

describe('model output validation', () => {
  const zones = extractZones(anchors, 60, samplePlan);
  it('accepts valid JSON in a code fence', () => {
    const raw = extractJson('```json\n{"labels":[' + zones.map((z) => `{"zoneId":"${z.id}","category":"Exhibit","confidence":1.3,"rationale":"x"}`).join(',') + ']}\n```');
    const out = validateLabels(raw, zones);
    expect(out[0].category).toBe('exhibit');
    expect(out[0].confidence).toBe(1);
  });
  it('rejects categories outside the fixed set', () => {
    const raw = { labels: zones.map((z) => ({ zoneId: z.id, category: 'gift shop', confidence: 0.5 })) };
    expect(() => validateLabels(raw, zones)).toThrow(/not one of/);
  });
  it('rejects missing zones', () => {
    expect(() => validateLabels({ labels: [] }, zones)).toThrow(/exactly once/);
  });
});

describe('process 3', () => {
  const zones = extractZones(anchors, 60, samplePlan);
  const tables = composeTables(zones, assignRooms(samplePlan, zones), transcripts, labels);
  it('flags conflicting spans and low confidence', () => {
    const spans = selectSpans(tables, transcripts, labels);
    expect(spans.some((s) => s.zoneId === 'zone_a1' && s.text.toLowerCase() === 'turn left')).toBe(true);
    expect(spans.some((s) => s.zoneId === 'zone_a3' && s.text === 'do not touch')).toBe(true);
    expect(spans.some((s) => s.zoneId === 'zone_a3' && s.reason.includes('low model confidence'))).toBe(true);
    for (const s of spans) expect(transcripts.find((t) => t.zoneId === s.zoneId)!.text.slice(s.start, s.end)).toBe(s.text);
  });
  it('modifies tables with human labels', () => {
    const l2 = labels.map((l) => (l.zoneId === 'zone_a3' ? { ...l, category: 'safety' as const, confidence: 1, by: 'human' as const } : l));
    const t2 = modifyTables(tables, l2);
    expect(t2.flatMap((t) => t.rows).find((r) => r.zoneId === 'zone_a3')!.category).toBe('safety');
    expect(tables.flatMap((t) => t.rows).find((r) => r.zoneId === 'zone_a3')!.category).toBe('exhibit');
  });
});

describe('processes 4 and 5', () => {
  const zones = extractZones(anchors, 60, samplePlan);
  const tables = composeTables(zones, assignRooms(samplePlan, zones), transcripts, labels);
  const rules = translateTables(tables);
  it('round-trips rules through the parser', () => {
    const parsed = rules.flatMap(parseRuleSet);
    expect(parsed).toHaveLength(4);
    expect(parsed.find((r) => r.zoneId === 'zone_a1')!.room).toBe('Lobby');
  });
  it('starts the tour graph at the welcome clip', () => {
    const g = composeGraph(rules);
    expect(g.nodes[0].zoneId).toBe('zone_a1');
    expect(g.edges.filter((e) => e.kind === 'next')).toHaveLength(3);
  });
  it('compiles a program that routes through doors', () => {
    const prog = translateGraph(composeGraph(rules), samplePlan);
    expect(prog.instructions.filter((i) => i.op === 'PLAY')).toHaveLength(4);
    // every straight MOVE segment stays within one room or passes through a door point
    const moves = prog.instructions.filter((i) => i.op === 'MOVE') as { x: number; y: number }[];
    for (let i = 1; i < moves.length; i++) {
      const a = moves[i - 1], b = moves[i];
      const mid: [number, number] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      expect(samplePlan.rooms.some((r) => pointInPolygon(mid, r.polygon))).toBe(true);
    }
  });
});
