// tool_1 execute: game_id_1 -> box_scores_1 + events_1 + metadata_1 + video_clips_1*
// No real game feed is available, so games are simulated deterministically from a seed.
import type { BoxScoreRow, EventType, GameData, GameEvent, GameSummary, Team, VideoClip } from '../../shared/types.ts';

interface PlayerProfile { name: string; usage: number; threeRate: number; twoPct: number; threePct: number; reb: number; pass: number; def: number }
interface TeamProfile extends Omit<Team, 'roster'> { players: PlayerProfile[] }

const p = (name: string, usage: number, threeRate: number, twoPct: number, threePct: number, reb: number, pass: number, def: number): PlayerProfile =>
  ({ name, usage, threeRate, twoPct, threePct, reb, pass, def });

const TEAMS: Record<string, TeamProfile> = {
  HER: { abbr: 'HER', name: 'Harbor City Herons', color: '#1f6feb', players: [
    p('Marcus Vell', 0.3, 0.55, 0.52, 0.41, 0.6, 0.9, 0.5), p('Andre Kosti', 0.2, 0.3, 0.55, 0.35, 0.7, 0.4, 0.6),
    p('Theo Ruiz', 0.18, 0.4, 0.5, 0.37, 0.5, 0.6, 0.7), p('Dion Barre', 0.17, 0.05, 0.6, 0.2, 1.3, 0.3, 0.9),
    p('Sam Oduya', 0.15, 0.45, 0.48, 0.36, 0.6, 0.5, 0.5) ] },
  COY: { abbr: 'COY', name: 'Mesa Ridge Coyotes', color: '#d1495b', players: [
    p('Jalen Price', 0.28, 0.35, 0.54, 0.36, 0.6, 0.7, 0.6), p('Nikola Haan', 0.24, 0.15, 0.58, 0.33, 1.4, 0.8, 0.8),
    p('Rico Castell', 0.18, 0.6, 0.47, 0.39, 0.4, 0.5, 0.5), p('Eli Tran', 0.16, 0.4, 0.5, 0.35, 0.5, 0.6, 0.7),
    p('Kofi Mensah', 0.14, 0.1, 0.56, 0.25, 1.0, 0.3, 0.8) ] },
  LYN: { abbr: 'LYN', name: 'Northgate Lynx', color: '#2a9d8f', players: [
    p('Owen Strand', 0.3, 0.5, 0.5, 0.38, 0.5, 0.8, 0.6), p('Bastien Lomé', 0.22, 0.2, 0.57, 0.3, 1.2, 0.5, 0.9),
    p('Zeke Harlan', 0.18, 0.55, 0.46, 0.4, 0.5, 0.4, 0.5), p('Ty Moreau', 0.16, 0.3, 0.52, 0.34, 0.7, 0.7, 0.6),
    p('Grady Fenn', 0.14, 0.05, 0.6, 0.2, 1.2, 0.3, 0.8) ] },
  COM: { abbr: 'COM', name: 'Bayside Comets', color: '#e9a23b', players: [
    p('Luca Brandt', 0.29, 0.45, 0.53, 0.39, 0.6, 0.6, 0.5), p('Isaiah Cole', 0.23, 0.25, 0.55, 0.33, 0.9, 0.9, 0.7),
    p('Mateo Silva', 0.18, 0.5, 0.48, 0.37, 0.5, 0.5, 0.6), p('Remy Okafor', 0.16, 0.05, 0.62, 0.2, 1.3, 0.3, 0.9),
    p('Pax Holloway', 0.14, 0.5, 0.47, 0.36, 0.5, 0.4, 0.6) ] },
};

interface GameDef extends GameSummary { home: string; away: string; seed: number; hot: { player: string; period: number } }

