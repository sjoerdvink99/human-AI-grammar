// model_1 extract — named entity recognition on the insight.
// (insight) + game context -> (entities)
import type { BoxScoreRow, Entities, GameMetadata } from '../../shared/types.ts';
import { callModel } from './provider.ts';

const SCHEMA = {
  type: 'object',
  properties: {
    mentions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'exact span from the insight' },
          type: { type: 'string', enum: ['PLAYER', 'TEAM', 'STAT', 'TIME', 'QUANTITY', 'OTHER'] },
          canonical: { type: 'string', description: 'for PLAYER/TEAM: the roster name it refers to, else empty' },
        },
        required: ['text', 'type', 'canonical'],
      },
    },
  },
  required: ['mentions'],
};

const SYSTEM =
  'You are a named entity recognition model for basketball text. Tag every entity span in the input. ' +
  'Types: PLAYER, TEAM, STAT (a statistic such as points, rebounds, threes), TIME (quarter, minutes, clutch time), QUANTITY (numbers), OTHER. ' +
  'For PLAYER and TEAM, set canonical to the matching name from the roster if one matches (nicknames, last names, city or team name alone all count), otherwise leave canonical empty. Do not invent entities.';

export async function extractEntities(insight: string, box: BoxScoreRow[], meta: GameMetadata): Promise<Entities> {
  const players = box.filter((b) => b.kind === 'player');
  const roster =
    `Teams: ${meta.home.city} ${meta.home.name} (${meta.home.tricode}), ${meta.away.city} ${meta.away.name} (${meta.away.tricode}).\n` +
    `Players: ${players.map((p) => `${p.name} (${p.team})`).join('; ')}`;
  const out = await callModel<{ mentions: { text: string; type: string; canonical: string }[] }>({
    role: 'model_1',
    tier: 'small',
    system: SYSTEM,
    prompt: `Roster:\n${roster}\n\nInput: ${insight}`,
    schema: SCHEMA,
  });
  return resolveEntities(out.mentions ?? [], insight, box, meta);
}

/** Validation: PLAYER/TEAM mentions must resolve to the game's roster, otherwise they are kept as "other". */
export function resolveEntities(mentions: { text: string; type: string; canonical: string }[], insight: string, box: BoxScoreRow[], meta: GameMetadata): Entities {
  const players = box.filter((b) => b.kind === 'player');
  const teams = [meta.home, meta.away];
  const ent: Entities = { players: [], teams: [], other: [] };
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  for (const m of mentions) {
    if (!insight.toLowerCase().includes(m.text.toLowerCase())) continue; // spans must come from the insight
    const keys = [norm(m.canonical || ''), norm(m.text)].filter(Boolean);
    if (m.type === 'PLAYER') {
      const p = players.find((p) => keys.some((k) => norm(p.name) === k || norm(p.name).split(' ').includes(k) || norm(p.name).includes(k)));
      if (p && !ent.players.some((x) => x.id === p.id)) ent.players.push({ id: p.id, name: p.name, team: p.team, mention: m.text });
      else if (!p) ent.other.push({ text: m.text, kind: 'UNRESOLVED_PLAYER' });
      continue;
    }
    if (m.type === 'TEAM') {
      const t = teams.find((t) => keys.some((k) => [t.tricode, t.name, t.city, `${t.city} ${t.name}`].map(norm).some((n) => n === k || n.includes(k) || k.includes(n))));
      if (t && !ent.teams.some((x) => x.tricode === t.tricode)) ent.teams.push({ tricode: t.tricode, name: `${t.city} ${t.name}`, mention: m.text });
      else if (!t) ent.other.push({ text: m.text, kind: 'UNRESOLVED_TEAM' });
      continue;
    }
    ent.other.push({ text: m.text, kind: m.type });
  }
  return ent;
}
