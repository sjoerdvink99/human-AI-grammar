// Deterministic tools from the design:
//   tool_1 = video preprocessing and information compilation (server half)
//   tool_6 = session history storage and retrieval

// ---------------------------------------------------------------- tool_1 extract (transcript)

const toSec = (ts) => {
  const m = ts.trim().replace(',', '.').split(':').map(Number);
  return m.length === 3 ? m[0] * 3600 + m[1] * 60 + m[2] : m[0] * 60 + m[1];
};

/** Parse WebVTT or SRT caption text into cues {start,end,text}. */
export function parseCaptions(text) {
  const cues = [];
  const blocks = String(text).replace(/\r/g, '').split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const start = toSec(a), end = toSec(b.trim().split(/\s+/)[0]);
    const body = lines.slice(i + 1).join(' ')
      .replace(/<[^>]+>/g, '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (body && Number.isFinite(start) && Number.isFinite(end)) cues.push({ start, end, text: body });
  }
  // Auto-generated captions often repeat the previous line; drop exact rolling duplicates.
  const out = [];
  for (const c of cues) {
    const prev = out[out.length - 1];
    if (prev && prev.text === c.text) { prev.end = c.end; continue; }
    if (prev && c.text.startsWith(prev.text) && c.start - prev.end < 0.5) { prev.text = c.text; prev.end = c.end; continue; }
    out.push(c);
  }
  return out;
}

/**
 * transcript: split timed cues into sentence-level segments.
 * Word times are interpolated inside each cue; sentences end on . ? ! or
 * after 20 s / 45 words when the source has no punctuation.
 */
export function tool1_segmentTranscript(cues) {
  const words = [];
  for (const c of cues) {
    const ws = String(c.text).trim().split(/\s+/).filter(Boolean);
    const dur = Math.max(0.01, (c.end ?? c.start) - c.start);
    ws.forEach((w, k) => words.push({ w, t0: c.start + (dur * k) / ws.length, t1: c.start + (dur * (k + 1)) / ws.length }));
  }
  const sentences = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    sentences.push({
      index: sentences.length,
      start: +cur[0].t0.toFixed(2),
      end: +cur[cur.length - 1].t1.toFixed(2),
      text: cur.map((x) => x.w).join(' '),
    });
    cur = [];
  };
  for (let i = 0; i < words.length; i++) {
    const x = words[i];
    const gap = cur.length ? x.t0 - cur[cur.length - 1].t1 : 0;
    if (cur.length && (gap > 1.5 || x.t0 - cur[0].t0 > 20 || cur.length >= 45)) flush();
    cur.push(x);
    if (/[.?!]["')\]]?$/.test(x.w) && cur.length >= 3) flush();
  }
  flush();
  return sentences;
}

// ---------------------------------------------------------------- tool_1 compose (recipe)

/** recipe_knowledge: combine transcript, visual and sound descriptions into one record. */
export function tool1_composeRecipe({ title, duration, transcript, visual_descriptions, sound_descriptions, keyframes, ingredients }) {
  const steps = transcript.map((s, i) => ({
    index: s.index,
    start: s.start,
    end: s.end,
    text: s.text,
    visual: visual_descriptions?.[i] ?? '',
    sound: sound_descriptions?.[i] ?? '',
    keyframe: keyframes?.[i] ?? null,
  }));
  return {
    title: title || 'Untitled recipe',
    duration: duration ?? (steps.length ? steps[steps.length - 1].end : 0),
    ingredients: [...new Set((ingredients || []).map((x) => String(x).toLowerCase().trim()).filter(Boolean))],
    steps,
    created: new Date().toISOString(),
  };
}

/** Compact text form of the recipe for prompts (no file paths). */
export function recipeToText(recipe, { steps } = {}) {
  const list = steps || recipe.steps;
  const lines = [`Recipe: ${recipe.title}`];
  if (recipe.ingredients?.length) lines.push(`Ingredients seen in the video: ${recipe.ingredients.join(', ')}`);
  for (const s of list) {
    lines.push(`Step ${s.index} [${fmt(s.start)}-${fmt(s.end)}]: "${s.text}"` +
      (s.visual ? `\n   Seen: ${s.visual}` : '') + (s.sound ? `\n   Heard: ${s.sound}` : ''));
  }
  return lines.join('\n');
}
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// ---------------------------------------------------------------- tool_6 session memory

export function createSession(id, recipeId) {
  return { id, recipeId, created: new Date().toISOString(), version: 1, scene_observation: '', last_alignment: null, last_alert: null, entries: [] };
}

const nowEntry = (session) => ({
  id: `e${session.entries.length + 1}`,
  t: new Date().toISOString(),
  elapsed_s: Math.round((Date.now() - Date.parse(session.created)) / 1000),
});

/** tool_6 compose (process 2): record an observation and its alignment. session_memory_n → n+1 */
export function tool6_composeObservation(session, scene_observation, alignment) {
  session.entries.push({ ...nowEntry(session), kind: 'observation', text: scene_observation, alignment });
  session.scene_observation = scene_observation;
  session.last_alignment = alignment;
  session.version += 1;
  return session;
}

/** tool_6 compose (processes 3 and 4): record a conversation turn. */
export function tool6_composeConversation(session, { thread_id, role, text, event }) {
  session.entries.push({ ...nowEntry(session), kind: 'conversation', thread_id, role, text, event });
  session.version += 1;
  return session;
}

const STOP = new Set('a an the and or but of to in on at for with is are was were be been it this that i my me we you your do does did have has had can could should would will what when where how why which who there here now just so if then than too very not no yes ok okay about from up down out into over again'.split(' '));
export function tokenize(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => w.replace(/(ing|ed|es|s)$/, '') || w);
}

