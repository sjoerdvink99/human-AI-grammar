// tool_4 — data retrieval, event-video alignment and narrative-template module.
//   [tool_4 extract]  retrieveEvidence: (box_scores)+(events)+(entities)+(topic)+(task) -> (selected_stats)+(selected_events)
//   [tool_4 match]    alignClips:       (video_clips)*+(clip_times)*+(selected_events) -> (aligned_clips)*
//   [tool_4 select]   see templates.ts
//   [tool_4 compose]  composeOutline:   evidence + (story_template) -> (episode_outlines)* + (event_sequences)*
import type { AlignedClip, BoxScoreRow, ClipTime, Entities, EpisodeOutline, GameEvent, GameMetadata, StoryTemplate, Task, Topic, VideoClip } from '../../shared/types.ts';

export const GAME_END = (events: GameEvent[]) => Math.max(...events.map((e) => e.elapsed));
const REG_END = 2880;
export const isScoring = (e: GameEvent) => e.points > 0;

export function fmtTime(elapsed: number): string {
  // a moment exactly on a period boundary belongs to the end of the earlier period
  if (elapsed > 0 && (elapsed <= REG_END ? elapsed % 720 === 0 : (elapsed - REG_END) % 300 === 0)) elapsed -= 0.001;
  const p = elapsed < REG_END ? Math.floor(elapsed / 720) + 1 : 5 + Math.floor((elapsed - REG_END) / 300);
  const base = p <= 4 ? (p - 1) * 720 : REG_END + (p - 5) * 300;
  const len = p <= 4 ? 720 : 300;
  const rem = Math.max(0, Math.round(len - (elapsed - base)));
  const label = p <= 4 ? `Q${p}` : `OT${p - 4}`;
  return `${label} ${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`;
}

export function retrieveEvidence(box: BoxScoreRow[], events: GameEvent[], entities: Entities, topic: Topic, _task: Task, meta: GameMetadata) {
  const players = box.filter((b) => b.kind === 'player');
  const playerIds = new Set(entities.players.map((p) => p.id));
  const teamCodes = new Set([...entities.teams.map((t) => t.tricode)]);
  let statPlayers: BoxScoreRow[];
  if (playerIds.size) statPlayers = players.filter((p) => playerIds.has(p.id));
  else {
    const teams = teamCodes.size ? [...teamCodes] : [meta.home.tricode, meta.away.tricode];
    statPlayers = teams.flatMap((t) => players.filter((p) => p.team === t).sort((a, b) => b.PTS - a.PTS).slice(0, 3));
  }
  // always carry team rows and, for comparison, the top scorer of each team
  const leaders = [meta.home.tricode, meta.away.tricode].map((t) => players.filter((p) => p.team === t).sort((a, b) => b.PTS - a.PTS)[0]);
  const ids = new Set(statPlayers.map((p) => p.id));
  for (const l of leaders) if (l && !ids.has(l.id)) { statPlayers.push(l); ids.add(l.id); }
  const selected_stats = [...statPlayers, ...box.filter((b) => b.kind === 'team')];

  const markers = (e: GameEvent) => e.type === 'period_start' || e.type === 'period_end';
  let selected_events: GameEvent[];
  if (topic === 'player_performance' && playerIds.size) {
    selected_events = events.filter((e) => markers(e) || playerIds.has(e.playerId ?? '') || playerIds.has(e.assistId ?? ''));
  } else if (topic === 'clutch_moment') {
    const end = GAME_END(events);
    selected_events = events.filter((e) => markers(e) || isScoring(e) || e.elapsed >= Math.min(REG_END, end) - 300);
  } else {
    selected_events = events.filter((e) => markers(e) || isScoring(e) || ['turnover', 'steal', 'block', 'timeout', 'rebound'].includes(e.type) || playerIds.has(e.playerId ?? ''));
  }
  return { selected_stats, selected_events };
}

