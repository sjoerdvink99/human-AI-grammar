// model_3 generate — the large language model that writes the story.
//   generateEpisodeDescriptions: (selected_stats)+(aligned_clips)*+(episode_outlines)*+(event_sequences)* -> (episode_descriptions)*+(episode_titles)*
//   generateEpisodeTexts:        (episode_descriptions)*+(episode_titles)*+(data_facts)*+(chart_tables)*+(charts)*+(event_sequences)* -> (episode_texts)*
import type { AlignedClip, BoxScoreRow, ChartTable, DataFact, EpisodeOutline, GameEvent } from '../../shared/types.ts';
import { callModel } from './provider.ts';

const SYSTEM_WRITER =
  'You are a sports journalist writing data-driven basketball news. Use only the facts and numbers provided; never invent statistics, players, quotes or events. ' +
  'Write in vivid but accurate news style, past tense, third person.';

const statLine = (s: BoxScoreRow) =>
  s.kind === 'team'
    ? `${s.name} (team): ${s.PTS} PTS, ${s.REB} REB, ${s.AST} AST, ${s.FGM}/${s.FGA} FG, ${s.FG3M}/${s.FG3A} 3PT, ${s.TOV} TOV`
    : `${s.name} (${s.team}): ${s.PTS} PTS, ${s.REB} REB, ${s.AST} AST, ${s.STL} STL, ${s.BLK} BLK, ${s.FGM}/${s.FGA} FG, ${s.FG3M}/${s.FG3A} 3PT, ${s.MIN} MIN, ${s.PLUS_MINUS >= 0 ? '+' : ''}${s.PLUS_MINUS}`;

/** Condense an event sequence for a prompt: scoring plays and defensive highlights, at most `max` rows. */
export function condense(seq: GameEvent[], max = 28): string {
  const key = seq.filter((e) => e.points > 0 || ['block', 'steal', 'timeout', 'period_end'].includes(e.type));
  const pickEvery = Math.max(1, Math.ceil(key.length / max));
  const rows = key.filter((e, i) => i % pickEvery === 0 || e === key[key.length - 1] || e.type === 'period_end');
  return rows.map((e) => `[Q${e.period} ${e.clock}] ${e.description} (score ${e.scoreAway}-${e.scoreHome})`).join('\n');
}

const DESC_SCHEMA = {
  type: 'object',
  properties: {
    episodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          episodeId: { type: 'string' },
          title: { type: 'string', description: 'headline-style title, at most 8 words' },
          description: { type: 'string', description: '1-2 sentences saying what the episode covers, naming the main subject and the key statistic' },
        },
        required: ['episodeId', 'title', 'description'],
      },
    },
  },
  required: ['episodes'],
};

export async function generateEpisodeDescriptions(
  outlines: EpisodeOutline[],
  sequences: GameEvent[][],
  stats: BoxScoreRow[],
  clips: AlignedClip[],
  angle: string,
): Promise<{ episodeId: string; title: string; description: string }[]> {
  const nameOf = (id: string) => stats.find((s) => s.id === id)?.name ?? id;
  const prompt = `Story angle: ${angle}
Statistics:
${stats.map(statLine).join('\n')}

Episode outline (in story order):
${outlines
  .map(
    (o, i) => `--- ${o.episodeId}: narrative role "${o.role}", ${o.span}
focus players: ${o.focusPlayers.map(nameOf).join(', ') || 'none'}; focus teams: ${o.focusTeams.join(', ') || 'none'}
key numbers: ${JSON.stringify(o.keyNumbers)}
highlight clips: ${clips.filter((c) => o.clipIds.includes(c.clipId)).map((c) => c.eventDescription).join(' | ') || 'none'}
events:
${condense(sequences[i], 18)}`,
  )
  .join('\n')}

For every episode, write a title (max 8 words) and a 1-2 sentence description of what the episode covers. Name the main player(s) or team(s) and the key statistic (points, rebounds, assists, threes, steals, blocks, turnovers, free throws or the lead/margin) so the reader knows what the chart will show. Return one item per episodeId.`;
  const run = () => callModel<{ episodes: { episodeId: string; title: string; description: string }[] }>({ role: 'model_3', tier: 'large', system: SYSTEM_WRITER, prompt, schema: DESC_SCHEMA });
  let out = await run();
  if (!validIds(out.episodes, outlines.map((o) => o.episodeId))) out = await run(); // one regeneration on invalid output
  return outlines.map((o) => {
    const e = out.episodes.find((x) => x.episodeId === o.episodeId);
    return {
      episodeId: o.episodeId,
      title: clampWords(e?.title?.trim() || o.role, 8),
      description: e?.description?.trim() || `${o.role} (${o.span}).`,
    };
  });
}

const TEXT_SCHEMA = {
  type: 'object',
  properties: {
    episodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: { episodeId: { type: 'string' }, text: { type: 'string', description: 'narrative paragraph, 70-120 words' } },
        required: ['episodeId', 'text'],
      },
    },
  },
  required: ['episodes'],
};

export interface TextInput {
  episodeId: string;
  title: string;
  description: string;
  fact: DataFact;
  table: ChartTable;
  sequence: GameEvent[];
}

export async function generateEpisodeTexts(items: TextInput[]): Promise<Record<string, string>> {
  const prompt = `Write the narrative text for each story episode below. Each text is one paragraph of 70-120 words that follows the episode description, states the data fact accurately, refers to the chart's numbers, and uses the listed plays for color. Do not repeat the title.

${items
  .map(
    (it) => `=== ${it.episodeId}: "${it.title}"
description: ${it.description}
data fact (${it.fact.type}, ${it.fact.measure}): ${it.fact.caption}
chart "${it.table.title}" (${it.table.chartType}) columns ${JSON.stringify(it.table.columns)} rows ${JSON.stringify(it.table.rows.slice(0, 12))}${it.table.rows.length > 12 ? ` … (${it.table.rows.length} rows)` : ''}
plays:
${condense(it.sequence, 20)}`,
  )
  .join('\n\n')}`;
  const run = () => callModel<{ episodes: { episodeId: string; text: string }[] }>({ role: 'model_3', tier: 'large', system: SYSTEM_WRITER, prompt, schema: TEXT_SCHEMA });
  let out = await run();
  if (!validIds(out.episodes, items.map((i) => i.episodeId)) || out.episodes.some((e) => !e.text || e.text.length > 1500)) out = await run();
  const res: Record<string, string> = {};
  for (const it of items) res[it.episodeId] = (out.episodes.find((e) => e.episodeId === it.episodeId)?.text ?? it.fact.caption).trim();
  return res;
}

const validIds = (eps: { episodeId: string }[] | undefined, ids: string[]) => !!eps && ids.every((id) => eps.some((e) => e.episodeId === id));
const clampWords = (s: string, n: number) => s.split(/\s+/).slice(0, n).join(' ');
