// tool_4: extract (selected data), match (aligned clips), select (story template), compose (episode outlines + event sequences)
import type {
  AlignedClip, BoxScoreRow, ClipTime, Entities, EpisodeOutline, EventType, GameData, GameEvent, StatKey, StoryTemplate, Task, TemplateSlot, Topic, VideoClip,
} from '../../shared/types.ts';

export const MEASURE_EVENTS: Record<StatKey, EventType[]> = {
  PTS: ['two_made', 'three_made', 'ft_made'],
  REB: ['rebound'], AST: ['assist'], STL: ['steal'], BLK: ['block'],
  TPM: ['three_made', 'three_missed'], FGM: ['two_made', 'three_made', 'two_missed', 'three_missed'],
  FTM: ['ft_made', 'ft_missed'], TOV: ['turnover'],
};

/** Value of one event for a measure (used for cumulative charts). */
export function eventValue(e: GameEvent, m: StatKey): number {
  switch (m) {
    case 'PTS': return e.points;
    case 'TPM': return e.type === 'three_made' ? 1 : 0;
    case 'FGM': return e.type === 'two_made' || e.type === 'three_made' ? 1 : 0;
    case 'FTM': return e.type === 'ft_made' ? 1 : 0;
    default: return MEASURE_EVENTS[m].includes(e.type) ? 1 : 0;
  }
}

export const teamRow = (rows: BoxScoreRow[], abbr: string): BoxScoreRow => {
  const r = rows.filter((x) => x.team === abbr);
  const sum = (k: keyof BoxScoreRow) => r.reduce((a, x) => a + (x[k] as number), 0);
  return { player: abbr, team: abbr, MIN: sum('MIN'), PTS: sum('PTS'), REB: sum('REB'), AST: sum('AST'), STL: sum('STL'), BLK: sum('BLK'),
    FGM: sum('FGM'), FGA: sum('FGA'), TPM: sum('TPM'), TPA: sum('TPA'), FTM: sum('FTM'), FTA: sum('FTA'), TOV: sum('TOV'), PF: sum('PF') };
};

/** tool_4 extract: box_scores_1 + events_1 + entities_1 + topic/task -> selected_stats_1 + selected_events_1 */
export function extractData(game: GameData, entities: Entities, topic: Topic): { selected_stats: BoxScoreRow[]; selected_events: GameEvent[] } {
  const focus = game.box_scores.filter((b) => entities.players.includes(b.player) || (entities.teams.includes(b.team) && !entities.players.length));
  // Context rows: the game's leading performers in the insight's measure, so comparisons have something to compare against.
  const m = entities.stats[0];
  const context = [...game.box_scores].sort((a, b) => b[m] - a[m]).filter((b) => !focus.includes(b)).slice(0, 3);
  const selected_stats = [...focus, ...context, ...entities.teams.map((t) => teamRow(game.box_scores, t))];
  const types = new Set(entities.stats.flatMap((s) => MEASURE_EVENTS[s]));
  if (topic === 'momentum' || topic === 'clutch') MEASURE_EVENTS.PTS.forEach((t) => types.add(t));
  const inPeriod = (e: GameEvent) => !entities.periods.length || entities.periods.includes(e.period);
  const bySubject = (e: GameEvent) => entities.players.includes(e.player) || entities.teams.includes(e.team) || topic === 'momentum';
  const selected_events = game.events.filter((e) => inPeriod(e) && bySubject(e) && types.has(e.type));
  return { selected_stats, selected_events };
}

/** tool_3 extract lives in tool3_clips.ts; tool_4 match: clip_times_1* + video_clips_1* -> aligned_clips_1* */
export function matchClips(clipTimes: ClipTime[], clips: VideoClip[]): AlignedClip[] {
  return clipTimes.map((ct, i) => {
    const src = clips.find((c) => c.period === ct.period) ?? clips[0];
    return {
      id: `clip${i + 1}`, sourceClipId: src.id,
      videoStart: Math.max(src.videoStart, ct.videoStart), videoEnd: Math.min(src.videoEnd, ct.videoEnd), eventIds: ct.eventIds,
    };
  });
}

