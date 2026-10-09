// tool_1 execute — NBA.com data retrieval client.
// (game_id) -> (box_scores) + (events) + (metadata) + (video_clips)*
// Tries the public NBA.com liveData CDN first; when it is unreachable (it returns 403 to many
// non-browser clients) it falls back to the bundled simulated games, which are labelled as such.
import fs from 'node:fs';
import path from 'node:path';
import type { BoxScoreRow, GameData, GameEvent, GameListing, GameMetadata, VideoClip, EventType } from '../../shared/types.ts';
import { listSimulatedGames, simulatedGame } from '../data/simulate.ts';
import { renderClipFrame } from './clipRenderer.ts';

export const CLIP_DIR = path.resolve('data/clips');
const NBA_CDN = 'https://cdn.nba.com/static/json/liveData';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
  Referer: 'https://www.nba.com/',
  Origin: 'https://www.nba.com',
  Accept: 'application/json',
};

const memo = new Map<string, GameData>();

export function listGames(): GameListing[] {
  return listSimulatedGames();
}

export async function collectGame(gameId: string): Promise<GameData> {
  if (memo.has(gameId)) return memo.get(gameId)!;
  let base: { box_scores: BoxScoreRow[]; events: GameEvent[]; metadata: GameMetadata } | null = null;
  if (/^\d{10}$/.test(gameId)) {
    base = await fetchNba(gameId); // throws with a readable message when unavailable
  } else {
    base = simulatedGame(gameId);
    if (!base) throw new Error(`Unknown game id ${gameId}`);
  }
  const video_clips = buildHighlightClips(base.events, base.metadata);
  const data: GameData = { ...base, video_clips };
  memo.set(gameId, data);
  return data;
}

/** Highlight reel: the plays a broadcaster would clip (3s, dunks, and-ones, blocks, steals, late go-ahead buckets). */
function buildHighlightClips(events: GameEvent[], meta: GameMetadata): VideoClip[] {
  const dir = path.join(CLIP_DIR, meta.gameId);
  fs.mkdirSync(dir, { recursive: true });
  const score = (e: GameEvent) => {
    if (e.type === 'shot_made' && /dunk/i.test(e.description)) return 3;
    if (e.type === 'shot_made' && e.shotValue === 3) return 2.5;
    if (e.type === 'block') return 2.2;
    if (e.type === 'steal') return 1.5;
    if (e.type === 'free_throw_made' && /and-one/.test(e.description)) return 2;
    if (e.type === 'shot_made' && e.elapsed > 2580) return 2.4;
    if (e.type === 'shot_made') return 0.4;
    return 0;
  };
  const picked = events.filter((e) => score(e) >= 1.5).slice(0);
  // keep at most 48, evenly by importance
  picked.sort((a, b) => score(b) - score(a) || a.id - b.id);
  const chosen = picked.slice(0, 48).sort((a, b) => a.id - b.id);
  return chosen.map((e, i) => {
    const clipId = `clip${String(i + 1).padStart(2, '0')}`;
    const file = path.join(dir, `${clipId}.png`);
    const caption = e.description.replace(/\s*\(\d+ PTS\)/, '').replace(/\s*\([^)]*AST\)/, '');
    if (!fs.existsSync(file)) fs.writeFileSync(file, renderClipFrame(e, meta, caption));
    return { clipId, url: `/clips/${meta.gameId}/${clipId}.png`, caption };
  });
}

// ---------- NBA.com liveData mapping ----------
const isoClock = (c: string) => {
  const m = /PT(\d+)M([\d.]+)S/.exec(c ?? '');
  if (!m) return { clock: '00:00', sec: 0 };
  const sec = +m[1] * 60 + Math.floor(+m[2]);
  return { clock: `${m[1].padStart(2, '0')}:${String(Math.floor(+m[2])).padStart(2, '0')}`, sec };
};

async function getJson(url: string) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`NBA.com returned HTTP ${res.status} for ${url}`);
  return res.json() as Promise<any>;
}

