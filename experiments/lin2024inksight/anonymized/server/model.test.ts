import { describe, expect, it } from 'vitest';
import { modifyCaption, modifySuggestions } from './model';

process.env.MODEL_PROVIDER = 'echo';
const s = ['A rose. ⟦f1:change@1,2,A;0,1⟧', 'B fell. ⟦f2:change@3,4,B;0,1⟧'];

describe('model steps (echo provider)', () => {
  it('modifyCaption keeps all tags', async () => {
    const out = await modifyCaption('x from 0 to 1', { x0: 0, x1: 1, y0: 0, y1: 1 }, s);
    expect(out).toContain('⟦f1:');
    expect(out).toContain('⟦f2:');
  });
  it('modifySuggestions returns one text per sentence', async () => {
    expect(await modifySuggestions(s)).toHaveLength(2);
  });
});
