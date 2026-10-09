// Processes 2, 4, 5, 6 orchestrated in design order. Each step is traced with its design name.
import { randomUUID } from 'node:crypto';
import type { ChartSettings, DataFact, Episode, News, StoryContext, TraceStep } from '../shared/types.ts';
import { loadGame } from './tools/tool1_game.ts';
import { extractEntities } from './models/model1_entities.ts';
import { decompose } from './tools/tool2_decompose.ts';
import { assignLabels } from './models/model2_labels.ts';
import { composeOutlines, extractData, matchClips, selectTemplate } from './tools/tool4_story.ts';
import { extractClipTimes } from './tools/tool3_clips.ts';
import { generateDescriptions, generateEpisodeTexts } from './models/model3_writer.ts';
import { executeFact, executeFacts, extractFacts } from './tools/tool5_facts.ts';
import { translateChart, translateCharts } from './tools/tool5_charts.ts';
import { buildEpisodes, composeNews } from './tools/tool5_compose.ts';

export type Emit = (t: TraceStep) => void;

interface Story { context: StoryContext; versions: Record<string, number> }
const stories = new Map<string, Story>();

function nextVersion(storyId: string, base: string): string {
  const s = stories.get(storyId)!;
  s.versions[base] = (s.versions[base] ?? 0) + 1;
  return `${base}_${s.versions[base]}`;
}

async function step<T>(emit: Emit, name: string, actor: string, output: string, fn: () => Promise<T> | T): Promise<T> {
  const t0 = Date.now();
  const data = await fn();
  emit({ step: name, actor, output, data, ms: Date.now() - t0 });
  return data;
}

/** Process 2: insight -> news */
export async function runStory(gameId: string, insight: string, emit: Emit): Promise<{ news: News; context: StoryContext }> {
  const game = loadGame(gameId); // box_scores_1, events_1, metadata_1, video_clips_1 from process 1
  emit({ step: 'human specify', actor: 'human', output: 'insight_1', data: insight, ms: 0 });
  const entities = await step(emit, 'model_1 extract', 'model', 'entities_1', () => extractEntities(insight, game));
  const propositions = await step(emit, 'tool_2 decompose', 'tool', 'propositions_1*', () => decompose(insight, entities, game));
  const labels = await step(emit, 'model_2 assign', 'model', 'topic_1 + task_1', () => assignLabels(propositions, entities, game));
  const { selected_stats, selected_events } = await step(emit, 'tool_4 extract', 'tool', 'selected_stats_1 + selected_events_1',
    () => extractData(game, entities, labels.topic));
  const clip_times = await step(emit, 'tool_3 extract', 'tool', 'clip_times_1*', () => extractClipTimes(selected_events, game.video_clips));
  const aligned_clips = await step(emit, 'tool_4 match', 'tool', 'aligned_clips_1*', () => matchClips(clip_times, game.video_clips));
  const story_template = await step(emit, 'tool_4 select', 'tool', 'story_template_1', () => selectTemplate(labels.topic, labels.task));
  const { episode_outlines, event_sequences } = await step(emit, 'tool_4 compose', 'tool', 'episode_outlines_1* + event_sequences_1*',
    () => composeOutlines(story_template, selected_events, entities, aligned_clips, game.events));
  const { titles, descriptions } = await step(emit, 'model_3 generate', 'model', 'episode_descriptions_1* + episode_titles_1*',
    () => generateDescriptions(episode_outlines, event_sequences, selected_stats));
  const data_facts = await step(emit, 'tool_5 extract', 'tool', 'data_facts_1*', () => extractFacts(descriptions, event_sequences, selected_stats));
  const chart_tables = await step(emit, 'tool_5 execute', 'tool', 'chart_tables_1*', () => executeFacts(data_facts, event_sequences, selected_stats));
  const charts = await step(emit, 'tool_5 translate', 'tool', 'charts_1*', () => translateCharts(chart_tables));
  const episode_texts = await step(emit, 'model_3 generate', 'model', 'episode_texts_1*',
    () => generateEpisodeTexts(titles.map((title, i) => ({ index: i, title, description: descriptions[i], fact: data_facts[i], chart: charts[i] }))));

  const storyId = randomUUID();
  const context: StoryContext = { gameId, selected_stats, event_sequences, episode_outlines };
  stories.set(storyId, { context, versions: {} });
  const clipById = new Map(aligned_clips.map((c) => [c.id, c]));
  const news = await step(emit, 'tool_5 compose', 'tool', 'news_1 + episodes_1*', () => {
    const episodes = buildEpisodes({
      titles, descriptions, texts: episode_texts, charts, facts: data_facts, tables: chart_tables,
      clips: episode_outlines.map((o) => clipById.get(o.clipId) ?? aligned_clips[0]),
      settings: charts.map((_, i) => ({ episode: i })), sequences: event_sequences,
    });
    return composeNews(nextVersion(storyId, 'news'), { storyId, gameId, insight, topic: labels.topic, task: labels.task, headline: story_template.name }, episodes);
  });
  return { news, context };
}

function getStory(news: News): Story {
  const s = news.storyId && stories.get(news.storyId);
  if (!s) throw new Error('Story context not found (server restarted?). Generate the news again.');
  return s;
}
const baseOf = (n: News) => ({ storyId: n.storyId, gameId: n.gameId, insight: n.insight, topic: n.topic, task: n.task, headline: n.headline });
type NewsWithId = News;