async function fetchNba(gameId: string) {
  let box: any, pbp: any;
  try {
    [box, pbp] = await Promise.all([
      getJson(`${NBA_CDN}/boxscore/boxscore_${gameId}.json`),
      getJson(`${NBA_CDN}/playbyplay/playbyplay_${gameId}.json`),
    ]);
  } catch (err) {
    throw new Error(`NBA.com data is not reachable from this server (${(err as Error).message}). Choose one of the bundled simulated games instead.`);
  }
  const g = box.game;
  const team = (t: any) => ({ tricode: t.teamTricode, name: t.teamName, city: t.teamCity, color: t.teamTricode === g.homeTeam.teamTricode ? '#1d4e89' : '#8a3b12' });
  const rows: BoxScoreRow[] = [];
  for (const t of [g.homeTeam, g.awayTeam]) {
    for (const p of t.players ?? []) {
      const s = p.statistics ?? {};
      if (!s.minutes || s.minutes === 'PT00M00.00S') continue;
      rows.push({ kind: 'player', id: String(p.personId), name: p.name, team: t.teamTricode, starter: p.starter === '1', MIN: Math.round(isoClock(s.minutes).sec / 60), PTS: s.points, REB: s.reboundsTotal, AST: s.assists, STL: s.steals, BLK: s.blocks, TOV: s.turnovers, FGM: s.fieldGoalsMade, FGA: s.fieldGoalsAttempted, FG3M: s.threePointersMade, FG3A: s.threePointersAttempted, FTM: s.freeThrowsMade, FTA: s.freeThrowsAttempted, PF: s.foulsPersonal, PLUS_MINUS: s.plusMinusPoints });
    }
    const s = t.statistics ?? {};
    rows.push({ kind: 'team', id: t.teamTricode, name: `${t.teamCity} ${t.teamName}`, team: t.teamTricode, isHome: t === g.homeTeam, MIN: 240, PTS: s.points, REB: s.reboundsTotal, AST: s.assists, STL: s.steals, BLK: s.blocks, TOV: s.turnovers, FGM: s.fieldGoalsMade, FGA: s.fieldGoalsAttempted, FG3M: s.threePointersMade, FG3A: s.threePointersAttempted, FTM: s.freeThrowsMade, FTA: s.freeThrowsAttempted, PF: s.foulsPersonal, PLUS_MINUS: t === g.homeTeam ? g.homeTeam.score - g.awayTeam.score : g.awayTeam.score - g.homeTeam.score });
  }
  const events: GameEvent[] = [];
  let prevH = 0, prevA = 0;
  for (const a of pbp.game.actions ?? []) {
    const { clock, sec } = isoClock(a.clock);
    const len = a.period <= 4 ? 720 : 300;
    const base = a.period <= 4 ? (a.period - 1) * 720 : 2880 + (a.period - 5) * 300;
    const made = a.shotResult === 'Made';
    let type: EventType | null = null;
    if (a.actionType === '2pt' || a.actionType === '3pt') type = made ? 'shot_made' : 'shot_missed';
    else if (a.actionType === 'freethrow') type = made ? 'free_throw_made' : 'free_throw_missed';
    else if (['rebound', 'turnover', 'steal', 'block', 'foul', 'timeout'].includes(a.actionType)) type = a.actionType;
    else if (a.actionType === 'period') type = a.subType === 'start' ? 'period_start' : 'period_end';
    if (!type) continue;
    const sh = +a.scoreHome || prevH, sa = +a.scoreAway || prevA;
    const points = Math.max(0, sh - prevH) + Math.max(0, sa - prevA);
    prevH = sh; prevA = sa;
    events.push({ id: a.actionNumber, period: a.period, clock, elapsed: base + len - sec, team: a.teamTricode ?? null, playerId: a.personId ? String(a.personId) : null, playerName: a.playerName ?? null, assistId: a.assistPersonId ? String(a.assistPersonId) : null, assistName: a.assistPlayerNameInitial ?? null, type, shotValue: a.actionType === '3pt' ? 3 : a.actionType === '2pt' ? 2 : a.actionType === 'freethrow' ? 1 : undefined, points: type.endsWith('made') ? points : 0, description: a.description ?? '', scoreHome: sh, scoreAway: sa });
  }
  const periods = (g.homeTeam.periods ?? []).map((p: any, i: number) => ({ period: p.period, home: p.score, away: g.awayTeam.periods[i]?.score ?? 0 }));
  const metadata: GameMetadata = { gameId, date: (g.gameTimeUTC ?? '').slice(0, 10), arena: g.arena?.arenaName ?? '', home: team(g.homeTeam), away: team(g.awayTeam), finalHome: g.homeTeam.score, finalAway: g.awayTeam.score, periods, source: 'nba.com' };
  return { box_scores: rows, events, metadata };
}
