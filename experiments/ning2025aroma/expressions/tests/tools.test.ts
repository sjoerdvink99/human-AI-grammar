import { describe, expect, it } from 'vitest';
import { parsePlaybackInstruction, executePlayback, type ClipController } from '../shared/playback';
import { composeRecipeKnowledge, composeGroundedPrompt, matchContext, matchMemory } from '../server/retrieve';
import { computeAudioFeatures } from '../server/audioFeatures';
import type { SessionMemory } from '../shared/types';

describe('tool_5 execute: playback instructions', () => {
  it('parses common commands', () => {
    expect(parsePlaybackInstruction('Pause.')).toEqual({ type: 'pause' });
    expect(parsePlaybackInstruction('play it again')).toEqual({ type: 'replay' });
    expect(parsePlaybackInstruction('go back ten seconds')).toEqual({ type: 'seek_relative', seconds: -10 });
    expect(parsePlaybackInstruction('skip 3 seconds')).toEqual({ type: 'seek_relative', seconds: 3 });
    expect(parsePlaybackInstruction('slower please')).toEqual({ type: 'rate', factor: 0.75 });
    expect(parsePlaybackInstruction('resume')).toEqual({ type: 'play' });
    expect(parsePlaybackInstruction('banana')).toBeNull();
  });
  it('returns playback_state', () => {
    let paused = true;
    let rate = 1;
    const c: ClipController = {
      play: () => (paused = false), pause: () => (paused = true), stop: () => (paused = true), replay: () => (paused = false),
      seekRelative: () => {}, setRate: (r) => (rate = r), getRate: () => rate, setMuted: () => {},
      getState: () => (paused ? 'paused' : 'playing'),
    };
    expect(executePlayback({ type: 'play' }, c)).toBe('playing');
    expect(executePlayback({ type: 'rate', factor: 0.75 }, c)).toBe('playing');
    expect(rate).toBe(0.75);
    expect(executePlayback({ type: 'stop' }, c)).toBe('ended');
  });
});

const knowledge = composeRecipeKnowledge({
  recipeId: 'abc', title: 'Shakshuka', videoUrl: '/v.mp4', duration: 60,
  transcript: [
    { start: 0, end: 8, text: 'Dice one onion and two peppers.' },
    { start: 22, end: 30, text: 'Add the tomatoes and cumin, simmer ten minutes.' },
    { start: 45, end: 55, text: 'Crack four eggs into the sauce and cover.' },
  ],
  keyframes: [{ index: 0, time: 0.5, url: '' }, { index: 1, time: 20, url: '' }, { index: 2, time: 42, url: '' }],
  visual: [
    { keyframe: 0, time: 0.5, description: 'Hands dicing onion on a board.' },
    { keyframe: 1, time: 20, description: 'Pan with tomato sauce.' },
    { keyframe: 2, time: 42, description: 'Eggs in red sauce.' },
  ],
  sounds: [{ window: 0, start: 0, end: 10, description: 'chopping' }, { window: 2, start: 20, end: 30, description: 'sizzling' }],
});

describe('tool_1 compose: recipe_knowledge', () => {
  it('time-aligns transcript, visuals and sounds into segments', () => {
    expect(knowledge.segments).toHaveLength(3);
    expect(knowledge.segments[0]).toMatchObject({ id: 1, start: 0, end: 20, sound: ['chopping'] });
    expect(knowledge.segments[1].transcript).toContain('tomatoes');
    expect(knowledge.segments[1].sound).toEqual(['sizzling']);
    expect(knowledge.segments[2].visual).toEqual(['Eggs in red sauce.']);
  });
});

const memory: SessionMemory = {
  sessionId: 'x', recipeId: 'abc', version: 3,
  events: [
    { id: 1, t: '2026-01-01T10:00:00Z', kind: 'observation', text: 'Onion is being diced on a board.' },
    { id: 2, t: '2026-01-01T10:02:00Z', kind: 'observation', text: 'Cumin added to the pan with tomatoes.' },
  ],
};

describe('tool_6 match', () => {
  it('finds memory evidence by keywords', () => {
    const ev = matchMemory('did I add the cumin', memory, 1);
    expect(ev[0].id).toBe(2);
  });
  it('retrieves segments for a query and composes a grounded prompt', () => {
    const ctx = matchContext({ query: 'how many eggs', event: 'ingredient', knowledge, memory, sceneObservation: 'pan of sauce', currentSegmentId: 2 });
    expect(ctx.segments.map((s) => s.id)).toContain(3);
    const p = composeGroundedPrompt('how many eggs', 'ingredient', ctx);
    expect(p).toContain('pan of sauce');
    expect(p).toContain('Crack four eggs');
  });
});

describe('audio features', () => {
  it('distinguishes silence from noise', () => {
    const pcm = new Float32Array(16000 * 20);
    for (let i = 16000 * 10; i < pcm.length; i++) pcm[i] = (Math.random() * 2 - 1) * 0.3;
    const f = computeAudioFeatures(pcm, []);
    expect(f).toHaveLength(2);
    expect(f[0].rmsDb).toBeLessThan(-100);
    expect(f[1].rmsDb).toBeGreaterThan(-20);
    expect(f[1].spectralFlatness).toBeGreaterThan(0.5);
  });
});
