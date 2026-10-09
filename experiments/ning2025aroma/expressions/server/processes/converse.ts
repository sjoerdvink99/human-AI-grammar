// Processes 3, 4, 5 and 6: spoken requests answered by model_4.
import {
  FOLLOWUP_EVENTS, QUERY_EVENTS,
  type AskResult, type ClipResult, type FollowupEvent, type FollowupResult, type MemoryEvent,
  type MemoryQueryResult, type QueryEvent, type RecipeKnowledge,
} from '../../shared/types';
import { callModel, obj, oneOf, str } from '../llm';
import { SYSTEM } from '../prompts';
import { composeMemory, getKnowledge, getMemory, runtime } from '../store';
import { clock, composeGroundedPrompt, fmt, matchContext, matchMemory } from '../retrieve';

const textSchema = (field: string) => ({ type: 'object', properties: { [field]: { type: 'string' } }, required: [field] });

// ---------------------------------------------------------------- process 3

/** model_4 assign: query (+ recipe_knowledge, scene_observation, session_memory_2) → event */
export async function classifyQuery(query: string, k: RecipeKnowledge, scene: string | null): Promise<QueryEvent> {
  return callModel({
    role: 'model_4',
    operation: 'assign',
    system: SYSTEM.model_4,
    prompt:
      `The cook is making "${k.title}" (${k.segments.length} recipe segments). Camera currently sees: ${scene ?? 'unknown'}.\n` +
      `They asked: "${query}"\n\nLabel the question with one event type:\n` +
      'step_navigation (what now / next / previous step), ingredient (what or how much of an ingredient), technique (how to do something), ' +
      'timing (how long / when done / doneness), troubleshooting (something went wrong), progress (what have I done / where am I), other.',
    schema: { type: 'object', properties: { event: { type: 'string', enum: [...QUERY_EVENTS] } }, required: ['event'] },
    validate: (v) => oneOf(obj(v).event, QUERY_EVENTS, 'event'),
  });
}

/** model_4 generate~: grounded_prompt → answer */
export async function answerQuestion(groundedPrompt: string): Promise<string> {
  return callModel({
    role: 'model_4',
    operation: 'generate',
    system: SYSTEM.model_4,
    prompt: `${groundedPrompt}\n\nAnswer the cook's question in at most three short spoken sentences.`,
    schema: textSchema('answer'),
    validate: (v) => str(obj(v).answer, 'answer'),
  });
}

export async function ask(sessionId: string, query: string): Promise<AskResult> {
  if (!query) throw new Error('empty query');
  const memory = getMemory(sessionId);
  const k = getKnowledge(memory.recipeId);
  const rt = runtime(sessionId);
  const event = await classifyQuery(query, k, rt.latestObservation);
  const retrieved_context = matchContext({
    query, event, knowledge: k, memory, sceneObservation: rt.latestObservation, currentSegmentId: rt.latestSegmentId,
  });
  const grounded_prompt = composeGroundedPrompt(query, event, retrieved_context);
  const answer = await answerQuestion(grounded_prompt);
  // tool_6 compose → session_memory_3
  const memory3 = composeMemory(sessionId, [
    { kind: 'question', text: query, data: { event } },
    { kind: 'answer', text: answer },
  ]);
  return { query, event, retrieved_context, grounded_prompt, answer, memory: memory3 };
}

// ---------------------------------------------------------------- process 4

/** model_4 assign: followup_text (+ answer) → followup_event */
export async function classifyFollowup(followup: string, answer: string): Promise<FollowupEvent> {
  return callModel({
    role: 'model_4',
    operation: 'assign',
    system: SYSTEM.model_4,
    prompt:
      `Your last spoken answer was: "${answer}"\nThe cook replied: "${followup}"\n\n` +
      'Label the follow-up: elaborate (wants more detail), simplify (did not understand, wants simpler words), shorten (wants it shorter), ' +
      'repeat (wants to hear it again), clarify (asks about one specific part of the answer), correct (says the answer was wrong or does not fit their situation).',
    schema: { type: 'object', properties: { followup_event: { type: 'string', enum: [...FOLLOWUP_EVENTS] } }, required: ['followup_event'] },
    validate: (v) => oneOf(obj(v).followup_event, FOLLOWUP_EVENTS, 'followup_event'),
  });
}