const SLOTS: Record<Task, TemplateSlot[]> = {
  trend: [
    { role: 'Setup', goal: 'how it started', window: 'early', chart: 'number' },
    { role: 'Build-up', goal: 'how the measure grew', window: 'middle', chart: 'line' },
    { role: 'Peak', goal: 'the strongest stretch', window: 'peak', chart: 'line' },
    { role: 'Outcome', goal: 'where it ended up compared to others', window: 'all', chart: 'bar' },
  ],
  comparison: [
    { role: 'Introduction', goal: 'introduce the subjects being compared', window: 'all', chart: 'number' },
    { role: 'Head to head', goal: 'compare them early on', window: 'early', chart: 'bar' },
    { role: 'Turning point', goal: 'where the gap opened', window: 'peak', chart: 'bar' },
    { role: 'Verdict', goal: 'final comparison', window: 'all', chart: 'bar' },
  ],
  distribution: [
    { role: 'Overview', goal: 'how the measure is split', window: 'all', chart: 'pie' },
    { role: 'Breakdown', goal: 'who contributed in the middle stretch', window: 'middle', chart: 'bar' },
    { role: 'Key moment', goal: 'the most decisive play', window: 'peak', chart: 'number' },
    { role: 'Outcome', goal: 'final totals', window: 'all', chart: 'bar' },
  ],
  extreme: [
    { role: 'Context', goal: 'the situation before the standout', window: 'early', chart: 'number' },
    { role: 'Run-up', goal: 'the stretch leading to it', window: 'middle', chart: 'line' },
    { role: 'Record moment', goal: 'the extreme value itself', window: 'peak', chart: 'line' },
    { role: 'Ranking', goal: 'how it ranks against everyone else', window: 'all', chart: 'bar' },
  ],
  value: [
    { role: 'Context', goal: 'set the scene', window: 'early', chart: 'number' },
    { role: 'Highlight', goal: 'the notable number', window: 'peak', chart: 'number' },
    { role: 'Outcome', goal: 'the final total in context', window: 'all', chart: 'bar' },
  ],
};

const TOPIC_NAMES: Record<Topic, string> = {
  player_performance: 'Star turn', team_performance: 'Team story', momentum: 'Momentum swing', matchup: 'Head-to-head', clutch: 'Crunch time',
};

/** tool_4 select: topic_1 + task_1 -> story_template_1 (fixed template library) */
export function selectTemplate(topic: Topic, task: Task): StoryTemplate {
  let slots = SLOTS[task];
  if (topic === 'clutch') slots = slots.map((s) => (s.window === 'early' ? { ...s, window: 'middle' } : s.window === 'middle' ? { ...s, window: 'late' } : s));
  return { id: `${topic}.${task}`, name: `${TOPIC_NAMES[topic]} — ${task}`, slots };
}

/** tool_4 compose: story_template_1 + selected data + aligned clips -> episode_outlines_1* + event_sequences_1* */
export function composeOutlines(
  template: StoryTemplate, selectedEvents: GameEvent[], entities: Entities, clips: AlignedClip[], allEvents: GameEvent[],
): { episode_outlines: EpisodeOutline[]; event_sequences: GameEvent[][] } {
  const evs = selectedEvents.length ? selectedEvents : allEvents;
  const start = entities.periods.length ? (Math.min(...entities.periods) - 1) * 720 : 0;
  const end = entities.periods.length ? Math.max(...entities.periods) * 720 : 2880;
  const span = end - start;
  const subjects = [...entities.players, ...entities.teams];
  const measure = entities.stats[0];

  const windowRange = (w: TemplateSlot['window']): [number, number] => {
    if (w === 'early') return [start, start + span / 3];
    if (w === 'middle') return [start + span / 3, start + (2 * span) / 3];
    if (w === 'late') return [start + (2 * span) / 3, end];
    if (w === 'peak') {
      const width = span / 4;
      let best: [number, number] = [start, start + width];
      let bestVal = -1;
      for (let s = start; s + width <= end; s += 30) {
        const v = evs.filter((e) => e.gameSec >= s && e.gameSec < s + width).reduce((a, e) => a + Math.max(1, eventValue(e, measure)), 0);
        if (v > bestVal) { bestVal = v; best = [s, s + width]; }
      }
      return best;
    }
    return [start, end];
  };

  const episode_outlines: EpisodeOutline[] = [];
  const event_sequences: GameEvent[][] = [];
  template.slots.forEach((slot, index) => {
    let range = windowRange(slot.window);
    let seq = evs.filter((e) => e.gameSec >= range[0] && e.gameSec <= range[1]);
    if (!seq.length) { range = [start, end]; seq = evs; }
    const ids = new Set(seq.map((e) => e.id));
    const clip = [...clips].sort((a, b) => b.eventIds.filter((i) => ids.has(i)).length - a.eventIds.filter((i) => ids.has(i)).length)[0];
    episode_outlines.push({
      index, role: slot.role, goal: slot.goal, chart: slot.chart, subjects, measures: entities.stats,
      clipId: clip?.id ?? '', gameSecRange: [Math.round(range[0]), Math.round(range[1])],
    });
    event_sequences.push(seq);
  });
  return { episode_outlines, event_sequences };
}