/** Process 4: episodes_1* -> episodes_2* (human reorder) -> reordered_news */
export function reorderNews(news: NewsWithId, order: string[]): NewsWithId {
  getStory(news);
  const byId = new Map(news.episodes.map((e) => [e.id, e]));
  if (order.length !== news.episodes.length || order.some((id) => !byId.has(id))) throw new Error('order must list every episode id once');
  const episodes_2 = order.map((id) => byId.get(id)!);
  return composeNews(nextVersion(news.storyId, 'reordered_news'), baseOf(news), episodes_2);
}

/** Process 5: episode_descriptions_2* -> revised facts/tables/charts/texts -> episode_revised_news */
export async function reviseDescriptions(news: NewsWithId, edits: Record<string, string>, emit: Emit): Promise<NewsWithId> {
  const { context } = getStory(news);
  const changed = news.episodes.filter((e) => edits[e.id] !== undefined && edits[e.id].trim() && edits[e.id].trim() !== e.description);
  if (!changed.length) throw new Error('No description was changed');
  const descriptions_2 = changed.map((e) => edits[e.id].trim());
  emit({ step: 'human modify', actor: 'human', output: 'episode_descriptions_2*', data: descriptions_2, ms: 0 });
  const seqs = changed.map((e) => context.event_sequences[e.index] ?? e.events);
  const revised_data_facts = await step(emit, 'tool_5 extract', 'tool', 'revised_data_facts_1*', () =>
    extractFacts(descriptions_2, seqs, context.selected_stats).map((f, i) => ({ ...f, episode: changed[i].index })));
  const revised_chart_tables = await step(emit, 'tool_5 execute', 'tool', 'revised_chart_tables_1*', () =>
    revised_data_facts.map((f, i) => executeFact(f, seqs[i], context.selected_stats)));
  const revised_charts = await step(emit, 'tool_5 translate', 'tool', 'revised_charts_1*', () => translateCharts(revised_chart_tables));
  const revised_texts = await step(emit, 'model_3 generate', 'model', 'revised_episode_texts_1*', () =>
    generateEpisodeTexts(changed.map((e, i) => ({ index: e.index, title: e.title, description: descriptions_2[i], fact: revised_data_facts[i], chart: revised_charts[i] }))));
  return step(emit, 'tool_5 compose', 'tool', 'episode_revised_news_1', () => {
    const rebuilt = buildEpisodes({
      titles: changed.map((e) => e.title), descriptions: descriptions_2, texts: revised_texts, clips: changed.map((e) => e.clip),
      charts: revised_charts, facts: revised_data_facts, tables: revised_chart_tables, settings: changed.map((e) => ({ episode: e.index })), sequences: seqs,
    });
    const replaced = new Map(changed.map((e, i) => [e.id, { ...rebuilt[i], id: e.id, index: e.index }]));
    const episodes: Episode[] = news.episodes.map((e) => replaced.get(e.id) ?? e);
    return composeNews(nextVersion(news.storyId, 'episode_revised_news'), baseOf(news), episodes);
  });
}

/** Process 6: data_facts_2* + chart_settings_1 -> custom chart tables/charts -> chart_customized_news */
export function customizeCharts(news: NewsWithId, edits: { episodeId: string; fact: DataFact; settings: ChartSettings }[], emit: Emit): NewsWithId {
  const { context } = getStory(news);
  const byId = new Map(edits.map((e) => [e.episodeId, e]));
  emit({ step: 'human modify', actor: 'human', output: 'data_facts_2* + chart_settings_1', data: edits, ms: 0 });
  const allowedSubjects = new Set(context.selected_stats.map((s) => s.player));
  const episodes = news.episodes.map((ep) => {
    const edit = byId.get(ep.id);
    if (!edit) return ep;
    const fact: DataFact = { ...edit.fact, episode: ep.index, subjects: edit.fact.subjects.filter((s) => allowedSubjects.has(s)) };
    if (!fact.subjects.length) throw new Error(`Episode "${ep.title}": choose at least one subject from the selected stats`);
    const table = executeFact(fact, ep.events, context.selected_stats, edit.settings.kind); // tool_5 execute -> custom_chart_tables_1
    const chart = translateChart(table, edit.settings); // tool_5 translate -> custom_charts_1
    const warnings = ep.warnings.filter((w) => !w.startsWith('Narration was written'));
    if (JSON.stringify(fact) !== JSON.stringify(ep.fact)) warnings.push('Narration was written for the previous data fact; check it still matches the chart.');
    return { ...ep, fact, table, chart, settings: edit.settings, warnings };
  });
  emit({ step: 'tool_5 execute + translate', actor: 'tool', output: 'custom_chart_tables_1* + custom_charts_1*', data: episodes.filter((e) => byId.has(e.id)).map((e) => e.chart), ms: 0 });
  const out = composeNews(nextVersion(news.storyId, "chart_customized_news"), baseOf(news), episodes);
  emit({ step: 'tool_5 compose', actor: 'tool', output: 'chart_customized_news_1', data: out.version, ms: 0 });
  return out;
}