const GAMES: GameDef[] = [
  { id: 'g1', label: 'Herons vs Coyotes', date: '2026-11-14', home: 'HER', away: 'COY', seed: 11, hot: { player: 'Marcus Vell', period: 4 } },
  { id: 'g2', label: 'Lynx vs Comets', date: '2026-11-18', home: 'LYN', away: 'COM', seed: 23, hot: { player: 'Luca Brandt', period: 3 } },
  { id: 'g3', label: 'Coyotes vs Lynx', date: '2026-11-22', home: 'COY', away: 'LYN', seed: 37, hot: { player: 'Nikola Haan', period: 2 } },
];

export const listGames = (): GameSummary[] => GAMES.map(({ id, label, date }) => ({ id, label, date }));

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const cache = new Map<string, GameData>();

export function loadGame(gameId: string): GameData {
  const cached = cache.get(gameId);
  if (cached) return cached;
  const def = GAMES.find((g) => g.id === gameId);
  if (!def) throw new Error(`Unknown game_id: ${gameId}`);
  const data = simulate(def);
  cache.set(gameId, data);
  return data;
}

const VIDEO_PER_EVENT = 4; // seconds of synthetic broadcast per event
const PERIOD_SEC = 720;

function simulate(def: GameDef): GameData {
  const r = rng(def.seed);
  const home = TEAMS[def.home];
  const away = TEAMS[def.away];
  const events: GameEvent[] = [];
  const score = { [home.abbr]: 0, [away.abbr]: 0 } as Record<string, number>;
  const periodScores = { home: [0, 0, 0, 0], away: [0, 0, 0, 0] };

  const pick = <T,>(items: T[], w: (t: T) => number): T => {
    const total = items.reduce((a, t) => a + w(t), 0);
    let x = r() * total;
    for (const t of items) { x -= w(t); if (x <= 0) return t; }
    return items[items.length - 1];
  };
  const fmtClock = (rem: number) => `${Math.floor(rem / 60)}:${String(Math.floor(rem % 60)).padStart(2, '0')}`;

  const push = (period: number, gameSec: number, team: TeamProfile, player: string, type: EventType, points: number, description: string, x: number, y: number) => {
    score[team.abbr] += points;
    if (points) {
      if (team === home) periodScores.home[period - 1] += points; else periodScores.away[period - 1] += points;
    }
    events.push({
      id: events.length, period, clock: fmtClock((period * PERIOD_SEC) - gameSec), gameSec, team: team.abbr, player, type, points,
      homeScore: score[home.abbr], awayScore: score[away.abbr], description,
      videoSec: events.length * VIDEO_PER_EVENT + 2, x, y,
    });
  };

  let offense = r() < 0.5 ? home : away;
  for (let period = 1; period <= 4; period++) {
    let t = (period - 1) * PERIOD_SEC;
    const end = period * PERIOD_SEC;
    while (true) {
      t += 10 + Math.floor(r() * 12);
      if (t >= end) break;
      const defense = offense === home ? away : home;
      let keep = false;
      const isHot = (pl: PlayerProfile) => pl.name === def.hot.player && period === def.hot.period;
      const tovRoll = r();
      if (tovRoll < 0.12) {
        const pl = pick(offense.players, (x) => x.usage);
        push(period, t, offense, pl.name, 'turnover', 0, `${pl.name} turnover`, 0.3 + r() * 0.4, 0.4 + r() * 0.3);
        if (r() < 0.5) {
          const st = pick(defense.players, (x) => x.def);
          push(period, t, defense, st.name, 'steal', 0, `${st.name} steal`, 0.3 + r() * 0.4, 0.4 + r() * 0.3);
        }
      } else if (tovRoll < 0.22) {
        const fouler = pick(defense.players, (x) => x.def);
        const shooter = pick(offense.players, (x) => x.usage);
        push(period, t, defense, fouler.name, 'foul', 0, `Shooting foul on ${fouler.name}`, 0.5, 0.2);
        for (let k = 0; k < 2; k++) {
          const made = r() < 0.78;
          push(period, t, offense, shooter.name, made ? 'ft_made' : 'ft_missed', made ? 1 : 0, `${shooter.name} free throw ${k + 1} of 2 ${made ? 'good' : 'missed'}`, 0.5, 0.3);
        }
      } else {
        const sh = pick(offense.players, (x) => x.usage * (isHot(x) ? 3.5 : 1));
        const three = r() < Math.min(0.85, sh.threeRate * (isHot(sh) ? 1.4 : 1));
        const pct = (three ? sh.threePct : sh.twoPct) + (isHot(sh) ? 0.22 : 0);
        const made = r() < pct;
        const ang = r() * Math.PI;
        const dist = three ? 0.48 + r() * 0.08 : 0.08 + r() * 0.3;
        const x = 0.5 + Math.cos(ang) * dist * 0.95;
        const y = 0.08 + Math.sin(ang) * dist;
        if (made) {
          const pts = three ? 3 : 2;
          push(period, t, offense, sh.name, three ? 'three_made' : 'two_made', pts, `${sh.name} makes ${three ? '3-pt' : '2-pt'} shot`, x, y);
          if (r() < 0.6) {
            const others = offense.players.filter((o) => o !== sh);
            const as = pick(others, (o) => o.pass);
            push(period, t, offense, as.name, 'assist', 0, `Assist by ${as.name}`, x, y);
          }
        } else {
          if (!three && r() < 0.08) {
            const bl = pick(defense.players, (o) => o.def);
            push(period, t, defense, bl.name, 'block', 0, `${bl.name} blocks ${sh.name}`, x, y);
          }
          push(period, t, offense, sh.name, three ? 'three_missed' : 'two_missed', 0, `${sh.name} misses ${three ? '3-pt' : '2-pt'} shot`, x, y);
          const offReb = r() < 0.25;
          const team = offReb ? offense : defense;
          const rb = pick(team.players, (o) => o.reb);
          push(period, t, team, rb.name, 'rebound', 0, `${rb.name} ${offReb ? 'offensive' : 'defensive'} rebound`, 0.5 + (r() - 0.5) * 0.2, 0.15);
          keep = offReb;
        }
      }
      if (!keep) offense = defense;
    }
  }

  const box_scores: BoxScoreRow[] = [];
  for (const team of [home, away]) {
    for (const pl of team.players) {
      const ev = events.filter((e) => e.player === pl.name);
      const c = (...types: EventType[]) => ev.filter((e) => types.includes(e.type)).length;
      box_scores.push({
        player: pl.name, team: team.abbr, MIN: Math.round(26 + pl.usage * 40 + r() * 4),
        PTS: ev.reduce((a, e) => a + e.points, 0), REB: c('rebound'), AST: c('assist'), STL: c('steal'), BLK: c('block'),
        FGM: c('two_made', 'three_made'), FGA: c('two_made', 'three_made', 'two_missed', 'three_missed'),
        TPM: c('three_made'), TPA: c('three_made', 'three_missed'), FTM: c('ft_made'), FTA: c('ft_made', 'ft_missed'),
        TOV: c('turnover'), PF: c('foul'),
      });
    }
  }

  const videoDuration = events.length * VIDEO_PER_EVENT + 4;
  const video_clips: VideoClip[] = [1, 2, 3, 4].map((period) => {
    const pe = events.filter((e) => e.period === period);
    return { id: `${def.id}-q${period}`, period, videoStart: pe[0].videoSec - 2, videoEnd: pe[pe.length - 1].videoSec + 2 };
  });

  const toTeam = (t: TeamProfile): Team => ({ abbr: t.abbr, name: t.name, color: t.color, roster: t.players.map((x) => x.name) });
  return {
    box_scores,
    events,
    metadata: {
      id: def.id, date: def.date, venue: `${home.name.split(' ').slice(0, -1).join(' ')} Arena`,
      home: toTeam(home), away: toTeam(away),
      finalScore: { home: score[home.abbr], away: score[away.abbr] }, periodScores, videoDuration,
    },
    video_clips,
  };
}
