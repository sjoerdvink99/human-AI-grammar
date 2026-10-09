// tool_2 decompose: insight_1 + entities_1 -> propositions_1*
// Splits the insight into clauses and forms one (subject, measure, periods) proposition per subject × measure in each clause.
import { STAT_KEYS, STAT_LABEL, type Entities, type GameData, type Proposition, type StatKey } from '../../shared/types.ts';

export const STAT_WORDS: Record<StatKey, RegExp> = {
  PTS: /\b(points?|scor\w*|pts|buckets?)\b/i,
  REB: /\b(rebound\w*|boards?|glass)\b/i,
  AST: /\b(assist\w*|dimes?|passing|playmak\w*)\b/i,
  STL: /\b(steals?|takeaways?)\b/i,
  BLK: /\b(blocks?|blocked|rim protect\w*)\b/i,
  TPM: /\b(three-?point\w*|3-?pt|3-?pointers?|threes|from deep|beyond the arc)\b/i,
  FGM: /\b(field goals?|shooting)\b/i,
  FTM: /\b(free throws?|foul line)\b/i,
  TOV: /\b(turnovers?|giveaways?)\b/i,
};

export function decompose(insight: string, entities: Entities, game: GameData): Proposition[] {
  const clauses = insight.split(/[.;!?]|,\s*(?:and|but|while)\s+|\s+(?:and|but|while|whereas)\s+/i).map((c) => c.trim()).filter(Boolean);
  const teams = [game.metadata.home, game.metadata.away];
  const out: Proposition[] = [];
  const seen = new Set<string>();

  const add = (subject: string, subjectType: 'player' | 'team', measure: StatKey, text: string) => {
    const key = `${subject}|${measure}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ id: `p${out.length + 1}`, subject, subjectType, measure, periods: entities.periods, text: `${subject} — ${STAT_LABEL[measure]}${entities.periods.length ? ` in Q${entities.periods.join(', Q')}` : ''} (“${text}”)` });
  };

  for (const clause of clauses) {
    const lc = clause.toLowerCase();
    const players = entities.players.filter((p) => p.toLowerCase().split(' ').some((part) => part.length > 2 && lc.includes(part)));
    const tms = entities.teams.filter((abbr) => {
      const t = teams.find((x) => x.abbr === abbr)!;
      return lc.includes(abbr.toLowerCase()) || t.name.toLowerCase().split(' ').some((w) => w.length > 3 && lc.includes(w));
    });
    const measures = STAT_KEYS.filter((k) => entities.stats.includes(k) && STAT_WORDS[k].test(clause));
    const subjects = [...players.map((s) => [s, 'player'] as const), ...tms.map((s) => [s, 'team'] as const)];
    if (!subjects.length) continue;
    for (const [s, type] of subjects) for (const m of measures.length ? measures : entities.stats) add(s, type, m, clause);
  }
  // Entities the clause split did not catch still get propositions.
  for (const s of entities.players) if (![...seen].some((k) => k.startsWith(`${s}|`))) for (const m of entities.stats) add(s, 'player', m, insight);
  for (const s of entities.teams) if (![...seen].some((k) => k.startsWith(`${s}|`))) for (const m of entities.stats) add(s, 'team', m, insight);
  return out;
}
