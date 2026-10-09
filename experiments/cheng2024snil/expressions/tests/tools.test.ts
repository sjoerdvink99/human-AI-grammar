import { describe, expect, it } from 'vitest';
import { loadGame } from '../server/tools/tool1_game.ts';
import { decompose } from '../server/tools/tool2_decompose.ts';
import { extractClipTimes } from '../server/tools/tool3_clips.ts';
import { composeOutlines, extractData, matchClips, selectTemplate } from '../server/tools/tool4_story.ts';
import { executeFacts, extractEventDetail, extractFacts } from '../server/tools/tool5_facts.ts';
import { translateCharts, translateGameflow } from '../server/tools/tool5_charts.ts';
import { validateEntities } from '../server/models/model1_entities.ts';
import { extractJSON } from '../server/model.ts';
import type { Entities } from '../shared/types.ts';

const game = loadGame('g1');
const entities: Entities = { players: ['Marcus Vell', 'Jalen Price'], teams: [], periods: [4], stats: ['PTS'] };

describe('tool_1 execute', () => {
  it('is deterministic and consistent', () => {
    const pts = game.box_scores.filter((b) => b.team === game.metadata.home.abbr).reduce((a, b) => a + b.PTS, 0);
    expect(pts).toBe(game.metadata.finalScore.home);
    expect(game.video_clips).toHaveLength(4);
    expect(() => loadGame('nope')).toThrow();
  });
});

describe('model_1 output validation', () => {
  it('maps names to the roster and drops unknowns', () => {
    const e = validateEntities({ players: ['vell', 'LeBron'], teams: ['Coyotes'], periods: [4, 9], stats: ['pts', 'xyz'] }, game);
    expect(e).toEqual({ players: ['Marcus Vell'], teams: ['COY'], periods: [4], stats: ['PTS'] });
    expect(() => validateEntities({ players: ['Nobody'] }, game)).toThrow();
  });
  it('extracts JSON from fenced replies', () => {
    expect(extractJSON('here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

describe('process 2 tools', () => {
  it('decomposes the insight into propositions per subject', () => {
    const props = decompose('Vell outscored Price in the fourth', entities, game);
    expect(props.map((p) => p.subject).sort()).toEqual(['Jalen Price', 'Marcus Vell']);
  });
  it('builds outlines, clips, facts, tables and charts', () => {
    const { selected_stats, selected_events } = extractData(game, entities, 'matchup');
    expect(selected_events.every((e) => e.period === 4 && e.points > 0)).toBe(true);
    const clipTimes = extractClipTimes(selected_events, game.video_clips);
    expect(clipTimes.flatMap((c) => c.eventIds).sort()).toEqual(selected_events.map((e) => e.id).sort());
    const clips = matchClips(clipTimes, game.video_clips);
    const tpl = selectTemplate('matchup', 'comparison');
    const { episode_outlines, event_sequences } = composeOutlines(tpl, selected_events, entities, clips, game.events);
    expect(episode_outlines).toHaveLength(tpl.slots.length);
    const facts = extractFacts(['Marcus Vell and Jalen Price trade points', 'Vell piled up points over the stretch'], event_sequences.slice(0, 2), selected_stats);
    expect(facts[0].kind).toBe('comparison');
    expect(facts[1].kind).toBe('trend');
    const tables = executeFacts(facts, event_sequences, selected_stats);
    const charts = translateCharts(tables);
    expect(charts[0].kind).toBe('bar');
    expect(charts[1].kind).toBe('line');
  });
});

describe('process 3 tools', () => {
  it('builds the game flow and event detail', () => {
    const flow = translateGameflow(game.events);
    expect(flow.at(-1)!.margin).toBe(game.metadata.finalScore.home - game.metadata.finalScore.away);
    const d = extractEventDetail(flow[10].eventId, game.events, null);
    expect(d.event.id).toBe(flow[10].eventId);
  });
});
