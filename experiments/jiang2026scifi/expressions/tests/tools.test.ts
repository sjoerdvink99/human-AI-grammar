import { describe, expect, it } from 'vitest';
import { loadTropeDatabase, parseCsv } from '../server/tools/tropeDatabase.ts';
import { matchAdditiveTrope, matchSeedTrope, rankTropes } from '../server/tools/matchTropes.ts';
import { extractConsistencyFrame } from '../shared/tools/consistencyFrame.ts';
import { executeConsistencyCheck } from '../shared/tools/consistencyCheck.ts';
import { starterCanvas } from '../src/state/canvasStore.ts';
import type { StorylineSettings } from '../shared/types.ts';

const db = loadTropeDatabase();

describe('trope_database', () => {
  it('parses quoted CSV fields', () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
  });
  it('loads all tropes with every column', () => {
    expect(db.length).toBe(60);
    for (const t of db) expect(t.id && t.name && t.category && t.description && t.example).toBeTruthy();
  });
});

describe('[tool match] seed_trope / additive_trope', () => {
  it('matches a heist-like block to the Heist trope', () => {
    const m = matchSeedTrope('The crew plans to steal the painting during the gala, each with their own skill.', null, db);
    expect(m.trope.name).toBe('Heist');
    expect(m.score).toBeGreaterThan(0);
  });
  it('respects a pinned seed trope', () => {
    expect(matchSeedTrope('anything', 't09', db).trope.name).toBe('Time Loop');
  });
  it('falls back deterministically when nothing overlaps', () => {
    const a = matchSeedTrope('zzz qqq', null, db);
    const b = matchSeedTrope('zzz qqq', null, db);
    expect(a.trope.id).toBe(b.trope.id);
  });
  it('picks an additive trope different from the seed for every strategy', () => {
    const seed = db.find((t) => t.id === 't06')!;
    for (const s of ['similar', 'contrasting', 'random'] as const) {
      const add = matchAdditiveTrope(seed, 'a heist', s, null, db, 12345);
      expect(add.trope.id).not.toBe(seed.id);
    }
    expect(matchAdditiveTrope(seed, '', 'similar', null, db).trope.category).not.toBe(seed.category);
  });
  it('ranks all tropes', () => {
    expect(rankTropes('ghost house', db)[0].trope.name).toBe('Haunted House');
  });
});

describe('[tool extract] consistency_frame', () => {
  it('collects story order, characters and settings around the target', () => {
    const f = extractConsistencyFrame(starterCanvas(), 'b_mid');
    expect(f.target.title).toBe("Tobin's offer");
    expect(f.preceding.map((b) => b.title)).toEqual(['The wrong map']);
    expect(f.following.map((b) => b.title)).toEqual(['The cove']);
    expect(f.characters.map((b) => b.title).sort()).toEqual(['Mara', 'Tobin']);
    expect(f.settings.map((b) => b.title)).toEqual(['Port Selvin']);
  });
  it('throws for an unknown target', () => {
    expect(() => extractConsistencyFrame(starterCanvas(), 'nope')).toThrow();
  });
});

describe('[tool execute] consistency check', () => {
  const settings: StorylineSettings = { direction: 'continue', count: 2, beats: 3, guidance: '', minScore: 4, maxRounds: 3 };
  const cands = [
    { title: 'a', summary: 's', beats: ['x'] },
    { title: 'b', summary: 's', beats: ['x'] },
  ];
  it('accepts consistent candidates at or above the threshold', () => {
    const r = executeConsistencyCheck(cands, { assessments: [{ candidateIndex: 0, consistent: true, score: 4, issues: [] }, { candidateIndex: 1, consistent: false, score: 5, issues: [] }] }, settings, 1);
    expect(r).toEqual({ passing: [0], regenerate: false });
  });
  it('loops back when nothing passes, until maxRounds', () => {
    const bad = { assessments: [{ candidateIndex: 0, consistent: true, score: 2, issues: ['x'] }, { candidateIndex: 1, consistent: false, score: 1, issues: [] }] };
    expect(executeConsistencyCheck(cands, bad, settings, 1).regenerate).toBe(true);
    expect(executeConsistencyCheck(cands, bad, settings, 3).regenerate).toBe(false);
  });
});
