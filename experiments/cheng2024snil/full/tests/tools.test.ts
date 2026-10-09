import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulatedGame } from '../server/data/simulate.ts';
import { parseScorebug } from '../server/tools/tool3_ocr.ts';
import { resolveEntities } from '../server/model/model1_ner.ts';
import { decomposeInsight } from '../server/tools/tool2_openie.ts';
import { alignClips, composeOutline, fmtTime, retrieveEvidence } from '../server/tools/tool4_story.ts';
import { selectTemplate } from '../server/tools/templates.ts';
import { buildChartTable, deriveDataFact } from '../server/tools/tool5_facts.ts';
import { renderChart } from '../server/tools/tool5_charts.ts';
import { buildGameflow, eventDetail } from '../shared/gameflow.ts';
import { CHART_TYPES } from '../shared/types.ts';

const g = simulatedGame('SIM0000001')!;
const insight = 'Darius Kell carried the Mariners back while Solberg cooled off';
const entities = resolveEntities(
  [
    { text: 'Darius Kell', type: 'PLAYER', canonical: 'Darius Kell' },
    { text: 'Mariners', type: 'TEAM', canonical: 'Harbor City Mariners' },
    { text: 'Solberg', type: 'PLAYER', canonical: '' },
    { text: 'LeBron', type: 'PLAYER', canonical: '' }, // not in the insight -> dropped
  ],
  insight,
  g.box_scores,
  g.metadata,
);

test('simulated games are consistent', () => {
  const last = g.events[g.events.length - 1];
  assert.equal(last.scoreHome, g.metadata.finalHome);
  const homeRow = g.box_scores.find((b) => b.kind === 'team' && b.isHome)!;
  assert.equal(homeRow.PTS, g.metadata.finalHome);
});

test('tool_3 scorebug parsing, including OCR confusions', () => {
  assert.deepEqual(parseScorebug('RVL 18 HCM 10 Ql 06:02'), { period: 1, clock: '06:02', elapsed: 358, scoreA: 18, scoreB: 10 });
  assert.equal(parseScorebug('IBF 90 RVL 88 OT1 01:00').elapsed, 2880 + 240);
  assert.equal(parseScorebug('garbage').period, null);
});

test('model_1 output is validated against the roster and the insight', () => {
  assert.deepEqual(entities.players.map((p) => p.id), ['hcm1', 'rvl2']);
  assert.deepEqual(entities.teams.map((t) => t.tricode), ['HCM']);
});

test('tool_2 yields subject-relation-object triples', () => {
  const props = decomposeInsight(insight, entities);
  assert.ok(props.length >= 2);
  assert.equal(props[0].subject, 'Darius Kell');
  assert.equal(props[0].relation, 'carry');
});

test('tool_4 evidence, alignment and outline', () => {
  const { selected_stats, selected_events } = retrieveEvidence(g.box_scores, g.events, entities, 'player_performance', 'trend', g.metadata);
  assert.ok(selected_stats.some((s) => s.id === 'hcm1'));
  assert.ok(selected_events.every((e) => ['period_start', 'period_end'].includes(e.type) || e.playerId === 'hcm1' || e.playerId === 'rvl2' || e.assistId === 'hcm1' || e.assistId === 'rvl2'));
  // perfect OCR of a clip lines it up with its event
  const ev = selected_events.find((e) => e.type === 'shot_made')!;
  const aligned = alignClips([{ clipId: 'c1', url: '', caption: ev.description }], [{ clipId: 'c1', rawText: '', period: ev.period, clock: ev.clock, elapsed: ev.elapsed, scoreA: ev.scoreAway, scoreB: ev.scoreHome, confidence: 90 }], selected_events, g.metadata);
  assert.equal(aligned[0]?.eventId, ev.id);
  const template = selectTemplate('player_performance', 'trend', true);
  const { episode_outlines, event_sequences } = composeOutline(template, selected_stats, selected_events, aligned, g.metadata, entities);
  assert.ok(episode_outlines.length >= 3);
  assert.equal(episode_outlines.length, event_sequences.length);
  assert.equal(episode_outlines[0].span, 'Full game');
});

test('fmtTime handles period boundaries', () => {
  assert.equal(fmtTime(0), 'Q1 12:00');
  assert.equal(fmtTime(2880), 'Q4 00:00');
});

test('tool_5 facts follow the description; tables and charts render for every chart type', () => {
  const { selected_stats, selected_events } = retrieveEvidence(g.box_scores, g.events, entities, 'player_performance', 'trend', g.metadata);
  const { episode_outlines, event_sequences } = composeOutline(selectTemplate('player_performance', 'trend', true), selected_stats, selected_events, [], g.metadata, entities);
  const fact = deriveDataFact('Darius Kell grabbed more rebounds than Andre Solberg.', episode_outlines[0], event_sequences[0], selected_stats);
  assert.equal(fact.measure, 'REB');
  assert.deepEqual(fact.subjects, ['hcm1', 'rvl2']);
  assert.equal(fact.type, 'difference');
  const kell = selected_stats.find((s) => s.id === 'hcm1')!;
  assert.equal(fact.value, `${kell.REB} vs ${selected_stats.find((s) => s.id === 'rvl2')!.REB}`);
  const share = deriveDataFact("Kell accounted for a huge share of the team's points.", episode_outlines[0], event_sequences[0], selected_stats);
  assert.equal(share.type, 'proportion');
  for (const ct of CHART_TYPES) {
    const t = buildChartTable(fact, event_sequences[1], selected_stats, ct);
    assert.equal(t.chartType, ct);
    assert.match(renderChart(t), /^<svg/);
  }
  // margin of a player follows the player's team (HCM is home in this game)
  const m = deriveDataFact('Kell erased the deficit.', episode_outlines[0], event_sequences[0], selected_stats);
  assert.equal(m.measure, 'SCORE_MARGIN');
  assert.match(m.caption, new RegExp(`${g.metadata.finalHome - g.metadata.finalAway >= 0 ? '\\+' : '-'}`));
});

test('process 3 gameflow and event detail', () => {
  const gf = buildGameflow(g.events, null);
  assert.equal(gf.points.length, g.events.length);
  const ev = g.events.find((e) => e.points > 0)!;
  const d = eventDetail(g.events, ev.id, g.metadata)!;
  assert.equal(d.event.id, ev.id);
  assert.match(d.scoreline, /RVL \d+ – HCM \d+/);
});
