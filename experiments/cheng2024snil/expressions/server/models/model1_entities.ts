// model_1 extract: insight_1 (+ box_scores, events, metadata in context) -> entities_1
import { callModelJSON } from '../model.ts';
import { STAT_KEYS, type Entities, type GameData, type StatKey } from '../../shared/types.ts';

const SYSTEM = `You extract entities from a user's insight about a basketball game.
Return ONLY a JSON object: {"players": string[], "teams": string[], "periods": number[], "stats": string[]}.
- players: full names exactly as in the roster.
- teams: team abbreviations exactly as given.
- periods: quarters 1-4 the insight refers to ("second half" = [3,4], "late" = [4]); empty if the whole game.
- stats: codes from ${STAT_KEYS.join(', ')} (PTS points, REB rebounds, AST assists, STL steals, BLK blocks, TPM three-pointers, FGM field goals, FTM free throws, TOV turnovers). If the insight implies scoring or none is named, include PTS.
Resolve nicknames, surnames and pronouns to roster names. Include the team of any player only if the team itself is discussed.`;

export async function extractEntities(insight: string, game: GameData): Promise<Entities> {
  const { metadata: m } = game;
  const prompt = `Game: ${m.home.name} (${m.home.abbr}, home) vs ${m.away.name} (${m.away.abbr}, away), final ${m.finalScore.home}-${m.finalScore.away}.
Rosters:
${m.home.abbr}: ${m.home.roster.join(', ')}
${m.away.abbr}: ${m.away.roster.join(', ')}
Box score (PTS/REB/AST/TPM): ${game.box_scores.map((b) => `${b.player} ${b.PTS}/${b.REB}/${b.AST}/${b.TPM}`).join('; ')}

Insight: """${insight}"""`;
  return callModelJSON({ role: 'model_1', system: SYSTEM, prompt }, (v) => validateEntities(v, game));
}

/** Enforces that entities refer to this game: unknown names are mapped to the closest roster entry or dropped. */
export function validateEntities(v: unknown, game: GameData): Entities {
  const o = (v ?? {}) as Record<string, unknown>;
  const arr = (x: unknown) => (Array.isArray(x) ? x : []);
  const roster = [...game.metadata.home.roster, ...game.metadata.away.roster];
  const teams = [game.metadata.home.abbr, game.metadata.away.abbr];
  const players = [...new Set(arr(o.players).map((n) => resolvePlayer(String(n), roster)).filter((n): n is string => !!n))];
  const teamOut = [...new Set(arr(o.teams).map((t) => resolveTeam(String(t), game)).filter((t): t is string => !!t && teams.includes(t)))];
  const periods = [...new Set(arr(o.periods).map(Number).filter((n) => n >= 1 && n <= 4))].sort();
  let stats = [...new Set(arr(o.stats).map((s) => String(s).toUpperCase()).filter((s): s is StatKey => (STAT_KEYS as readonly string[]).includes(s)))];
  if (!stats.length) stats = ['PTS'];
  if (!players.length && !teamOut.length) throw new Error('no player or team from this game was found in the insight');
  return { players, teams: teamOut, periods, stats };
}

function resolvePlayer(name: string, roster: string[]): string | null {
  const n = name.toLowerCase().trim();
  return roster.find((r) => r.toLowerCase() === n)
    ?? roster.find((r) => r.toLowerCase().split(' ').some((part) => part === n || n.split(' ').includes(part) && part.length > 3))
    ?? null;
}

function resolveTeam(t: string, game: GameData): string | null {
  const s = t.toLowerCase();
  for (const team of [game.metadata.home, game.metadata.away]) {
    if (team.abbr.toLowerCase() === s || team.name.toLowerCase().includes(s) || s.includes(team.name.toLowerCase().split(' ').pop()!)) return team.abbr;
  }
  return null;
}
