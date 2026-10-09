// Orchestration of the design's processes 2, 4, 5 and 6 (process 1 is tool_1, process 3 runs in the client).
import { randomUUID } from 'node:crypto';
import type { ChartSettings, ClipTime, Episode, GameData, PipelineTrace, StoryState } from '../../shared/types.ts';
import { extractEntities } from '../model/model1_ner.ts';
import { classifyInsight } from '../model/model2_classify.ts';
import { generateEpisodeDescriptions, generateEpisodeTexts } from '../model/model3_writer.ts';
import { decomposeInsight } from '../tools/tool2_openie.ts';
import { readClipTimes } from '../tools/tool3_ocr.ts';
import { alignClips, composeOutline, retrieveEvidence } from '../tools/tool4_story.ts';
import { selectTemplate } from '../tools/templates.ts';
import { buildChartTable, defaultChartType, deriveDataFact } from '../tools/tool5_facts.ts';
import { renderChart } from '../tools/tool5_charts.ts';
import { composeNews } from '../tools/tool5_compose.ts';
import { collectGame } from '../tools/tool1_nbaClient.ts';
import { getStory, saveStory } from './store.ts';

export interface Job {
  id: string;
  status: 'running' | 'done' | 'error';
  steps: { step: string; actor: string; state: 'running' | 'done' | 'error'; ms?: number }[];
  storyId?: string;
  error?: string;
}
export const jobs = new Map<string, Job>();

const ocrCache = new Map<string, ClipTime[]>();

/** Process 2 — Generate sports news. Runs as a background job; the client polls its steps. */
export function startGenerateNews(gameId: string, insight: string): Job {
  const job: Job = { id: randomUUID(), status: 'running', steps: [] };
  jobs.set(job.id, job);
  generateNews(job, gameId, insight).catch((err) => {
    job.status = 'error';
    job.error = (err as Error).message;
    const last = job.steps[job.steps.length - 1];
    if (last?.state === 'running') last.state = 'error';
  });
  return job;
}

async function generateNews(job: Job, gameId: string, insight: string) {
  const trace: PipelineTrace[] = [];
  const step = async <T,>(name: string, actor: string, fn: () => Promise<T> | T): Promise<T> => {
    const s = { step: name, actor, state: 'running' as Job['steps'][number]['state'], ms: 0 };
    job.steps.push(s);
    const t0 = Date.now();
    const out = await fn();
    s.ms = Date.now() - t0;
    s.state = 'done';
    trace.push({ step: name, actor, ms: s.ms, output: out });
    return out;
  };

  const game: GameData = await collectGame(gameId); // process 1 output
  const { box_scores, events, metadata, video_clips } = game;
  if (!insight.trim()) throw new Error('Please enter an insight.');

  const entities = await step('extract entities', 'model_1 extract', () => extractEntities(insight, box_scores, metadata));
  const propositions = await step('decompose into propositions', 'tool_2 decompose', () => decomposeInsight(insight, entities));
  const { topic, task } = await step('classify topic and task', 'model_2 assign', () => classifyInsight(insight, entities, propositions));
  const { selected_stats, selected_events } = await step('retrieve evidence', 'tool_4 extract', () => retrieveEvidence(box_scores, events, entities, topic, task, metadata));
  const clip_times = await step('read clip times (OCR)', 'tool_3 extract', async () => {
    if (!ocrCache.has(gameId)) ocrCache.set(gameId, await readClipTimes(gameId, video_clips));
    return ocrCache.get(gameId)!;
  });
  const aligned_clips = await step('align clips to events', 'tool_4 match', () => alignClips(video_clips, clip_times, selected_events, metadata));
  const story_template = await step('select narrative template', 'tool_4 select', () => selectTemplate(topic, task, entities.players.length > 0));
  const { episode_outlines, event_sequences } = await step('compose episode outline', 'tool_4 compose', () =>
    composeOutline(story_template, selected_stats, selected_events, aligned_clips, metadata, entities),
  );
  if (!episode_outlines.length) throw new Error('No episodes could be built for this insight.');
  const descs = await step('write episode descriptions and titles', 'model_3 generate', () =>
    generateEpisodeDescriptions(episode_outlines, event_sequences, selected_stats, aligned_clips, `${story_template.name} (${topic.replace('_', ' ')}, ${task.replace('_', ' ')})`),
  );
  const data_facts = await step('derive data facts', 'tool_5 extract', () =>
    episode_outlines.map((o, i) => deriveDataFact(descs[i].description, o, event_sequences[i], selected_stats)),
  );
  const chart_tables = await step('compute chart tables', 'tool_5 execute', () =>
    data_facts.map((f, i) => buildChartTable(f, event_sequences[i], selected_stats, defaultChartType(f))),
  );
  const charts = await step('render charts', 'tool_5 translate', () => chart_tables.map(renderChart));
  const texts = await step('write episode texts', 'model_3 generate', () =>
    generateEpisodeTexts(episode_outlines.map((o, i) => ({ episodeId: o.episodeId, title: descs[i].title, description: descs[i].description, fact: data_facts[i], table: chart_tables[i], sequence: event_sequences[i] }))),
  );
  const news = await step('compose news', 'tool_5 compose', () => {
    const episodes: Record<string, Episode> = {};
    episode_outlines.forEach((o, i) => {
      episodes[o.episodeId] = {
        episodeId: o.episodeId,
        outline: o,
        event_sequence: event_sequences[i],
        title: descs[i].title,
        description: descs[i].description,
        data_fact: data_facts[i],
        chart_table: chart_tables[i],
        chart: charts[i],
        text: texts[o.episodeId],
        clips: aligned_clips.filter((c) => o.clipIds.includes(c.clipId)).slice(0, 4),
        version: 1,
      };
    });
    return composeNews(null, { storyId: randomUUID().slice(0, 8), gameId, insight, meta: metadata }, episodes, episode_outlines.map((o) => o.episodeId), 'generated');
  });

  const state: StoryState = {
    news,
    selected_stats,
    entities,
    propositions,
    topic,
    task,
    story_template,
    clip_times,
    trace: trace.map((t) => ({ ...t, output: summarize(t.output) })),
    history: [{ version: news.version, change: 'generated', at: news.updatedAt }],
  };
  saveStory(state);
  job.storyId = news.storyId;
  job.status = 'done';
}