/** Match each OCR-timed clip to the selected event at the same game time (and score, when read). */
export function alignClips(clips: VideoClip[], clipTimes: ClipTime[], selectedEvents: GameEvent[], meta: GameMetadata): AlignedClip[] {
  const out: AlignedClip[] = [];
  for (const ct of clipTimes) {
    if (ct.elapsed == null || ct.period == null) continue;
    const clip = clips.find((c) => c.clipId === ct.clipId)!;
    const candidates = selectedEvents
      .filter((e) => e.period === ct.period && Math.abs(e.elapsed - ct.elapsed!) <= 2 && !['period_start', 'period_end'].includes(e.type))
      .map((e) => {
        let score = Math.abs(e.elapsed - ct.elapsed!);
        if (ct.scoreA != null && ct.scoreB != null && (ct.scoreA !== e.scoreAway || ct.scoreB !== e.scoreHome)) score += 5;
        if (caption(clip).includes((e.playerName ?? '').toLowerCase()) && e.playerName) score -= 1;
        return { e, score };
      })
      .sort((a, b) => a.score - b.score);
    const best = candidates[0];
    if (!best || best.score >= 5) continue;
    out.push({ ...clip, eventId: best.e.id, period: best.e.period, clock: best.e.clock, elapsed: best.e.elapsed, eventDescription: best.e.description });
  }
  void meta;
  return out;
}
const caption = (c: VideoClip) => c.caption.toLowerCase();

interface Window { start: number; end: number; teamLeader?: string; label?: string }

function overlaps(a: Window, used: Window[]) {
  return used.some((u) => Math.min(a.end, u.end) - Math.max(a.start, u.start) > 30);
}

function findRuns(scoring: GameEvent[], meta: GameMetadata): (Window & { net: number })[] {
  const out: (Window & { net: number })[] = [];
  for (let i = 0; i < scoring.length; i++) {
    let h = 0, a = 0;
    for (let j = i; j < scoring.length && scoring[j].elapsed - scoring[i].elapsed <= 540; j++) {
      if (scoring[j].team === meta.home.tricode) h += scoring[j].points; else a += scoring[j].points;
      const net = Math.abs(h - a);
      if (net >= 6) out.push({ start: Math.max(0, scoring[i].elapsed - 20), end: scoring[j].elapsed, net, teamLeader: h > a ? meta.home.tricode : meta.away.tricode, label: `${Math.max(h, a)}-${Math.min(h, a)} run` });
    }
  }
  return out.sort((x, y) => y.net - x.net || (x.end - x.start) - (y.end - y.start));
}

function playerStretches(events: GameEvent[], pid: string): (Window & { pts: number })[] {
  const sc = events.filter((e) => e.playerId === pid && isScoring(e));
  const out: (Window & { pts: number })[] = [];
  for (let i = 0; i < sc.length; i++) {
    let pts = 0;
    for (let j = i; j < sc.length && sc[j].elapsed - sc[i].elapsed <= 420; j++) {
      pts += sc[j].points;
      out.push({ start: Math.max(0, sc[i].elapsed - 20), end: sc[j].elapsed + 5, pts });
    }
  }
  return out.sort((x, y) => y.pts - x.pts || (x.end - x.start) - (y.end - y.start));
}

