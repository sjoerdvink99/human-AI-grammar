// Process 2: recipe_knowledge + camera_stream + session_memory_1
//   → [model_3 extract]~ scene_observation → [model_3 evaluate] alignment → [tool_6 compose] session_memory_2
//   → [model_4 generate]~ alert → (client) [tool_4 translate] alert_audio
import { ALIGNMENT_STATUSES, type Alignment, type ObserveResult, type RecipeKnowledge, type SessionMemory } from '../../shared/types';
import { callModel, obj, oneOf, str } from '../llm';
import { SYSTEM } from '../prompts';
import { composeMemory, getKnowledge, getMemory, runtime } from '../store';
import { clock, fmt } from '../retrieve';

function recipeOutline(k: RecipeKnowledge) {
  return k.segments
    .map((s) => `[${s.id}] ${fmt(s.start)}–${fmt(s.end)} said: ${s.transcript.slice(0, 220) || '-'} | shown: ${s.visual.join(' ').slice(0, 220) || '-'} | heard: ${s.sound.join(' ').slice(0, 80) || '-'}`)
    .join('\n');
}

function recentMemory(m: SessionMemory, n = 10) {
  return m.events.slice(-n).map((e) => `- [${clock(e.t)}] ${e.kind}: ${e.text}`).join('\n') || '(nothing yet)';
}

/** model_3 extract~: camera frame → scene_observation */
export async function observeScene(framePath: string, k: RecipeKnowledge): Promise<string> {
  return callModel({
    role: 'model_3',
    operation: 'extract',
    system: SYSTEM.model_3,
    prompt:
      `The cook is following the recipe "${k.title}". Look at the current camera frame and describe in two or three sentences what is on the workspace ` +
      'and what the cook is doing: ingredients present and their state (raw, cut, cooked, browned…), cookware, whether heat appears on, and hands/actions. ' +
      'If the frame does not show a kitchen workspace, say what it shows instead.',
    images: [framePath],
    schema: { type: 'object', properties: { scene_observation: { type: 'string' } }, required: ['scene_observation'] },
    validate: (v) => str(obj(v).scene_observation, 'scene_observation'),
  });
}

/** model_3 evaluate: scene_observation vs recipe_knowledge (+ session_memory) → alignment */
export async function evaluateAlignment(observation: string, k: RecipeKnowledge, m: SessionMemory, previousSegment: number | null): Promise<Alignment> {
  const ids = k.segments.map((s) => s.id);
  return callModel({
    role: 'model_3',
    operation: 'evaluate',
    system: SYSTEM.model_3,
    prompt:
      `Recipe "${k.title}" as segments of the video:\n${recipeOutline(k)}\n\n` +
      `What happened so far in this session:\n${recentMemory(m)}\n\n` +
      `Segment matched last time: ${previousSegment ?? 'none'}\n` +
      `Current camera observation: ${observation}\n\n` +
      'Decide which recipe segment the cook is at, and whether what you see agrees with the recipe. ' +
      'status: on_track (matches the expected step), deviation (something differs from the recipe: wrong ingredient, wrong amount, wrong heat, a skipped step, a safety issue), ' +
      'ahead / behind (doing a later / earlier step than expected), unclear (cannot tell). ' +
      'needs_alert is true only if the cook should be told something now (a deviation, a safety issue, or the current step looks finished and the next one should start). ' +
      'issues lists concrete problems (empty if none).',
    schema: {
      type: 'object',
      properties: {
        matched_segment_id: { type: ['integer', 'null'] },
        status: { type: 'string', enum: [...ALIGNMENT_STATUSES] },
        issues: { type: 'array', items: { type: 'string' } },
        needs_alert: { type: 'boolean' },
        rationale: { type: 'string' },
      },
      required: ['matched_segment_id', 'status', 'issues', 'needs_alert', 'rationale'],
    },
    validate: (v) => {
      const o = obj(v);
      const seg = o.matched_segment_id == null ? null : Number(o.matched_segment_id);
      return {
        matched_segment_id: seg != null && ids.includes(seg) ? seg : null,
        status: oneOf(o.status, ALIGNMENT_STATUSES, 'status'),
        issues: Array.isArray(o.issues) ? o.issues.map((x) => String(x)).filter(Boolean) : [],
        needs_alert: o.needs_alert === true,
        rationale: typeof o.rationale === 'string' ? o.rationale : '',
      };
    },
  });
}

/** model_4 generate~: recipe_knowledge + scene_observation + alignment + session_memory_2 → alert */
export async function generateAlert(observation: string, alignment: Alignment, k: RecipeKnowledge, m: SessionMemory): Promise<string> {
  const seg = k.segments.find((s) => s.id === alignment.matched_segment_id);
  const next = seg ? k.segments.find((s) => s.id === seg.id + 1) : undefined;
  return callModel({
    role: 'model_4',
    operation: 'generate',
    system: SYSTEM.model_4,
    prompt:
      `Recipe: "${k.title}". The camera sees: ${observation}\n` +
      `Assessment: ${alignment.status}. Issues: ${alignment.issues.join('; ') || 'none'}. Reason: ${alignment.rationale}\n` +
      (seg ? `Current recipe segment ${seg.id}: ${seg.transcript} / ${seg.visual.join(' ')}\n` : '') +
      (next ? `Next recipe segment ${next.id}: ${next.transcript} / ${next.visual.join(' ')}\n` : '') +
      `Recent session:\n${recentMemory(m, 6)}\n\n` +
      'Write one short spoken alert (max 25 words) telling the cook what to notice or do now. Do not greet.',
    schema: { type: 'object', properties: { alert: { type: 'string' } }, required: ['alert'] },
    validate: (v) => {
      const a = str(obj(v).alert, 'alert');
      if (a.split(/\s+/).length > 45) throw new Error('alert too long');
      return a;
    },
  });
}

export async function runMonitorCycle(sessionId: string, framePath: string): Promise<ObserveResult> {
  const memory1 = getMemory(sessionId);
  const k = getKnowledge(memory1.recipeId);
  const rt = runtime(sessionId);
  const scene_observation = await observeScene(framePath, k);
  const alignment = await evaluateAlignment(scene_observation, k, memory1, rt.latestSegmentId);
  // tool_6 compose → session_memory_2
  const memory2 = composeMemory(sessionId, [
    {
      kind: 'observation',
      text: `${scene_observation} [${alignment.status}${alignment.matched_segment_id ? `, segment ${alignment.matched_segment_id}` : ''}${alignment.issues.length ? `; issues: ${alignment.issues.join('; ')}` : ''}]`,
      data: { alignment },
    },
  ]);
  rt.latestObservation = scene_observation;
  if (alignment.matched_segment_id != null) rt.latestSegmentId = alignment.matched_segment_id;

  // Alert only when the evaluation asks for one; suppress repeats within 90 s.
  let alert: string | null = null;
  if (alignment.needs_alert) {
    const candidate = await generateAlert(scene_observation, alignment, k, memory2);
    const recent = rt.lastAlert && Date.now() - rt.lastAlert.at < 90_000;
    if (!(recent && similar(candidate, rt.lastAlert!.text))) {
      alert = candidate;
      rt.lastAlert = { text: candidate, at: Date.now() };
    }
  }
  return { scene_observation, alignment, alert, memory: memory2 };
}

function similar(a: string, b: string) {
  const ta = new Set(a.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
  const tb = new Set(b.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter++;
  return inter / Math.max(1, Math.min(ta.size, tb.size)) > 0.6;
}
