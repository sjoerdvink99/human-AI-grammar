import { describe, expect, it } from 'vitest';
import { ACTION_NAMES, blendActions, matchActions, vectorFromWeights } from '../shared/actions.ts';
import { anchorTrack, composeMotion, composeNarrationPrompt, frameAt, overwriteTrack, resampleKeypoints, toSoftPrompt, totalFrames } from '../shared/tools.ts';
import { Setting, Story } from '../shared/types.ts';
import { cleanSentence, sanitizeSvg } from '../server/prompts.ts';
import { parseJsonObject } from '../server/model.ts';

const setting: Setting = {
  title: 'T', scene: 'Forest',
  characters: { A: { id: 'A', name: 'Pip', description: 'a fox', color: '#f00' }, B: { id: 'B', name: 'Moss', description: 'a bear', color: '#00f' } },
};
const still = (x: number, n: number) => Array.from({ length: n }, () => ({ x, y: 0.5 }));

describe('action representation', () => {
  it('normalizes weights and ignores unknown names', () => {
    const v = vectorFromWeights({ chase: 3, flee: 1, dance: 5 });
    expect(v.reduce((a, b) => a + b)).toBeCloseTo(1);
    expect(v[ACTION_NAMES.indexOf('chase')]).toBeCloseTo(0.75);
  });
  it('tool match + compose returns nearest library vectors and a blend', () => {
    const nearest = matchActions(vectorFromWeights({ chase: 0.7, attack: 0.3 }));
    expect(nearest[0].name).toBe('chase and attack');
    const blended = blendActions(nearest);
    expect(blended.reduce((a, b) => a + b)).toBeCloseTo(1);
  });
});

describe('motion tools', () => {
  it('resamples keypoints to frames and clamps to the stage', () => {
    const t = resampleKeypoints([[0, 0, 0.5], [1, 2, 0.5]], 11);
    expect(t).toHaveLength(11);
    expect(t[0].x).toBeCloseTo(0.04);
    expect(t[10].x).toBeCloseTo(0.96);
  });
  it('anchors generated motion at the current position', () => {
    const t = anchorTrack(still(0.8, 9), { x: 0.2, y: 0.5 });
    expect(t[0].x).toBeCloseTo(0.2);
    expect(t[8].x).toBeCloseTo(0.8);
  });
  it('compose keeps user-controlled coordinates exactly', () => {
    const user = { A: still(0.1, 5) };
    const m = composeMotion(user, 'B', still(0.9, 8), still(0.5, 8));
    expect(m.A.slice(0, 5)).toEqual(user.A);
    expect(m.A).toHaveLength(8);
    expect(m.B[0].x).toBe(0.9);
  });
  it('overwrites a track from a frame on, and playback reads frames across segments', () => {
    const story: Story = { segments: [
      { id: '1', motion: { A: still(0.1, 4), B: still(0.2, 4) }, sentence: 'one', sentenceHistory: [], source: 'motion-first' },
      { id: '2', motion: { A: still(0.3, 3), B: still(0.4, 3) }, sentence: 'two', sentenceHistory: [], source: 'text-first' },
    ] };
    expect(totalFrames(story)).toBe(7);
    expect(frameAt(story, 5)?.sentence).toBe('two');
    expect(frameAt(story, -1)).toBeNull();
    const m = overwriteTrack(story.segments[0].motion, 'A', 2, still(0.9, 5));
    expect(m.A.map((p) => p.x)).toEqual([0.1, 0.1, 0.9, 0.9]);
  });
});

describe('translate and compose prompts', () => {
  it('soft prompt sharpens the action vector', () => {
    const sp = toSoftPrompt(vectorFromWeights({ approach: 0.6, greet: 0.4 }));
    expect(sp.tokens[0].name).toBe('approach');
    expect(sp.vector[ACTION_NAMES.indexOf('approach')]).toBeGreaterThan(0.6);
  });
  it('narration prompt includes setting, story so far and initiator', () => {
    const np = composeNarrationPrompt(setting, { segments: [] }, 0, 'B', toSoftPrompt(vectorFromWeights({ chase: 1 })));
    expect(np.activeName).toBe('Moss');
    expect(np.context).toContain('Forest');
  });
});

describe('output validation', () => {
  it('parses JSON from fenced model text', () => {
    expect(parseJsonObject('Sure:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it('rejects empty and overlong sentences', () => {
    expect(() => cleanSentence('')).toThrow();
    expect(() => cleanSentence(Array(60).fill('w').join(' '))).toThrow();
    expect(cleanSentence('"Pip runs."')).toBe('Pip runs.');
  });
  it('strips scripts and handlers from SVG portraits', () => {
    const s = sanitizeSvg('x<svg onload="alert(1)"><script>a()</script><image href="http://e/x.png"/><circle r="3"/></svg>');
    expect(s).not.toMatch(/script|onload|http:\/\/e/);
    expect(s).toContain('xmlns');
  });
});
