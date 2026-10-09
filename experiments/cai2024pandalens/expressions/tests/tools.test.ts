import { describe, expect, it } from 'vitest';
import { frameSignature, tool3ExtractSceneTransition } from '../shared/sceneTransition.ts';
import { tool1EvaluateInterest } from '../shared/interest.ts';
import { tool1ComposeMomentContext } from '../shared/compose.ts';
import { validateBlogMarkdown, tool1ComposeTravelDocument } from '../server/processes/blog.ts';

const solid = (r: number, g: number, b: number, w = 16, h = 12) => {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set([r, g, b, 255], i * 4);
  return frameSignature(px, w, h);
};

describe('tool_3 extract (scene transition)', () => {
  it('first frame is a new scene', () => expect(tool3ExtractSceneTransition(null, solid(0, 0, 0))).toBe('new_scene'));
  it('same frame is the same scene', () => expect(tool3ExtractSceneTransition(solid(100, 120, 140), solid(102, 121, 139))).toBe('same_scene'));
  it('very different frames are a new scene', () => expect(tool3ExtractSceneTransition(solid(10, 10, 10), solid(240, 200, 30))).toBe('new_scene'));
});

describe('tool_1 evaluate (interest)', () => {
  const base = { gaze: null, interestCategories: ['street art'], detectedObjects: [], speechEmotion: 'none' as const, audioTypes: [], sceneTransition: 'same_scene' as const };
  it('nothing → not interesting', () => expect(tool1EvaluateInterest(base).interest).toBe('not_interesting'));
  it('gazed interest match → interesting', () => {
    const r = tool1EvaluateInterest({ ...base, detectedObjects: [{ name: 'mural', matchesInterest: 'street art', atGaze: true }] });
    expect(r.interest).toBe('interesting');
    expect(r.score).toBe(3);
  });
  it('ignores matches to categories the user did not pick', () => {
    const r = tool1EvaluateInterest({ ...base, detectedObjects: [{ name: 'cake', matchesInterest: 'food', atGaze: true }] });
    expect(r.score).toBe(0);
  });
  it('sound and mood alone are not enough', () => {
    const r = tool1EvaluateInterest({ ...base, speechEmotion: 'excited', audioTypes: ['music'], sceneTransition: 'new_scene' });
    expect(r.score).toBe(3);
    expect(r.interest).toBe('not_interesting');
  });
});

describe('tool_1 compose', () => {
  it('builds the moment context', () => {
    const c = tool1ComposeMomentContext({ timestamp: 0, location: null, voiceTranscript: ' hi ', photoLabels: [{ description: 'a', score: .2 }, { description: 'b', score: .9 }], ocrText: '', photoCaption: 'x', ambientCategory: 'music' });
    expect(c.voiceTranscript).toBe('hi');
    expect(c.photoLabels[0].description).toBe('b');
  });
  it('strips photo references to unselected moments', () => {
    expect(validateBlogMarkdown('a ![x](moment:m1) ![y](moment:m2)', ['m1'])).toBe('a ![x](moment:m1)');
  });
  it('composes a travel document', () => {
    const html = tool1ComposeTravelDocument('# Lisbon\n\nHello <script>', [], []);
    expect(html).toContain('<title>Lisbon</title>');
    expect(html).toContain('<h1>Lisbon</h1>');
    expect(html).not.toContain('<script>');
  });
});
