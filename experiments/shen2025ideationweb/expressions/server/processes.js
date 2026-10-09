// The nine processes from design.json. Each one takes the current session and returns
// the new session (plus any extra result to show). Model steps go through callModel.
import { callModel } from './model.js';
import {
  composeInitializationPrompt, composeNewCreationPrompt, composeAnalogyPrompt,
  composeEmbeddingPrompt, IDEATOR_SYSTEM, EMBEDDER_SYSTEM, INITIAL_IDEA_COUNT,
  SEMANTIC_DIMENSIONS, CREATION_REQUESTS,
} from './prompts.js';
import { composeIdeaMap, addIdea, getIdea, extractFinal, reviseFinal } from '../shared/ideaMap.js';
import { cosineDistance } from '../shared/distance.js';

export const HUMAN_CREATION_MODES = ['write', 'sketch'];
export const HUMAN_REASONING_MODES = ['refine', 'adapt', 'reframe'];

const IDEAS_SCHEMA = (n) => ({
  type: 'object',
  properties: {
    ideas: {
      type: 'array',
      minItems: n,
      maxItems: n,
      items: {
        type: 'object',
        properties: { title: { type: 'string' }, description: { type: 'string' } },
        required: ['title', 'description'],
      },
    },
  },
  required: ['ideas'],
});

/** Validate idea records produced by model_1 (enforced in code, not just the prompt). */
export function validateIdeas(output, n, existingMap) {
  const ideas = Array.isArray(output?.ideas) ? output.ideas : [];
  const existing = new Set((existingMap?.nodes || []).map((x) => x.title.trim().toLowerCase()));
  const clean = [];
  for (const raw of ideas) {
    const title = String(raw?.title ?? '').trim().replace(/\s+/g, ' ');
    const description = String(raw?.description ?? '').trim();
    if (!title || !description) continue;
    if (title.length > 120 || description.length > 1500) continue;
    const key = title.toLowerCase();
    if (existing.has(key)) continue;
    existing.add(key);
    clean.push({ title, description });
  }
  if (clean.length < n) {
    throw new Error(`Model returned ${clean.length} valid new idea(s), expected ${n}.`);
  }
  return clean.slice(0, n);
}

/** [model_1 generate]~ with validation and one retry on invalid output. */
async function generateIdeas(prompt, n, existingMap) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = await callModel({ system: IDEATOR_SYSTEM, prompt, schema: IDEAS_SCHEMA(n) });
      return validateIdeas(out, n, existingMap);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

/** [model_2 translate] ideas -> idea_vectors* */
export async function embedIdeas(ideas) {
  const dims = SEMANTIC_DIMENSIONS.length;
  const schema = {
    type: 'object',
    properties: {
      vectors: {
        type: 'array',
        minItems: ideas.length,
        maxItems: ideas.length,
        items: { type: 'array', minItems: dims, maxItems: dims, items: { type: 'number' } },
      },
    },
    required: ['vectors'],
  };
  const out = await callModel({ system: EMBEDDER_SYSTEM, prompt: composeEmbeddingPrompt(ideas), schema });
  const vectors = out?.vectors;
  if (!Array.isArray(vectors) || vectors.length !== ideas.length) throw new Error('model_2 returned the wrong number of vectors.');
  return vectors.map((v) => {
    if (!Array.isArray(v) || v.length !== dims) throw new Error('model_2 returned a vector of the wrong length.');
    return v.map((x) => {
      const num = Number(x);
      if (!Number.isFinite(num)) throw new Error('model_2 returned a non-numeric rating.');
      return Math.max(0, Math.min(1, num));
    });
  });
}

// ---- Process 1 -----------------------------------------------------------------------------
export async function process1(session, designTask) {
  const task = String(designTask ?? '').trim();
  if (!task) throw new Error('Please describe the design task.');
  const initializationPrompt = composeInitializationPrompt(task);            // [tool_1 compose]
  const initialIdeas = await generateIdeas(initializationPrompt, INITIAL_IDEA_COUNT); // [model_1 generate]~
  const ideaMap = composeIdeaMap(task, initialIdeas);                          // [tool_1 compose]
  return { ...session, designTask: task, ideaMap, mapId: Date.now().toString(36), finalSolution: null };
}

