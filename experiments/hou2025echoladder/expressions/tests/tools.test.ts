import { describe, expect, it } from 'vitest';
import {
  executeActions, extractObjectParameters, keywordMatch, selectAddActions, undoActions, validateActionOps, validateSuggestions,
} from '../shared/tools';
import type { ActionSet, AssetLabel, Scene } from '../shared/types';

const scene: Scene = { objects: [
  { id: 'o1', assetId: 'a01', name: 'chair', position: [1, 0, 1], rotationY: 0, scale: 1 },
  { id: 'o2', assetId: 'a02', name: 'table', position: [0, 0, 0], rotationY: 0, scale: 2 },
] };
const labels: AssetLabel[] = [
  { assetId: 'a08', name: 'floor lamp', category: 'lighting', description: 'tall standing lamp', tags: ['lamp', 'light'], colors: [] },
  { assetId: 'a11', name: 'potted plant', category: 'plants', description: 'small plant in pot', tags: ['plant'], colors: [] },
];

describe('tool extract', () => {
  it('extracts object parameters with scaled bbox', () => {
    const p = extractObjectParameters(scene);
    expect(p).toHaveLength(2);
    expect(p[1].bboxSize[0]).toBeCloseTo(2.8);
  });
});

describe('validation', () => {
  it('drops ops with unknown targets and bad colors', () => {
    const ops = validateActionOps({ ops: [
      { op: 'move', target: 'o1', position: [2, 0, 2] }, { op: 'move', target: 'nope', position: [0, 0, 0] },
      { op: 'recolor', target: 'o2', color: 'red' }, { op: 'add', description: 'lamp', position: [3, 5, 3] },
    ] }, new Set(['o1', 'o2']));
    expect(ops.map((o) => o.op)).toEqual(['move', 'add']);
    expect((ops[1] as any).position[1]).toBe(0);
  });
  it('validates suggestions', () => {
    expect(validateSuggestions({ suggestions: [{ title: 'A', description: 'x' }, { description: 'no title' }] })).toHaveLength(1);
  });
});

describe('tool select / execute / undo', () => {
  const actions: ActionSet[] = [{ suggestionId: 's1', version: 1, ops: [
    { op: 'add', description: 'a lamp', position: [2, 0, 0] }, { op: 'remove', target: 'o1' }, { op: 'scale', target: 'o2', scale: 1 },
  ] }];
  it('selects add actions', () => { expect(selectAddActions(actions)).toHaveLength(1); });
  it('executes and undoes', () => {
    const ops = actions[0].ops.map((o) => (o.op === 'add' ? { ...o, assetId: 'a08' } : o));
    const { scene: s2, undo } = executeActions(scene, ops, labels);
    expect(s2.objects.map((o) => o.name).sort()).toEqual(['floor lamp', 'table']);
    expect(s2.objects.find((o) => o.id === 'o2')!.scale).toBe(1);
    const s3 = undoActions(s2, undo);
    expect(s3.objects.map((o) => o.id).sort()).toEqual(['o1', 'o2']);
    expect(s3.objects.find((o) => o.id === 'o2')!.scale).toBe(2);
  });
  it('skips unresolved add actions', () => {
    expect(executeActions(scene, [actions[0].ops[0]]).skipped).toHaveLength(1);
  });
});

describe('match fallback', () => {
  it('keyword matches labels', () => {
    expect(keywordMatch({ category: 'lighting', description: 'a reading lamp', tags: [] }, labels)).toBe('a08');
  });
});
