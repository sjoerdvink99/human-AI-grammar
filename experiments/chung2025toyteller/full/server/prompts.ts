// One prompt + validator per model operation in design.json.
import { ACTIONS, ACTION_NAMES, ActionVector, topActions, vectorFromWeights } from '../shared/actions.ts';
import { motionFeatures, resampleKeypoints, toKeypoints, NarrationPrompt } from '../shared/tools.ts';
import { CharId, Point, Setting, Track, UserMotion } from '../shared/types.ts';
import { callModel, callModelJson } from './model.ts';

const vocab = ACTIONS.map((a) => `- ${a.name}: ${a.gloss}`).join('\n');
const fmtVec = (v: ActionVector) =>
  JSON.stringify(Object.fromEntries(ACTION_NAMES.map((n, i) => [n, Math.round(v[i] * 100) / 100])));

const str = (v: unknown, max: number, fallback = '') =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback;

const COORDS =
  'Coordinates are normalized: x from 0 (left) to 1 (right), y from 0 (top) to 1 (bottom). Keep all points between 0.05 and 0.95.';

// ───────────── model_6 expand (process 1): setting_1 → setting_2 ─────────────
export async function expandSetting(setting: Setting): Promise<Setting> {
  return callModelJson(
    {
      role: 'model_6 expand',
      system:
        'You help authors set up a short visual story with exactly two characters, shown as symbols that move on a 2D stage. Return only JSON.',
      prompt: `Complete and enrich this story setting. Keep everything the author already wrote (you may polish it lightly); invent what is empty. Descriptions should be vivid but short (1-2 sentences each), and suggest how each character tends to move.

Current setting (JSON):
${JSON.stringify({ title: setting.title, scene: setting.scene, A: { name: setting.characters.A.name, description: setting.characters.A.description }, B: { name: setting.characters.B.name, description: setting.characters.B.description } }, null, 2)}

Return JSON: {"title": string, "scene": string, "A": {"name": string, "description": string}, "B": {"name": string, "description": string}}`,
    },
    (o) => {
      const a = (o.A ?? {}) as Record<string, unknown>;
      const b = (o.B ?? {}) as Record<string, unknown>;
      const next: Setting = {
        title: str(o.title, 80, setting.title),
        scene: str(o.scene, 600, setting.scene),
        characters: {
          A: { ...setting.characters.A, name: str(a.name, 40, setting.characters.A.name), description: str(a.description, 400, setting.characters.A.description) },
          B: { ...setting.characters.B, name: str(b.name, 40, setting.characters.B.name), description: str(b.description, 400, setting.characters.B.description) },
        },
      };
      if (!next.characters.A.name || !next.characters.B.name) throw new Error('both characters need names');
      return next;
    },
  );
}

// ───────────── model_7 generate (process 2): setting_1 → portraits_1* ─────────────
export function sanitizeSvg(raw: string): string {
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('no <svg> element in output');
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
  if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (svg.length > 60_000) throw new Error('svg too large');
  return svg;
}

export async function generatePortrait(setting: Setting, c: CharId): Promise<string> {
  const ch = setting.characters[c];
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({
      role: 'model_7 generate',
      system:
        'You are a text-to-image model that paints in SVG. Output a single self-contained SVG document and nothing else: no scripts, no external images, no text elements.',
      prompt: `Paint a portrait of this story character, to be shown inside a small circular token.
Character: ${ch.name} — ${ch.description}
Scene: ${setting.scene}
Requirements: viewBox="0 0 128 128", width="128" height="128"; a filled background covering the whole square; the face or figure centered and filling most of the circle of radius 60 around (64,64); a friendly flat illustration style; feature the color ${ch.color} prominently. Use at most 40 shapes.`,
      timeoutMs: 180_000,
    });
    try {
      const svg = sanitizeSvg(text);
      return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    } catch (e) {
      if (attempt === 1) throw e;
    }
  }
  throw new Error('unreachable');
}