// ---- Process 2 -----------------------------------------------------------------------------
export async function process2(session, newCreationRequest) {
  requireMap(session);
  if (!CREATION_REQUESTS[newCreationRequest]) throw new Error('Unknown creation request.');
  const prompt = composeNewCreationPrompt(session.designTask, session.ideaMap, newCreationRequest); // [tool_1 compose]
  const [idea] = await generateIdeas(prompt, 1, session.ideaMap);              // [model_1 generate]~
  const ideaMap = addIdea(session.ideaMap, {                                    // [tool_1 modify]
    ...idea, author: 'ai', origin: 'standalone', mode: newCreationRequest,
  });
  return { session: { ...session, ideaMap }, idea: last(ideaMap) };
}

// ---- Process 3 -----------------------------------------------------------------------------
export function process3(session, { mode, title, description, sketch }) {
  requireMap(session);
  if (!HUMAN_CREATION_MODES.includes(mode)) throw new Error('Unknown creation mode.');
  const idea = validateHumanIdea({ title, description, sketch, mode });
  const ideaMap = addIdea(session.ideaMap, { ...idea, author: 'human', origin: 'standalone', mode }); // [tool_1 modify]
  return { session: { ...session, ideaMap }, idea: last(ideaMap) };
}

// ---- Process 4 -----------------------------------------------------------------------------
export async function process4(session, { sourceId, targetDistance }) {
  requireMap(session);
  const d = Number(targetDistance);
  if (!Number.isFinite(d) || d < 0 || d > 1) throw new Error('Target distance must be between 0 and 1.');
  if (!getIdea(session.ideaMap, sourceId)) throw new Error('Select a source idea first.');
  const prompt = composeAnalogyPrompt(session.ideaMap, sourceId, d);          // [tool_1 compose]
  const [idea] = await generateIdeas(prompt, 1, session.ideaMap);              // [model_1 generate]~
  const ideaMap = addIdea(session.ideaMap, {                                    // [tool_1 modify]
    ...idea, author: 'ai', origin: 'derived', parentId: sourceId,
    distance: d, distanceKind: 'target', mode: 'analogy',
  });
  return { session: { ...session, ideaMap }, idea: last(ideaMap) };
}

// ---- Process 5 -----------------------------------------------------------------------------
export async function process5(session, { sourceId, mode, title, description }) {
  requireMap(session);
  const source = getIdea(session.ideaMap, sourceId);
  if (!source) throw new Error('Select a source idea first.');
  if (!HUMAN_REASONING_MODES.includes(mode)) throw new Error('Unknown reasoning mode.');
  const derived = validateHumanIdea({ title, description });
  const ideaVectors = await embedIdeas([source, derived]);                     // [model_2 translate]
  const computedDistance = cosineDistance(ideaVectors[0], ideaVectors[1]);     // [tool_2 evaluate]
  const ideaMap = addIdea(session.ideaMap, {                                    // [tool_1 modify]
    ...derived, author: 'human', origin: 'derived', parentId: sourceId,
    distance: computedDistance, distanceKind: 'computed', mode,
  });
  return { session: { ...session, ideaMap }, idea: last(ideaMap), computedDistance, ideaVectors };
}

// ---- Process 8 -----------------------------------------------------------------------------
export function process8(session, chosenId) {
  requireMap(session);
  return { ...session, finalSolution: extractFinal(session.ideaMap, chosenId) }; // [tool_1 extract]
}

// ---- Process 9 -----------------------------------------------------------------------------
export function process9(session, edit) {
  if (!session.finalSolution) throw new Error('Choose an idea as the final solution first.');
  return { ...session, finalSolution: reviseFinal(session.finalSolution, edit) }; // [human modify]
}

// Processes 6 and 7 are pure view transformations and run in the browser (public/views.js).

function requireMap(session) {
  if (!session.ideaMap) throw new Error('Start by generating an idea map for a design task.');
}

function last(map) {
  return map.nodes[map.nodes.length - 1];
}

function validateHumanIdea({ title, description, sketch, mode }) {
  const t = String(title ?? '').trim();
  const desc = String(description ?? '').trim();
  if (!t) throw new Error('Give your idea a title.');
  if (t.length > 120) throw new Error('Keep the title under 120 characters.');
  let s = null;
  if (mode === 'sketch') {
    if (typeof sketch !== 'string' || !sketch.startsWith('data:image/png;base64,')) {
      throw new Error('Draw a sketch for your idea.');
    }
    if (sketch.length > 2_000_000) throw new Error('Sketch is too large.');
    s = sketch;
  } else if (!desc) {
    throw new Error('Describe your idea.');
  }
  return { title: t, description: desc, sketch: s };
}
