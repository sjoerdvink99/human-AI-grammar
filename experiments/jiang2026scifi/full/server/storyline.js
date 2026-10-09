// Consistency Generator (process 4):
//   [model_1 generate]~ → storyline_candidates_1*
//   [model_2 evaluate]~ → consistency_assessment_1
//   [tool execute]      → regenerate candidates scoring below threshold (loop back to frame + settings)
import { callModel } from './llm.js';

export const THRESHOLD = 5;
export const MAX_ROUNDS = 4;
export const CONSISTENCY_TAGS = ['internal', 'temporal'];

export function normalizeStorylineSettings(s = {}) {
  const focus = Array.isArray(s.focus) ? s.focus.filter((t) => CONSISTENCY_TAGS.includes(t)) : [];
  const requirements = typeof s.requirements === 'string' ? s.requirements.trim().slice(0, 1000) : '';
  const count = Math.min(5, Math.max(1, Number.parseInt(s.count, 10) || 3));
  return { focus: focus.length ? focus : [...CONSISTENCY_TAGS], requirements, count };
}

const fmtBlock = (b) => `- ${b.title || '(untitled)'}${b.tags?.length ? ` [${b.tags.join(', ')}]` : ''}: ${b.text || ''}${b.relation ? ` (relation: ${b.relation})` : ''}`;

export function frameText(frame) {
  return [
    'Worldbuilding constraints linked to this story point (internal consistency):',
    ...(frame.worldbuilding.length ? frame.worldbuilding.map(fmtBlock) : ['- (none linked)']),
    '',
    'Preceding story events, in chronological order (temporal consistency):',
    ...(frame.preceding.length ? frame.preceding.map(fmtBlock) : ['- (none; this is the start)']),
    '',
    `Current story block to develop: ${frame.target.title || '(untitled)'}: ${frame.target.text || '(empty)'}`,
    '',
    'Following story events, nearest first (temporal consistency):',
    ...(frame.following.length ? frame.following.map(fmtBlock) : ['- (none; this is the end so far)']),
  ].join('\n');
}

const settingsText = (s) => [
  `Consistency focus: ${s.focus.join(' and ')}`,
  s.requirements ? `Writer requirements: ${s.requirements}` : 'Writer requirements: none',
].join('\n');

const str = (x) => typeof x === 'string' && x.trim().length > 0;

/** [model_1 generate]~ consistency_frame_1 + storyline_settings_1 → storyline_candidates_1* */
export async function generateStorylineCandidates(frame, settings, n) {
  const r = await callModel({
    role: 'model_1',
    system: 'You are model_1, a science-fiction story development assistant. You propose storyline events that ' +
      'obey the established worldbuilding and connect the preceding and following events. Reply only with JSON.',
    schema: {
      type: 'object',
      properties: {
        candidates: {
          type: 'array',
          items: {
            type: 'object',
            properties: { title: { type: 'string' }, text: { type: 'string' } },
            required: ['title', 'text'],
          },
        },
      },
      required: ['candidates'],
    },
    prompt: [
      `Propose ${n} distinct storyline ideas for the current story block. Each must follow from the preceding`,
      'events, set up the following events, and respect every worldbuilding constraint. Each text is 2-4 sentences',
      'describing what happens; the title is a short event name.',
      '',
      frameText(frame),
      '',
      settingsText(settings),
    ].join('\n'),
  });
  const list = (r?.candidates || []).filter((c) => c && str(c.title) && str(c.text))
    .map((c) => ({ title: c.title.trim(), text: c.text.trim() }));
  if (!list.length) throw new Error('model_1 returned no storyline candidates');
  return list.slice(0, n);
}