export function composeOutline(
  template: StoryTemplate,
  selected_stats: BoxScoreRow[],
  selected_events: GameEvent[],
  aligned_clips: AlignedClip[],
  meta: GameMetadata,
  entities: Entities,
): { episode_outlines: EpisodeOutline[]; event_sequences: GameEvent[][] } {
  const end = GAME_END(selected_events);
  const regEnd = Math.min(end, REG_END);
  const scoring = selected_events.filter(isScoring);
  const used: Window[] = [];
  const windows: { slotIdx: number; w: Window }[] = [];
  const focusPlayer = entities.players[0]?.id ?? selected_stats.filter((s) => s.kind === 'player').sort((a, b) => b.PTS - a.PTS)[0]?.id;
  const marginAt = (t: number) => {
    const e = [...selected_events].reverse().find((x) => x.elapsed <= t);
    return e ? e.scoreHome - e.scoreAway : 0;
  };
  template.slots.forEach((slot, slotIdx) => {
    let w: Window | null = null;
    switch (slot.rule) {
      case 'whole_game':
        w = { start: 0, end };
        break;
      case 'opening':
        w = { start: 0, end: 720 };
        break;
      case 'closing':
        w = { start: Math.max(0, regEnd - 300), end };
        break;
      case 'quarter': {
        const qs = meta.periods
          .filter((p) => p.period <= 4)
          .map((p) => ({ start: (p.period - 1) * 720, end: p.period * 720, swing: Math.abs(p.home - p.away), label: `Q${p.period}`, teamLeader: p.home >= p.away ? meta.home.tricode : meta.away.tricode }))
          .sort((a, b) => b.swing - a.swing);
        w = qs.find((q) => !overlaps(q, used.filter((u) => u.end - u.start < end))) ?? null;
        break;
      }
      case 'run':
        w = findRuns(scoring, meta).find((r) => !overlaps(r, used.filter((u) => u.end - u.start < end))) ?? null;
        break;
      case 'player_stretch':
        w = focusPlayer ? playerStretches(selected_events, focusPlayer).find((r) => !overlaps(r, used.filter((u) => u.end - u.start < end))) ?? null : null;
        break;
      case 'peak': {
        let best = 0, bt = 0;
        for (const e of selected_events) {
          const m = Math.abs(e.scoreHome - e.scoreAway);
          if (m > best) { best = m; bt = e.elapsed; }
        }
        w = { start: Math.max(0, bt - 240), end: bt + 5, label: `largest lead (${best})` };
        if (overlaps(w, used.filter((u) => u.end - u.start < end))) w = null;
        break;
      }
    }
    if (w) { used.push(w); windows.push({ slotIdx, w }); }
  });
  // whole-game episodes stay first; the rest are told in game order
  windows.sort((a, b) => {
    const aw = a.w.end - a.w.start >= end, bw = b.w.end - b.w.start >= end;
    if (aw !== bw) return aw ? -1 : 1;
    return a.w.start - b.w.start || a.slotIdx - b.slotIdx;
  });
  const episode_outlines: EpisodeOutline[] = [];
  const event_sequences: GameEvent[][] = [];
  windows.forEach(({ slotIdx, w }, i) => {
    const slot = template.slots[slotIdx];
    const seq = selected_events.filter((e) => e.elapsed >= w.start && e.elapsed <= w.end);
    const hPts = seq.filter((e) => e.team === meta.home.tricode).reduce((a, e) => a + e.points, 0);
    const aPts = seq.filter((e) => e.team === meta.away.tricode).reduce((a, e) => a + e.points, 0);
    const leader = w.teamLeader ?? (hPts >= aPts ? meta.home.tricode : meta.away.tricode);
    const focusTeams = slot.focus === 'both_teams' ? [meta.home.tricode, meta.away.tricode] : slot.focus === 'leader' ? [leader] : entities.teams.map((t) => t.tricode);
    const focusPlayers =
      slot.focus === 'entity' && entities.players.length
        ? entities.players.map((p) => p.id)
        : (() => {
            const pts = new Map<string, number>();
            for (const e of seq) if (e.playerId && isScoring(e) && (slot.focus !== 'leader' || e.team === leader)) pts.set(e.playerId, (pts.get(e.playerId) ?? 0) + e.points);
            const top = [...pts.entries()].sort((a, b) => b[1] - a[1])[0];
            return top ? [top[0]] : [];
          })();
    const keyNumbers: EpisodeOutline['keyNumbers'] = {
      [`${meta.home.tricode}_points`]: hPts,
      [`${meta.away.tricode}_points`]: aPts,
      score_at_start: `${meta.away.tricode} ${awayAt(selected_events, w.start)} - ${meta.home.tricode} ${homeAt(selected_events, w.start)}`,
      score_at_end: `${meta.away.tricode} ${awayAt(selected_events, w.end)} - ${meta.home.tricode} ${homeAt(selected_events, w.end)}`,
      margin_change: marginAt(w.end) - marginAt(w.start),
    };
    if (w.label) keyNumbers.window = w.label;
    for (const pid of focusPlayers) {
      const name = selected_stats.find((s) => s.id === pid)?.name ?? pid;
      keyNumbers[`${name}_points_in_window`] = seq.filter((e) => e.playerId === pid).reduce((a, e) => a + e.points, 0);
    }
    const clipIds = aligned_clips.filter((c) => c.elapsed >= w.start && c.elapsed <= w.end && (!focusPlayers.length || seq.some((e) => e.id === c.eventId))).map((c) => c.clipId);
    episode_outlines.push({
      episodeId: `ep${i + 1}`,
      index: i,
      role: slot.role,
      startElapsed: w.start,
      endElapsed: w.end,
      span: w.end - w.start >= end ? 'Full game' : `${fmtTime(w.start)} – ${fmtTime(w.end)}`,
      focusPlayers,
      focusTeams,
      keyNumbers,
      clipIds,
    });
    event_sequences.push(seq);
  });
  return { episode_outlines, event_sequences };
}

const homeAt = (ev: GameEvent[], t: number) => [...ev].reverse().find((e) => e.elapsed <= t)?.scoreHome ?? 0;
const awayAt = (ev: GameEvent[], t: number) => [...ev].reverse().find((e) => e.elapsed <= t)?.scoreAway ?? 0;
