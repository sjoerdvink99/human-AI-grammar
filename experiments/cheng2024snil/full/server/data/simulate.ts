// Deterministic basketball game simulator used as the offline fallback for tool_1.
// Teams and players are fictional. Produces box_scores, events and metadata in the same
// shapes as the NBA.com client.
import type { BoxScoreRow, GameEvent, GameMetadata, TeamInfo, GameListing } from '../../shared/types.ts';

interface SimPlayer {
  id: string;
  name: string;
  usage: number; // shot share
  three: number; // 3pt rate
  skill: number; // make bonus
  reb: number;
  pass: number;
  def: number;
  starter: boolean;
}
interface SimTeam extends TeamInfo {
  players: SimPlayer[];
  strength: number;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const P = (id: string, name: string, usage: number, three: number, skill: number, reb: number, pass: number, def: number, starter: boolean): SimPlayer => ({
  id, name, usage, three, skill, reb, pass, def, starter,
});

export const TEAMS: Record<string, SimTeam> = {
  HCM: {
    tricode: 'HCM', city: 'Harbor City', name: 'Mariners', color: '#1d4e89', strength: 1.0,
    players: [
      P('hcm1', 'Darius Kell', 0.27, 0.45, 0.06, 0.6, 0.5, 0.5, true),
      P('hcm2', 'Tomas Avila', 0.17, 0.35, 0.02, 0.6, 0.9, 0.6, true),
      P('hcm3', 'Jalen Brooksby', 0.16, 0.5, 0.03, 0.8, 0.4, 0.7, true),
      P('hcm4', 'Marcus Oyelaran', 0.13, 0.1, 0.04, 1.6, 0.3, 1.2, true),
      P('hcm5', 'Elliot Grange', 0.1, 0.05, 0.01, 1.9, 0.3, 1.5, true),
      P('hcm6', 'Rafael Quint', 0.09, 0.55, 0.0, 0.4, 0.5, 0.4, false),
      P('hcm7', 'Noah Ferreira', 0.05, 0.3, -0.02, 0.6, 0.6, 0.5, false),
      P('hcm8', 'Isaiah Pruitt', 0.03, 0.2, -0.03, 1.0, 0.2, 0.8, false),
    ],
  },
  RVL: {
    tricode: 'RVL', city: 'Redwood Valley', name: 'Lumberjacks', color: '#2f6b3a', strength: 1.0,
    players: [
      P('rvl1', 'Caleb Whitmore', 0.25, 0.3, 0.05, 0.9, 0.6, 0.6, true),
      P('rvl2', 'Andre Solberg', 0.2, 0.55, 0.04, 0.5, 0.7, 0.5, true),
      P('rvl3', 'Kofi Mensah', 0.15, 0.2, 0.02, 1.5, 0.4, 1.1, true),
      P('rvl4', 'Luka Petrin', 0.13, 0.4, 0.01, 0.7, 1.0, 0.6, true),
      P('rvl5', 'Bryce Hollins', 0.11, 0.05, 0.02, 2.0, 0.2, 1.6, true),
      P('rvl6', 'Devon Achebe', 0.08, 0.45, 0.0, 0.5, 0.5, 0.5, false),
      P('rvl7', 'Sami Lindqvist', 0.05, 0.4, -0.02, 0.4, 0.7, 0.4, false),
      P('rvl8', 'Theo Marchetti', 0.03, 0.1, -0.03, 1.1, 0.2, 0.9, false),
    ],
  },
  IBF: {
    tricode: 'IBF', city: 'Iron Bay', name: 'Foundry', color: '#8a3b12', strength: 1.0,
    players: [
      P('ibf1', 'Victor Amadi', 0.29, 0.25, 0.07, 1.2, 0.6, 0.7, true),
      P('ibf2', 'Owen Calloway', 0.18, 0.6, 0.03, 0.4, 0.8, 0.5, true),
      P('ibf3', 'Mateo Ruiz', 0.14, 0.45, 0.02, 0.6, 0.6, 0.6, true),
      P('ibf4', 'Graham Tully', 0.11, 0.15, 0.01, 1.4, 0.3, 1.0, true),
      P('ibf5', 'Yusuf Bakr', 0.1, 0.02, 0.02, 2.1, 0.3, 1.7, true),
      P('ibf6', 'Remy Duval', 0.09, 0.5, 0.01, 0.5, 0.4, 0.4, false),
      P('ibf7', 'Corey Lang', 0.06, 0.35, -0.01, 0.6, 0.6, 0.5, false),
      P('ibf8', 'Hugo Brandt', 0.03, 0.05, -0.03, 1.2, 0.2, 1.0, false),
    ],
  },
};

const GAME_DEFS: { gameId: string; home: string; away: string; date: string; arena: string; seed: number; want: 'comeback' | 'close' | 'blowout' }[] = [
  { gameId: 'SIM0000001', home: 'HCM', away: 'RVL', date: '2026-11-14', arena: 'Pier Forty Arena', seed: 11, want: 'comeback' },
  { gameId: 'SIM0000002', home: 'RVL', away: 'IBF', date: '2026-11-18', arena: 'Timberline Center', seed: 200, want: 'close' },
  { gameId: 'SIM0000003', home: 'IBF', away: 'HCM', date: '2026-11-22', arena: 'Forge Fieldhouse', seed: 400, want: 'blowout' },
];

export function listSimulatedGames(): GameListing[] {
  return GAME_DEFS.map((g) => {
    const sim = simulatedGame(g.gameId)!;
    const m = sim.metadata;
    return {
      gameId: g.gameId,
      date: g.date,
      source: 'simulated' as const,
      label: `${m.away.city} ${m.away.name} ${m.finalAway} @ ${m.home.city} ${m.home.name} ${m.finalHome}`,
    };
  });
}

const cache = new Map<string, ReturnType<typeof simulate>>();

export function simulatedGame(gameId: string) {
  const def = GAME_DEFS.find((g) => g.gameId === gameId);
  if (!def) return null;
  if (cache.has(gameId)) return cache.get(gameId)!;
  // Search seeds deterministically for a game whose shape matches the intended storyline.
  let best: ReturnType<typeof simulate> | null = null;
  for (let s = def.seed; s < def.seed + 400; s++) {
    const g = simulate(def, s);
    const margin = g.metadata.finalHome - g.metadata.finalAway;
    const ok =
      def.want === 'comeback'
        ? margin > 0 && maxDeficit(g.events, 'home') >= 15
        : def.want === 'close'
          ? Math.abs(margin) <= 3 && leadChanges(g.events) >= 8
          : Math.abs(margin) >= 20;
    if (ok) { best = g; break; }
    best = best ?? g;
  }
  cache.set(gameId, best!);
  return best!;
}

function maxDeficit(events: GameEvent[], side: 'home' | 'away') {
  let m = 0;
  for (const e of events) m = Math.max(m, side === 'home' ? e.scoreAway - e.scoreHome : e.scoreHome - e.scoreAway);
  return m;
}
function leadChanges(events: GameEvent[]) {
  let last = 0, n = 0;
  for (const e of events) {
    const d = Math.sign(e.scoreHome - e.scoreAway);
    if (d !== 0 && last !== 0 && d !== last) n++;
    if (d !== 0) last = d;
  }
  return n;
}

const fmtClock = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

function simulate(def: (typeof GAME_DEFS)[number], seed: number) {
  const r = rng(seed);
  const home = TEAMS[def.home];
  const away = TEAMS[def.away];
  const events: GameEvent[] = [];
  const stats = new Map<string, BoxScoreRow>();
  const minutes = new Map<string, number>();
  for (const t of [home, away]) {
    for (const p of t.players) {
      stats.set(p.id, { kind: 'player', id: p.id, name: p.name, team: t.tricode, starter: p.starter, MIN: 0, PTS: 0, REB: 0, AST: 0, STL: 0, BLK: 0, TOV: 0, FGM: 0, FGA: 0, FG3M: 0, FG3A: 0, FTM: 0, FTA: 0, PF: 0, PLUS_MINUS: 0 });
    }
  }
  let sh = 0, sa = 0, id = 1;
  // a game-level "swing" curve: one team runs hot in a window, which creates runs and comebacks
  const swingCenter = r() * 2880;
  const swingTeam = r() < 0.5 ? 'home' : 'away';
  const swingAmp = 0.12 + r() * 0.12;
  const onCourt = (t: SimTeam, elapsed: number) => {
    const starters = t.players.filter((p) => p.starter);
    const bench = t.players.filter((p) => !p.starter);
    const inPeriod = elapsed % 720;
    // bench minutes in the middle of each quarter
    if (inPeriod > 300 && inPeriod < 500) return [...starters.slice(0, 2), ...bench.slice(0, 3)];
    return starters;
  };
  const push = (e: Omit<GameEvent, 'id' | 'scoreHome' | 'scoreAway'>) => {
    events.push({ ...e, id: id++, scoreHome: sh, scoreAway: sa });
  };
  const pick = <T,>(arr: T[], w: (x: T) => number) => {
    const tot = arr.reduce((a, x) => a + w(x), 0);
    let u = r() * tot;
    for (const x of arr) { u -= w(x); if (u <= 0) return x; }
    return arr[arr.length - 1];
  };

  for (let period = 1; period <= 4 || sh === sa; period++) {
    const len = period <= 4 ? 720 : 300;
    const base = period <= 4 ? (period - 1) * 720 : 2880 + (period - 5) * 300;
    let clock = len;
    push({ period, clock: fmtClock(clock), elapsed: base, team: null, playerId: null, playerName: null, type: 'period_start', points: 0, description: `Start of ${period <= 4 ? 'Q' + period : 'OT' + (period - 4)}` });
    let offense = r() < 0.5 ? home : away;
    while (true) {
      const dur = 8 + r() * 14;
      clock -= dur;
      if (clock <= 0) break;
      const elapsed = Math.round(base + len - clock);
      const isHome = offense === home;
      const defense = isHome ? away : home;
      const lineup = onCourt(offense, elapsed);
      const dLineup = onCourt(defense, elapsed);
      for (const p of [...lineup, ...dLineup]) minutes.set(p.id, (minutes.get(p.id) ?? 0) + dur);
      const swing = Math.exp(-((elapsed - swingCenter) ** 2) / (2 * 260 ** 2)) * swingAmp * (((swingTeam === 'home') === isHome) ? 1 : -1);
      const ck = fmtClock(clock);
      const shooter = pick(lineup, (p) => p.usage);
      const s = stats.get(shooter.id)!;
      const tr = r();
      if (tr < 0.12) {
        s.TOV++;
        const stealer = r() < 0.5 ? pick(dLineup, (p) => p.def) : null;
        push({ period, clock: ck, elapsed, team: offense.tricode, playerId: shooter.id, playerName: shooter.name, type: 'turnover', points: 0, description: `${shooter.name} turnover${stealer ? ` (stolen by ${stealer.name})` : ''}` });
        if (stealer) {
          stats.get(stealer.id)!.STL++;
          push({ period, clock: ck, elapsed, team: defense.tricode, playerId: stealer.id, playerName: stealer.name, type: 'steal', points: 0, description: `${stealer.name} steal` });
        }
      } else {
        const three = r() < shooter.three;
        const pMake = (three ? 0.355 : 0.52) + shooter.skill + swing;
        const fouled = !three && r() < 0.1;
        s.FGA++;
        if (three) s.FG3A++;
        if (r() < pMake) {
          const pts = three ? 3 : 2;
          if (isHome) sh += pts; else sa += pts;
          s.FGM++; s.PTS += pts;
          if (three) s.FG3M++;
          const assister = r() < 0.6 ? pick(lineup.filter((p) => p !== shooter), (p) => p.pass) : null;
          if (assister) stats.get(assister.id)!.AST++;
          const kind = three ? '26\' 3PT jump shot' : r() < 0.25 ? 'driving dunk' : r() < 0.5 ? 'layup' : 'pullup jump shot';
          push({ period, clock: ck, elapsed, team: offense.tricode, playerId: shooter.id, playerName: shooter.name, assistId: assister?.id ?? null, assistName: assister?.name ?? null, type: 'shot_made', shotValue: pts, points: pts, description: `${shooter.name} ${kind} (${s.PTS} PTS)${assister ? ` (${assister.name} AST)` : ''}` });
          if (fouled) {
            s.FTA++;
            if (r() < 0.78) { s.FTM++; s.PTS++; if (isHome) sh++; else sa++; push({ period, clock: ck, elapsed, team: offense.tricode, playerId: shooter.id, playerName: shooter.name, type: 'free_throw_made', shotValue: 1, points: 1, description: `${shooter.name} free throw 1 of 1 (and-one) (${s.PTS} PTS)` }); }
            else push({ period, clock: ck, elapsed, team: offense.tricode, playerId: shooter.id, playerName: shooter.name, type: 'free_throw_missed', shotValue: 1, points: 0, description: `MISS ${shooter.name} free throw 1 of 1` });
          }
        } else {
          const blocker = !three && r() < 0.12 ? pick(dLineup, (p) => p.def) : null;
          push({ period, clock: ck, elapsed, team: offense.tricode, playerId: shooter.id, playerName: shooter.name, type: 'shot_missed', shotValue: three ? 3 : 2, points: 0, description: `MISS ${shooter.name} ${three ? '3PT jump shot' : 'jump shot'}${blocker ? ` (blocked by ${blocker.name})` : ''}` });
          if (blocker) {
            stats.get(blocker.id)!.BLK++;
            push({ period, clock: ck, elapsed, team: defense.tricode, playerId: blocker.id, playerName: blocker.name, type: 'block', points: 0, description: `${blocker.name} BLOCK` });
          }
          if (fouled) {
            const df = pick(dLineup, () => 1);
            stats.get(df.id)!.PF++;
            push({ period, clock: ck, elapsed, team: defense.tricode, playerId: df.id, playerName: df.name, type: 'foul', points: 0, description: `${df.name} shooting foul` });
            for (let k = 1; k <= 2; k++) {
              s.FTA++;
              if (r() < 0.78) { s.FTM++; s.PTS++; if (isHome) sh++; else sa++; push({ period, clock: ck, elapsed, team: offense.tricode, playerId: shooter.id, playerName: shooter.name, type: 'free_throw_made', shotValue: 1, points: 1, description: `${shooter.name} free throw ${k} of 2 (${s.PTS} PTS)` }); }
              else push({ period, clock: ck, elapsed, team: offense.tricode, playerId: shooter.id, playerName: shooter.name, type: 'free_throw_missed', shotValue: 1, points: 0, description: `MISS ${shooter.name} free throw ${k} of 2` });
            }
          } else {
            const offReb = r() < 0.25;
            const team = offReb ? offense : defense;
            const reb = pick(offReb ? lineup : dLineup, (p) => p.reb);
            stats.get(reb.id)!.REB++;
            push({ period, clock: ck, elapsed, team: team.tricode, playerId: reb.id, playerName: reb.name, type: 'rebound', points: 0, description: `${reb.name} ${offReb ? 'offensive' : 'defensive'} rebound` });
            if (offReb) continue; // same team keeps possession
          }
        }
      }
      // occasional timeout after an opponent run
      if (r() < 0.025) push({ period, clock: ck, elapsed, team: defense.tricode, playerId: null, playerName: null, type: 'timeout', points: 0, description: `${defense.name} timeout` });
      offense = defense;
    }
    push({ period, clock: '00:00', elapsed: base + len, team: null, playerId: null, playerName: null, type: 'period_end', points: 0, description: `End of ${period <= 4 ? 'Q' + period : 'OT' + (period - 4)}` });
    if (period >= 4 && sh !== sa) break;
  }

  // plus-minus: approximate by on-court windows
  for (const t of [home, away]) {
    for (const p of t.players) {
      const st = stats.get(p.id)!;
      st.MIN = Math.round((minutes.get(p.id) ?? 0) / 60);
      let pm = 0;
      let prevH = 0, prevA = 0;
      for (const e of events) {
        const dh = e.scoreHome - prevH, da = e.scoreAway - prevA;
        prevH = e.scoreHome; prevA = e.scoreAway;
        if (!dh && !da) continue;
        if (!onCourt(t, e.elapsed).includes(p)) continue;
        pm += t === home ? dh - da : da - dh;
      }
      st.PLUS_MINUS = pm;
    }
  }
  const box: BoxScoreRow[] = [...stats.values()];
  for (const t of [home, away]) {
    const rows = box.filter((b) => b.team === t.tricode);
    const sum = (k: keyof BoxScoreRow) => rows.reduce((a, b) => a + (b[k] as number), 0);
    box.push({ kind: 'team', id: t.tricode, name: `${t.city} ${t.name}`, team: t.tricode, isHome: t === home, MIN: 240, PTS: sum('PTS'), REB: sum('REB'), AST: sum('AST'), STL: sum('STL'), BLK: sum('BLK'), TOV: sum('TOV'), FGM: sum('FGM'), FGA: sum('FGA'), FG3M: sum('FG3M'), FG3A: sum('FG3A'), FTM: sum('FTM'), FTA: sum('FTA'), PF: sum('PF'), PLUS_MINUS: t === home ? sh - sa : sa - sh });
  }
  const periods: GameMetadata['periods'] = [];
  const maxP = Math.max(...events.map((e) => e.period));
  let ph = 0, pa = 0;
  for (let p = 1; p <= maxP; p++) {
    const end = [...events].reverse().find((e) => e.period === p)!;
    periods.push({ period: p, home: end.scoreHome - ph, away: end.scoreAway - pa });
    ph = end.scoreHome; pa = end.scoreAway;
  }
  const strip = (t: SimTeam): TeamInfo => ({ tricode: t.tricode, name: t.name, city: t.city, color: t.color });
  const metadata: GameMetadata = { gameId: def.gameId, date: def.date, arena: def.arena, home: strip(home), away: strip(away), finalHome: sh, finalAway: sa, periods, source: 'simulated' };
  return { box_scores: box, events, metadata };
}