/** [model_2 evaluate]~ frame + settings + candidates → consistency_assessment_1 (one entry per candidate) */
export async function evaluateConsistency(frame, settings, candidates) {
  const r = await callModel({
    role: 'model_2',
    system: 'You are model_2, a strict continuity editor. You judge storyline ideas only for consistency, not for ' +
      'quality or originality. Scores: 1 = flatly contradicts, 4 = loosely compatible with gaps, 7 = fully ' +
      'consistent and well-motivated. Reply only with JSON.',
    schema: {
      type: 'object',
      properties: {
        assessments: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              index: { type: 'integer' },
              internal: { type: 'integer', minimum: 1, maximum: 7 },
              internalJustification: { type: 'string' },
              temporal: { type: 'integer', minimum: 1, maximum: 7 },
              temporalJustification: { type: 'string' },
            },
            required: ['index', 'internal', 'internalJustification', 'temporal', 'temporalJustification'],
          },
        },
      },
      required: ['assessments'],
    },
    prompt: [
      'Score each candidate on a 1-7 scale for:',
      '- internal consistency: does it obey the linked worldbuilding constraints?',
      '- temporal consistency: does it follow from the preceding events and lead plausibly into the following ones?',
      'Give a one or two sentence justification for each score. Use the candidate index given.',
      '',
      frameText(frame),
      '',
      settingsText(settings),
      '',
      'Candidates:',
      ...candidates.map((c, i) => `[${i}] ${c.title}: ${c.text}`),
    ].join('\n'),
  });
  return validateAssessment(r?.assessments, candidates.length);
}

export function validateAssessment(list, n) {
  const clamp = (x) => Math.min(7, Math.max(1, Math.round(Number(x)) || 1));
  const byIndex = new Map();
  for (const a of Array.isArray(list) ? list : []) {
    const i = Number(a?.index);
    if (Number.isInteger(i) && i >= 0 && i < n && !byIndex.has(i)) {
      byIndex.set(i, {
        internal: clamp(a.internal),
        internalJustification: String(a.internalJustification || ''),
        temporal: clamp(a.temporal),
        temporalJustification: String(a.temporalJustification || ''),
      });
    }
  }
  if (byIndex.size !== n) throw new Error(`model_2 assessed ${byIndex.size} of ${n} candidates`);
  return [...Array(n).keys()].map((i) => byIndex.get(i));
}

/** Pass if every focused dimension meets the threshold. */
export function passes(assessment, settings) {
  return settings.focus.every((dim) => assessment[dim] >= THRESHOLD);
}

/**
 * [tool execute] generation orchestration: generate, evaluate, keep passing candidates,
 * and regenerate the rest from consistency_frame + storyline_settings until enough pass
 * or MAX_ROUNDS is reached. Every round is reported through onEvent.
 */
export async function runConsistencyLoop(frame, rawSettings, onEvent = () => {}, deps = {}) {
  const settings = normalizeStorylineSettings(rawSettings);
  const gen = deps.generate || generateStorylineCandidates;
  const evalFn = deps.evaluate || evaluateConsistency;
  const accepted = [];
  const rounds = [];
  for (let round = 1; round <= MAX_ROUNDS && accepted.length < settings.count; round++) {
    const need = settings.count - accepted.length;
    onEvent({ type: 'status', round, message: `Round ${round}: model_1 generating ${need} candidate(s)…` });
    const candidates = await gen(frame, settings, need);
    onEvent({ type: 'status', round, message: `Round ${round}: model_2 scoring consistency…` });
    let assessment;
    try {
      assessment = await evalFn(frame, settings, candidates);
    } catch (e) {
      assessment = await evalFn(frame, settings, candidates); // one retry on malformed evaluation
    }
    const scored = candidates.map((c, i) => ({ ...c, assessment: assessment[i], round, passed: passes(assessment[i], settings) }));
    for (const s of scored) if (s.passed) accepted.push(s);
    rounds.push({ round, candidates: scored });
    onEvent({ type: 'round', round, candidates: scored });
  }
  const result = {
    settings,
    threshold: THRESHOLD,
    accepted: accepted.slice(0, settings.count),
    rounds,
    exhausted: accepted.length < settings.count,
  };
  onEvent({ type: 'done', result });
  return result;
}