/**
 * tool_6 match: retrieve session entries relevant to a query.
 * Score = keyword overlap + small recency bonus. Event types that are about the
 * current state of the food always get the most recent observations.
 */
export function tool6_match(session, query, event, { k = 8 } = {}) {
  const q = new Set(tokenize(query));
  const n = session.entries.length;
  const scored = session.entries.map((e, i) => {
    const toks = tokenize(e.text);
    const overlap = toks.filter((t) => q.has(t)).length;
    return { e, score: overlap + 0.5 * (i / Math.max(1, n)) };
  });
  const top = scored.filter((s) => s.score >= 1).sort((a, b) => b.score - a.score).slice(0, k).map((s) => s.e);
  const recentObs = session.entries.filter((e) => e.kind === 'observation').slice(-3);
  const recentConv = session.entries.filter((e) => e.kind === 'conversation').slice(-4);
  const wantsState = ['doneness_check', 'sensory_description', 'recipe_step', 'memory'].includes(event);
  const pick = new Map();
  for (const e of [...top, ...(wantsState ? recentObs : recentObs.slice(-1)), ...recentConv]) pick.set(e.id, e);
  const history = [...pick.values()].sort((a, b) => a.elapsed_s - b.elapsed_s || a.id.localeCompare(b.id, 'en', { numeric: true }));
  return {
    history: history.map(entryToBrief),
    current_step: session.last_alignment?.step_index ?? null,
  };
}

export const entryToBrief = (e) => ({
  at: `${Math.floor(e.elapsed_s / 60)}m${String(e.elapsed_s % 60).padStart(2, '0')}s into session`,
  kind: e.kind,
  ...(e.role ? { role: e.role } : {}),
  text: e.text,
  ...(e.alignment ? { step_index: e.alignment.step_index, status: e.alignment.status } : {}),
});

// ---------------------------------------------------------------- tool_1 compose (grounded prompt)

const EVENT_GUIDANCE = {
  recipe_step: 'The cook asks what to do or where they are in the recipe. Identify the current step from the observation and history, and say the next concrete action.',
  ingredient: 'The cook asks about an ingredient (which, how much, where it is used). Use quantities from the transcript; say if the video does not state them.',
  doneness_check: 'The cook asks whether something is ready or looks right. Compare the camera observation with what the video shows and sounds like at that step, and give non-visual cues (sound, smell, texture, time) to confirm.',
  sensory_description: 'The cook describes what they hear, smell, feel, or taste. Interpret it against the recipe at the current step and say what it means and what to do next.',
  technique: 'The cook asks how to perform a technique. Explain it step by step with non-visual, tactile, and safety-aware cues.',
  safety: 'The cook asks about safety. Be precise, cautious, and give immediate actions first.',
  other: 'Answer the question helpfully using the recipe and the current situation.',
};

/** grounded_prompt: state-specific prompt from recipe knowledge, current observation, and history. */
export function tool1_composeGroundedPrompt({ recipe, scene_observation, query, event, retrieved_context }) {
  const cur = retrieved_context.current_step;
  const qTok = new Set(tokenize(query));
  const relevant = recipe.steps.filter((s) =>
    (cur != null && Math.abs(s.index - cur) <= 1) ||
    tokenize(`${s.text} ${s.visual}`).some((t) => qTok.has(t)));
  const stepsForPrompt = relevant.length ? relevant.slice(0, 12) : recipe.steps.slice(0, 12);
  return [
    `REQUEST TYPE: ${event}`,
    `GUIDANCE: ${EVENT_GUIDANCE[event] || EVENT_GUIDANCE.other}`,
    '',
    `RECIPE (relevant steps${cur != null ? `; the cook currently seems to be at step ${cur}` : ''}):`,
    recipeToText(recipe, { steps: stepsForPrompt }),
    '',
    `CURRENT CAMERA OBSERVATION: ${scene_observation || '(no camera observation available)'}`,
    '',
    'SESSION HISTORY (relevant past observations and conversation):',
    retrieved_context.history.length ? retrieved_context.history.map((h) => `- [${h.at}] ${h.kind}${h.role ? `/${h.role}` : ''}: ${h.text}`).join('\n') : '- (none)',
    '',
    `COOK'S QUESTION: "${query}"`,
  ].join('\n');
}
