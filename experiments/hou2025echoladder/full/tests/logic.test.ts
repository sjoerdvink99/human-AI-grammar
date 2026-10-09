import { describe, expect, it } from 'vitest';
import { applyActions, undoRecord } from '../shared/sceneOps';
import type { SceneState } from '../shared/types';
import { parseJsonReply, validateActions, validateAssetQueries, validateSuggestions, ValidationError } from '../shared/validate';

const room = { width: 6, depth: 5, height: 2.8 };
const base = (): SceneState => ({
  room,
  objects: [
    { id: 'sofa_1', assetId: 'm05', name: 'sofa', position: [0, 0, -2], rotation: [0, 0, 0], scale: [1, 1, 1], color: '#7a8b6f', material: 'fabric' },
    { id: 'table_1', assetId: 'm08', name: 'table', position: [0, 0, -1], rotation: [0, 0, 0], scale: [1, 1, 1], color: '#5d4037', material: 'wood' },
  ],
});
const defaults = () => ({ color: '#ffffff' });

describe('validation of generative outputs', () => {
  it('parses fenced JSON', () => {
    expect(parseJsonReply('here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it('requires at least two suggestions', () => {
    expect(() => validateSuggestions({ suggestions: [{ title: 'a', description: 'b' }] })).toThrow(ValidationError);
  });
  it('drops actions on unknown objects and clamps positions to the room', () => {
    const { actions, warnings } = validateActions(
      {
        actions: [
          { type: 'modify', objectId: 'ghost_1', color: '#ff0000' },
          { type: 'add', name: 'lamp', description: 'floor lamp', position: [10, -1, 0] },
        ],
      },
      { objectIds: new Set(['sofa_1']), room },
    );
    expect(warnings).toHaveLength(1);
    expect(actions).toEqual([expect.objectContaining({ type: 'add', position: [3, 0, 0] })]);
  });
  it('rejects bad colours and materials', () => {
    expect(() => validateActions({ actions: [{ type: 'modify', objectId: 'sofa_1', color: 'red' }] }, { objectIds: new Set(['sofa_1']), room })).toThrow();
    expect(() => validateActions({ actions: [{ type: 'modify', objectId: 'sofa_1', material: 'gold' }] }, { objectIds: new Set(['sofa_1']), room })).toThrow();
  });
  it('restricts asset query categories to the library', () => {
    expect(() => validateAssetQueries({ queries: [{ category: 'spaceship', description: 'x' }] }, 1, ['seating'])).toThrow();
    expect(validateAssetQueries({ queries: [{ category: 'Seating', description: 'chair' }] }, 1, ['seating'])[0].category).toBe('seating');
  });
});

describe('execute and selective undo', () => {
  it('undoes only its own changes and keeps later changes by others', () => {
    const s = base();
    const a = applyActions(
      s,
      [
        { type: 'modify', objectId: 'sofa_1', color: '#000000', position: [1, 0, -2] },
        { type: 'add', name: 'lamp', description: 'lamp', position: [2, 0, 2], assetId: 'm17' },
        { type: 'delete', objectId: 'table_1' },
      ],
      defaults,
    );
    expect(s.objects.map((o) => o.id)).toEqual(['sofa_1', 'lamp_1']);
    // another suggestion later moves the sofa again
    const b = applyActions(s, [{ type: 'modify', objectId: 'sofa_1', position: [2, 0, -2] }], defaults);
    const notes = undoRecord(s, a);
    const sofa = s.objects.find((o) => o.id === 'sofa_1')!;
    expect(sofa.color).toBe('#7a8b6f'); // reverted
    expect(sofa.position).toEqual([2, 0, -2]); // kept: changed afterwards by b
    expect(notes).toHaveLength(1);
    expect(s.objects.map((o) => o.id).sort()).toEqual(['sofa_1', 'table_1']);
    undoRecord(s, b);
    expect(s.objects.find((o) => o.id === 'sofa_1')!.position).toEqual([1, 0, -2]);
  });
  it('skips add actions without a matched asset', () => {
    const s = base();
    const r = applyActions(s, [{ type: 'add', name: 'x', description: 'x', position: [0, 0, 0] }], defaults);
    expect(r.skipped).toHaveLength(1);
    expect(s.objects).toHaveLength(2);
  });
});