// ───────────── model_1 extract: motion → action_embedding ─────────────
export async function extractAction(motion: UserMotion): Promise<ActionVector> {
  return callModelJson(
    {
      role: 'model_1 extract',
      system:
        'You are a motion recognition network. You map the trajectories of two character symbols to a distribution over a fixed action vocabulary. Return only JSON.',
      prompt: `Action vocabulary:
${vocab}

${COORDS} Each keypoint is [t, x, y] with t from 0 to 1 over the segment. Characters without data stood still or are unknown.

Motion:
${JSON.stringify(motionFeatures(motion))}

Return JSON {"weights": {action: weight}} with non-negative weights over the vocabulary that sum to 1; put most weight on 1-3 actions.`,
    },
    (o) => {
      const w = o.weights as Record<string, unknown> | undefined;
      if (!w || typeof w !== 'object') throw new Error('missing weights');
      if (!ACTION_NAMES.some((n) => Number(w[n]) > 0)) throw new Error('no known action has weight');
      return vectorFromWeights(w);
    },
  );
}

// ───────────── model_2 assign: motion + action_embedding → active_character ─────────────
export async function assignActiveFromMotion(motion: UserMotion, action: ActionVector): Promise<CharId> {
  return callModelJson(
    {
      role: 'model_2 assign',
      system:
        'You are a classifier that decides which of two moving characters initiates an action. Answer only with JSON.',
      prompt: `${COORDS}
Motion of characters A and B:
${JSON.stringify(motionFeatures(motion))}
Recognized action distribution: ${fmtVec(action)}

Which character initiates this action (e.g. the chaser rather than the one fleeing, the one who approaches rather than the one waiting)?
Return JSON {"active": "A" | "B"}.`,
    },
    (o) => {
      if (o.active !== 'A' && o.active !== 'B') throw new Error('active must be "A" or "B"');
      return o.active;
    },
  );
}

const validateKeypoints = (frames: number) => (o: Record<string, unknown>): Track => {
  const k = o.keypoints;
  if (!Array.isArray(k) || k.length < 2) throw new Error('need at least 2 keypoints');
  const keys = k.map((p) => (Array.isArray(p) ? p.map(Number) : [NaN])) as [number, number, number][];
  if (keys.filter((p) => p.length >= 3 && p.every(Number.isFinite)).length < 2) throw new Error('keypoints must be [t,x,y] numbers');
  return resampleKeypoints(keys, frames);
};

// ───────────── model_3 generate: proactive_motion ─────────────
export interface MotionGenInput {
  action: ActionVector;
  active: CharId;
  start: Record<CharId, Point>;
  frames: number;
  /** user-controlled tracks present in the state (user_motion) */
  user?: UserMotion;
}

const fmtPoint = (p: Point) => `[${p.x.toFixed(2)}, ${p.y.toFixed(2)}]`;

