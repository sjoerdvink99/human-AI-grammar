// model_3 generate (two prompts, one writer role):
//  (1) episode_outlines_1 + event_sequences_1 + selected_stats_1 -> episode_descriptions_1* + episode_titles_1*
//  (2) episode_descriptions + episode_titles + data_facts + charts -> episode_texts* (also used for revised_episode_texts_1 in process 5)
import { callModelJSON } from '../model.ts';
import { STAT_LABEL, type BoxScoreRow, type ChartSpec, type DataFact, type EpisodeOutline, type GameEvent } from '../../shared/types.ts';

const SYSTEM = `You are the writer of a short data-driven sports video story about one basketball game.
You only state facts that are supported by the data you are given. Never invent players, scores or numbers.
Reply with JSON only.`;

function summarizeEvents(events: GameEvent[], max = 25): string {
  const shown = events.length > max ? [...events.slice(0, max - 5), ...events.slice(-5)] : events;
  return shown.map((e) => `Q${e.period} ${e.clock} [${e.homeScore}-${e.awayScore}] ${e.description}`).join('\n') + (events.length > max ? `\n(${events.length - max} more events omitted)` : '');
}

export async function generateDescriptions(
  outlines: EpisodeOutline[], sequences: GameEvent[][], stats: BoxScoreRow[],
): Promise<{ titles: string[]; descriptions: string[] }> {
  const prompt = `Selected box-score rows:
${stats.map((s) => `${s.player} (${s.team}): ${s.PTS} PTS, ${s.REB} REB, ${s.AST} AST, ${s.TPM}/${s.TPA} 3PT, ${s.FGM}/${s.FGA} FG`).join('\n')}

Write one episode per outline below. Each episode has:
- "title": at most 8 words, headline style.
- "description": 1-2 sentences (max 45 words) saying what this episode shows. Name the subjects and the measure (${Object.values(STAT_LABEL).join(', ')}), so the right chart can be derived from it. Use numbers only from the events listed.

${outlines.map((o, i) => `### Episode ${i}: ${o.role}
Goal: ${o.goal}
Subjects: ${o.subjects.join(', ')} | Measures: ${o.measures.map((m) => STAT_LABEL[m]).join(', ')}
Events:
${summarizeEvents(sequences[i])}`).join('\n\n')}

Return {"episodes":[{"index":0,"title":"...","description":"..."}, ...]} with exactly ${outlines.length} episodes in order.`;

  return callModelJSON({ role: 'model_3', system: SYSTEM, prompt }, (v) => {
    const eps = (v as { episodes?: { title?: unknown; description?: unknown }[] }).episodes;
    if (!Array.isArray(eps) || eps.length !== outlines.length) throw new Error(`expected ${outlines.length} episodes`);
    const titles = eps.map((e) => String(e.title ?? '').trim().slice(0, 80));
    const descriptions = eps.map((e) => String(e.description ?? '').trim());
    if (titles.some((t) => !t) || descriptions.some((d) => !d)) throw new Error('empty title or description');
    return { titles, descriptions };
  });
}

export interface TextInput { index: number; title: string; description: string; fact: DataFact; chart: ChartSpec }

export async function generateEpisodeTexts(items: TextInput[]): Promise<string[]> {
  const prompt = `Write the narration (voice-over caption) for each video episode. Each narration: 1-3 sentences, max 50 words, lively broadcast tone, and it must cite at least one number shown in that episode's chart. Use only numbers present in the chart data.

${items.map((it, i) => `### Episode ${i}: ${it.title}
Description: ${it.description}
Data fact: ${it.fact.kind} of ${STAT_LABEL[it.fact.measure]} for ${it.fact.subjects.join(', ')}
Chart (${it.chart.kind}) "${it.chart.title}":
${it.chart.series.map((s) => `${s.name}: ${s.points.map((p) => `${p.x}=${p.y}`).join(', ')}`).join('\n')}`).join('\n\n')}

Return {"texts":["...", ...]} with exactly ${items.length} strings in order.`;
  return callModelJSON({ role: 'model_3', system: SYSTEM, prompt }, (v) => {
    const texts = (v as { texts?: unknown[] }).texts;
    if (!Array.isArray(texts) || texts.length !== items.length) throw new Error(`expected ${items.length} texts`);
    return texts.map((t) => String(t).trim());
  });
}

/** Grounding check for generated text: numbers that appear nowhere in the given data become warnings for human review. */
export function ungroundedNumbers(text: string, chart: ChartSpec, events: GameEvent[]): string[] {
  const allowed = new Set<string>();
  const addAll = (s: string) => (s.match(/\d+(?:\.\d+)?/g) ?? []).forEach((n) => allowed.add(n));
  for (const s of chart.series) for (const p of s.points) { allowed.add(String(p.y)); addAll(String(p.x)); }
  for (const e of events) { allowed.add(String(e.homeScore)); allowed.add(String(e.awayScore)); allowed.add(String(e.period)); allowed.add(String(e.points)); addAll(e.clock); }
  const nums = text.match(/\d+(?:\.\d+)?/g) ?? [];
  return [...new Set(nums.filter((n) => !allowed.has(n) && Number(n) > 4))];
}
