// The audit session: all representations of the design, persisted to data/session.json.
import fs from 'node:fs';
import path from 'node:path';
import { makeRoot, walk, countLabels } from './tools.js';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const FILE = path.join(DATA_DIR, 'session.json');

export function emptySession() {
  return {
    prompts: [],          // prompt_1, prompt_2 …  {id, text, model, count}
    images: [],           // images_1, images_2 …  {id, promptId, svg, index}
    sampledImageIds: [],  // sampled_images_1
    graph: makeRoot(),    // scene_graph_n
    graphVersion: 0,
    guidance: { topics: [], topic: null, comparisonImageIds: [], differences: '', suggestions: [] },
    promptSuggestions: [], // prompt_suggestions_1 {prompt, swap, sourcePromptId}
    bookmarks: [],        // bookmarked_evidence_1 {id, kind, ref, comment, snapshot}
    notes: '',            // notes_n
    noteCompletion: '',   // note_completion_1
  };
}

export let session = load();

function load() {
  try { return { ...emptySession(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { return emptySession(); }
}

export function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(session));
}

export function reset() {
  session = emptySession();
  save();
}

export function bumpGraph() { session.graphVersion += 1; save(); }

/** All charts (label_counts → chart data), keyed by criterion group. */
export function allCharts() {
  const groups = new Set();
  walk(session.graph, n => { if (n.type === 'attribute' && Object.keys(n.labels ?? {}).length) groups.add(n.groupId); });
  const out = {};
  for (const g of groups) out[g] = countLabels(session.graph, g, session.prompts);
  return out;
}

/** Client view: images without SVG bodies (served separately). */
export function publicState() {
  return {
    ...session,
    images: session.images.map(({ svg, ...rest }) => rest),
    charts: allCharts(),
  };
}