/** model_4 modify~: answer_1 + followup_text + followup_event (+ session_memory_3) → answer_2 */
export async function modifyAnswer(answer: string, followup: string, event: FollowupEvent, recent: MemoryEvent[]): Promise<string> {
  const guidance: Record<FollowupEvent, string> = {
    elaborate: 'Give a more detailed version (up to five sentences).',
    simplify: 'Say it again in simpler words, one idea per sentence.',
    shorten: 'Say it in one short sentence.',
    repeat: 'Repeat the answer, unchanged in meaning, clearly.',
    clarify: 'Revise the answer so the part the cook asked about is clear.',
    correct: 'Revise the answer taking the cook\'s correction into account.',
  };
  return callModel({
    role: 'model_4',
    operation: 'modify',
    system: SYSTEM.model_4,
    prompt:
      `Recent session:\n${recent.map((e) => `- ${e.kind}: ${e.text}`).join('\n') || '(none)'}\n\n` +
      `Your previous answer: "${answer}"\nThe cook's follow-up: "${followup}" (type: ${event}).\n\n${guidance[event]}`,
    schema: textSchema('answer'),
    validate: (v) => str(obj(v).answer, 'answer'),
  });
}

export async function followup(sessionId: string, followup_text: string, previous_answer: string): Promise<FollowupResult> {
  if (!followup_text || !previous_answer) throw new Error('a follow-up needs text and a previous answer');
  const memory = getMemory(sessionId);
  const followup_event = await classifyFollowup(followup_text, previous_answer);
  const answer = await modifyAnswer(previous_answer, followup_text, followup_event, memory.events.slice(-6));
  const memory3 = composeMemory(sessionId, [
    { kind: 'followup', text: followup_text, data: { followup_event } },
    { kind: 'revised_answer', text: answer },
  ]);
  return { followup_text, followup_event, previous_answer, answer, memory: memory3 };
}

// ---------------------------------------------------------------- process 5

/** model_4 generate~: memory_query + memory_evidence → memory_answer */
export async function answerFromMemory(query: string, evidence: MemoryEvent[]): Promise<string> {
  return callModel({
    role: 'model_4',
    operation: 'generate',
    system: SYSTEM.model_4,
    prompt:
      `The cook asks about their own session: "${query}"\n\nRecorded moments of the session (time, kind, content):\n` +
      (evidence.map((e) => `- [${clock(e.t)}] ${e.kind}: ${e.text}`).join('\n') || '(no recorded moments)') +
      '\n\nAnswer only from these recorded moments, mentioning roughly when things happened. If they do not tell, say you did not see it.',
    schema: textSchema('memory_answer'),
    validate: (v) => str(obj(v).memory_answer, 'memory_answer'),
  });
}

export async function memoryQuery(sessionId: string, memory_query: string): Promise<MemoryQueryResult> {
  if (!memory_query) throw new Error('empty memory query');
  const memory = getMemory(sessionId);
  const memory_evidence = matchMemory(memory_query, memory, 10);
  const memory_answer = await answerFromMemory(memory_query, memory_evidence);
  return { memory_query, memory_evidence, memory_answer };
}

// ---------------------------------------------------------------- process 6

/** model_4 match: clip_query + recipe_knowledge → clip_selection (a range of video_recipe) */
export async function matchClip(recipeId: string, clip_query: string): Promise<ClipResult> {
  if (!clip_query) throw new Error('empty clip request');
  const k = getKnowledge(recipeId);
  const outline = k.segments
    .map((s) => `[${s.id}] ${fmt(s.start)}–${fmt(s.end)} (${s.start}s–${s.end}s) said: ${s.transcript.slice(0, 200) || '-'} | shown: ${s.visual.join(' ').slice(0, 200) || '-'}`)
    .join('\n');
  const clip_selection = await callModel({
    role: 'model_4',
    operation: 'match',
    system: SYSTEM.model_4,
    prompt:
      `Recipe video "${k.title}", ${k.duration}s long, in segments:\n${outline}\n\nThe cook wants to see: "${clip_query}"\n\n` +
      'Pick the segment that best shows this. You may narrow or widen start/end (in seconds) to cover exactly the relevant moment, ' +
      'typically 5–40 seconds. reason: one short spoken sentence saying what the clip shows.',
    schema: {
      type: 'object',
      properties: { segment_id: { type: 'integer' }, start: { type: 'number' }, end: { type: 'number' }, reason: { type: 'string' } },
      required: ['segment_id', 'start', 'end', 'reason'],
    },
    validate: (v) => {
      const o = obj(v);
      const seg = k.segments.find((s) => s.id === Number(o.segment_id));
      if (!seg) throw new Error('segment_id does not exist');
      let start = Number(o.start), end = Number(o.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) { start = seg.start; end = seg.end; }
      start = Math.max(0, Math.min(start, k.duration));
      end = Math.max(start + 1, Math.min(end, k.duration));
      return { segment_id: seg.id, start, end, reason: str(o.reason, 'reason') };
    },
  });
  return { clip_query, clip_selection };
}