function summarize(v: unknown): unknown {
  // keep the trace readable: drop SVG and long arrays
  if (typeof v === 'string') return v.startsWith('<svg') ? '[svg]' : v;
  if (Array.isArray(v)) return v.length > 12 ? [...v.slice(0, 12).map(summarize), `… ${v.length - 12} more`] : v.map(summarize);
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) o[k] = k === 'episodes' && x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x) : summarize(x);
    return o;
  }
  return v;
}

async function withStory(storyId: string) {
  const s = getStory(storyId);
  if (!s) throw Object.assign(new Error('Story not found'), { status: 404 });
  const game = await collectGame(s.news.gameId);
  return { s, game };
}

function commit(s: StoryState, game: GameData, episodes: Record<string, Episode>, order: string[], change: string) {
  s.news = composeNews(s.news, { storyId: s.news.storyId, gameId: s.news.gameId, insight: s.news.insight, meta: game.metadata }, episodes, order, change);
  s.history.push({ version: s.news.version, change, at: s.news.updatedAt });
  saveStory(s);
  return s;
}

/** Process 4 — Edit storyline: (episodes_2)* -> [tool_5 compose] -> (reordered_news) */
export async function editStoryline(storyId: string, order: string[]) {
  const { s, game } = await withStory(storyId);
  const known = new Set(Object.keys(s.news.episodes));
  const clean = [...new Set(order)].filter((id) => known.has(id));
  if (!clean.length) throw Object.assign(new Error('A story needs at least one episode.'), { status: 400 });
  return commit(s, game, s.news.episodes, clean, 'storyline edited');
}

/** Process 5 — Revise an episode description: extract facts, execute table, translate chart, regenerate text, compose. */
export async function reviseDescription(storyId: string, episodeId: string, description: string) {
  const { s, game } = await withStory(storyId);
  const ep = s.news.episodes[episodeId];
  if (!ep) throw Object.assign(new Error('Episode not found'), { status: 404 });
  if (!description.trim()) throw Object.assign(new Error('Description cannot be empty.'), { status: 400 });
  const revised_data_fact = deriveDataFact(description, ep.outline, ep.event_sequence, s.selected_stats);
  const revised_chart_table = buildChartTable(revised_data_fact, ep.event_sequence, s.selected_stats, defaultChartType(revised_data_fact));
  const revised_chart = renderChart(revised_chart_table);
  const texts = await generateEpisodeTexts([{ episodeId, title: ep.title, description, fact: revised_data_fact, table: revised_chart_table, sequence: ep.event_sequence }]);
  const next: Episode = { ...ep, description, data_fact: revised_data_fact, chart_table: revised_chart_table, chart: revised_chart, text: texts[episodeId], version: ep.version + 1 };
  return commit(s, game, { ...s.news.episodes, [episodeId]: next }, s.news.order, `description of "${ep.title}" revised`);
}

/** Process 6 — Customize charts: settings -> execute table -> translate chart -> compose. No model call. */
export async function customizeChart(storyId: string, episodeId: string, settings: ChartSettings) {
  const { s, game } = await withStory(storyId);
  const ep = s.news.episodes[episodeId];
  if (!ep) throw Object.assign(new Error('Episode not found'), { status: 404 });
  const known = new Set(s.selected_stats.map((r) => r.id));
  const subjects = settings.subjects.filter((x) => known.has(x));
  const data_fact = deriveDataFact(ep.description, ep.outline, ep.event_sequence, s.selected_stats, { type: settings.factType, measure: settings.measure, subjects, scope: settings.scope });
  const custom_chart_table = buildChartTable(data_fact, ep.event_sequence, s.selected_stats, settings.chartType);
  const custom_chart = renderChart(custom_chart_table);
  const next: Episode = { ...ep, data_fact, chart_table: custom_chart_table, chart: custom_chart, version: ep.version + 1 };
  return commit(s, game, { ...s.news.episodes, [episodeId]: next }, s.news.order, `chart of "${ep.title}" customized`);
}