export async function generateProactive(input: MotionGenInput): Promise<Track> {
  const passive: CharId = input.active === 'A' ? 'B' : 'A';
  const given = input.user?.[passive];
  return callModelJson(
    {
      role: 'model_3 generate',
      system:
        'You are a motion generation network for the character who initiates an action between two symbols on a 2D stage. Return only JSON keypoints.',
      prompt: `${COORDS}
Action (distribution over vocabulary): ${fmtVec(input.action)}
Main actions: ${topActions(input.action).map((a) => a.name).join(', ')}
Vocabulary meanings:
${vocab}

Initiating character: ${input.active}, starting at ${fmtPoint(input.start[input.active])}.
Other character: ${passive}, starting at ${fmtPoint(input.start[passive])}.
${given ? `The other character's movement is fixed (keypoints [t,x,y]): ${JSON.stringify(toKeypoints(given, 10))}` : 'The other character will respond to you.'}
Duration: ${(input.frames / 10).toFixed(1)} s.

Generate the initiating character's movement performing the action. Start exactly at its start position.
Return JSON {"keypoints": [[t, x, y], ...]} with 6-12 keypoints, t from 0 to 1 ascending.`,
    },
    validateKeypoints(input.frames),
  );
}

// ───────────── model_4 generate: reactive_motion ─────────────
export async function generateReactive(input: MotionGenInput & { activeTrack: Track }): Promise<Track> {
  const reactor: CharId = input.active === 'A' ? 'B' : 'A';
  return callModelJson(
    {
      role: 'model_4 generate',
      system:
        'You are a motion generation network for the character who responds to an action between two symbols on a 2D stage. Return only JSON keypoints.',
      prompt: `${COORDS}
Action (distribution over vocabulary): ${fmtVec(input.action)}
Main actions: ${topActions(input.action).map((a) => a.name).join(', ')}
Vocabulary meanings:
${vocab}

Initiating character ${input.active} moves along (keypoints [t,x,y]): ${JSON.stringify(toKeypoints(input.activeTrack, 10))}
Responding character: ${reactor}, starting at ${fmtPoint(input.start[reactor])}.
Duration: ${(input.frames / 10).toFixed(1)} s.

Generate the responding character's movement as a natural reaction (e.g. flee when chased, stay for a hug, follow when led). Start exactly at its start position.
Return JSON {"keypoints": [[t, x, y], ...]} with 6-12 keypoints, t from 0 to 1 ascending.`,
    },
    validateKeypoints(input.frames),
  );
}

// ───────────── model_6 generate (processes 4, 10): narration_prompt → motion_sentence ─────────────
export function cleanSentence(v: unknown): string {
  if (typeof v !== 'string') throw new Error('sentence must be a string');
  const s = v.replace(/\s+/g, ' ').replace(/^["'“]+|["'”]+$/g, '').trim();
  if (!s) throw new Error('empty sentence');
  if (s.split(' ').length > 45) throw new Error('sentence too long (max ~40 words)');
  return s;
}

export async function narrate(np: NarrationPrompt): Promise<string> {
  return callModelJson(
    {
      role: 'model_6 generate',
      system:
        'You are a storyteller co-writing a short visual story about two characters, one sentence at a time. Each sentence narrates exactly what the characters just did on stage. Return only JSON.',
      prompt: `${np.context}

[ACTION SOFT PROMPT] dimensions=${JSON.stringify(np.dimensions)} vector=${JSON.stringify(np.softPrompt.vector)}
Strongest actions: ${np.softPrompt.tokens.map((t) => `${t.name} (${t.weight.toFixed(2)})`).join(', ')}
Initiator: ${np.activeName}. Other character: ${np.otherName}.

Write the next sentence of the story narrating this action, with ${np.activeName} as the one who initiates it. Use the character names, keep the story coherent, one sentence, at most 30 words.
Return JSON {"sentence": string}.`,
    },
    (o) => cleanSentence(o.sentence),
  );
}

// ───────────── model_6 generate (process 5): sentence_prompt → story_sentence ─────────────
export async function generateSentence(sentencePrompt: string): Promise<string> {
  return callModelJson(
    {
      role: 'model_6 generate',
      system:
        'You are a storyteller co-writing a short visual story about two characters, one sentence at a time. Sentences must describe a physical interaction the two characters could act out by moving around a stage (approaching, chasing, fleeing, following, circling, greeting, hugging, pushing, leaving, waiting...). Return only JSON.',
      prompt: `${sentencePrompt}

Write the next sentence of the story following the direction. One sentence, at most 30 words, using the character names.
Return JSON {"sentence": string}.`,
    },
    (o) => cleanSentence(o.sentence),
  );
}

// ───────────── model_5 translate (process 6): story_sentence → sentence_embedding ─────────────
export async function embedSentence(sentence: string): Promise<ActionVector> {
  return callModelJson(
    {
      role: 'model_5 translate',
      system:
        'You are a sentence embedding model whose embedding space is spanned by a fixed action vocabulary. You output the embedding as non-negative coordinates. Return only JSON.',
      prompt: `Embedding dimensions:
${vocab}

Sentence: ${JSON.stringify(sentence)}

Return JSON {"embedding": {dimension: value}} with a value between 0 and 1 for every dimension, reflecting how strongly the sentence expresses that movement between the two characters.`,
    },
    (o) => {
      const e = o.embedding as Record<string, unknown> | undefined;
      if (!e || typeof e !== 'object') throw new Error('missing embedding');
      return vectorFromWeights(e);
    },
  );
}

// ───────────── model_6 assign (process 6): sentence + action_embedding → active_character ─────────────
export async function assignActiveFromSentence(setting: Setting, sentence: string, action: ActionVector): Promise<CharId> {
  return callModelJson(
    {
      role: 'model_6 assign',
      system: 'You identify which of two story characters initiates the action described in a sentence. Answer only with JSON.',
      prompt: `Character A: ${setting.characters.A.name} — ${setting.characters.A.description}
Character B: ${setting.characters.B.name} — ${setting.characters.B.description}
Sentence: ${JSON.stringify(sentence)}
Action: ${topActions(action).map((a) => a.name).join(', ')}

Which character initiates the action? Return JSON {"active": "A" | "B"}.`,
    },
    (o) => {
      if (o.active !== 'A' && o.active !== 'B') throw new Error('active must be "A" or "B"');
      return o.active;
    },
  );
}
