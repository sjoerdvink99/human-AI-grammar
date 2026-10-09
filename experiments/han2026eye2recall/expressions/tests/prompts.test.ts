import { describe, expect, it } from 'vitest';
import { composePrompt, renderPrompt, validateOutput } from '../server/prompts';
import { composeDialogue, userTurnCount } from '../src/dialogue';
import { selectNextPhoto, selectPhoto } from '../src/flow';
import type { Photo, Turn } from '../src/types';

describe('tool_2 compose (instruction records)', () => {
  it('summary and question use photo + heatmap only', () => {
    for (const k of ['summary', 'question'] as const) {
      const r = composePrompt(k);
      expect(r.images.map((i) => i.label)).toEqual(['photo', 'heatmap']);
      expect(r.dialogue).toBeUndefined();
    }
  });
  it('followup carries dialogue + photo + heatmap; closing carries dialogue + photo', () => {
    const d: Turn[] = [{ speaker: 'user', kind: 'answer', text: 'My grandmother' }];
    expect(composePrompt('followup', d).images.map((i) => i.label)).toEqual(['photo', 'heatmap']);
    const c = composePrompt('closing', d);
    expect(c.images.map((i) => i.label)).toEqual(['photo']);
    const text = renderPrompt(c, { photo: '/tmp/p.jpg' });
    expect(text).toContain('/tmp/p.jpg');
    expect(text).toContain('Person: My grandmother');
  });
  it('validates model output', () => {
    expect(validateOutput('question', '"What was that day like?"')).toBe('What was that day like?');
    expect(() => validateOutput('question', 'Tell me more.')).toThrow();
    expect(() => validateOutput('summary', '  ')).toThrow();
    expect(validateOutput('summary', '**You** looked at the dog.')).toBe('You looked at the dog.');
  });
});

describe('dialogue and photo selection', () => {
  it('composes the dialogue', () => {
    const d = composeDialogue([], { speaker: 'assistant', kind: 'question', text: 'Q?' }, { speaker: 'user', kind: 'answer', text: ' A ' }, { speaker: 'user', kind: 'answer', text: '' });
    expect(d).toHaveLength(2);
    expect(d[1].text).toBe('A');
    expect(userTurnCount(d)).toBe(1);
  });
  const photos = ['a', 'b', 'c'].map((id) => ({ id, name: id, dataUrl: '', width: 1, height: 1 }) as Photo);
  it('selects photo_1 and next_photo_1', () => {
    expect(selectPhoto(photos, new Set())!.id).toBe('a');
    expect(selectPhoto(photos, new Set(['a']))!.id).toBe('b');
    expect(selectNextPhoto(photos, photos[1], new Set(['a', 'b']))!.id).toBe('c');
    expect(selectNextPhoto(photos, photos[2], new Set(['b', 'c']))!.id).toBe('a');
    expect(selectNextPhoto(photos, photos[2], new Set(['a', 'b', 'c']))).toBeNull();
  });
});
