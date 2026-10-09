import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, reset, save } from './store.js';
import { recommendThemes, EMBEDDING_DIMENSIONS } from './pipeline.js';
import {
  assignAcceptedTheme,
  composeMissedThemeFeedback,
  composeQuestions,
  composeRationaleFeedback,
  extractCode,
} from './logic.js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const inflight = new Map();

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let s = '';
  for await (const chunk of req) s += chunk;
  return s ? JSON.parse(s) : {};
}

function getSnippet(db, id) {
  const s = db.snippets.find((x) => x.id === id);
  if (!s) throw Object.assign(new Error('Unknown snippet'), { status: 404 });
  return s;
}

function getRecommendation(db, snippetId, recId) {
  const rec = db.runs[snippetId]?.recommendations.find((r) => r.id === recId);
  if (!rec) throw Object.assign(new Error('Unknown recommendation'), { status: 404 });
  return rec;
}

const routes = {
  'GET /api/state': () => ({ ...load(), embedding_dimensions: EMBEDDING_DIMENSIONS }),

  // P1 [human assign] -> human_themes_1*
  'POST /api/human_themes': ({ snippetId, themes }) => {
    const db = load();
    getSnippet(db, snippetId);
    const valid = new Set(db.codebook.themes.map((t) => t.name));
    db.human_themes[snippetId] = [...new Set(themes)].filter((t) => valid.has(t));
    save();
    return { human_themes: db.human_themes[snippetId] };
  },

  // P2 [tool extract]
  'POST /api/code': ({ code }) => extractCode(load().codebook, code),

  // P3 model_1 translate, model_2 extract, model_2 assign, tool compose
  'POST /api/recommend': async ({ snippetId }) => {
    const db = load();
    const snippet = getSnippet(db, snippetId);
    if (!inflight.has(snippetId)) {
      inflight.set(snippetId, recommendThemes(snippet, db.codebook).finally(() => inflight.delete(snippetId)));
    }
    const run = await inflight.get(snippetId);
    db.runs[snippetId] = { ...run, at: new Date().toISOString() };
    // a new set of recommendations replaces decisions about the previous set
    delete db.decisions[snippetId];
    delete db.questions[snippetId];
    delete db.answers[snippetId];
    save();
    return db.runs[snippetId];
  },

  // P4 [human evaluate] -> recommendation_decision_1; then P5 [tool assign] and P8 [tool compose]
  'POST /api/decision': ({ snippetId, recId, decision }) => {
    if (!['accept', 'reject'].includes(decision)) throw Object.assign(new Error('Bad decision'), { status: 400 });
    const db = load();
    getSnippet(db, snippetId);
    const rec = getRecommendation(db, snippetId, recId);
    (db.decisions[snippetId] ??= {})[recId] = decision;
    // P5
    const accepted = new Set(db.accepted_themes[snippetId] ?? []);
    const accepted_theme = assignAcceptedTheme(rec, decision);
    if (accepted_theme) accepted.add(accepted_theme);
    else accepted.delete(rec.theme);
    db.accepted_themes[snippetId] = [...accepted];
    // P8
    const questions = composeQuestions(rec, decision);
    (db.questions[snippetId] ??= {})[recId] = questions;
    if (db.answers[snippetId]) delete db.answers[snippetId][recId];
    save();
    return { decision, accepted_theme, accepted_themes: db.accepted_themes[snippetId], questions };
  },

  // P8 [human evaluate] -> answers_1*
  'POST /api/answers': ({ snippetId, recId, answers }) => {
    const db = load();
    getRecommendation(db, snippetId, recId);
    const n = db.questions[snippetId]?.[recId]?.length ?? 0;
    const clean = Array.from({ length: n }, (_, i) => (['yes', 'no'].includes(answers?.[i]) ? answers[i] : null));
    (db.answers[snippetId] ??= {})[recId] = clean;
    save();
    return { answers: clean };
  },

  // P7 [tool compose] -> rationale_feedback_1
  'POST /api/rationale_feedback': ({ snippetId, recId, visible_rationale, corrected_rationale }) => {
    const db = load();
    const snippet = getSnippet(db, snippetId);
    const recommendation = getRecommendation(db, snippetId, recId);
    const fb = composeRationaleFeedback({ snippet, recommendation, visible_rationale, corrected_rationale });
    db.feedback.push(fb);
    save();
    return fb;
  },

  // P9 [tool compose] -> missed_theme_feedback_1
  'POST /api/missed_theme_feedback': ({ snippetId, missed_theme, missed_theme_rationale }) => {
    const db = load();
    const snippet = getSnippet(db, snippetId);
    const fb = composeMissedThemeFeedback({ snippet, missed_theme, missed_theme_rationale });
    db.feedback.push(fb);
    save();
    return fb;
  },

  'POST /api/import': ({ snippets, codebook }) => {
    if (!Array.isArray(snippets) || !Array.isArray(codebook?.themes)) {
      throw Object.assign(new Error('Expected {snippets: [...], codebook: {themes: [...]}}'), { status: 400 });
    }
    return reset({ snippets, codebook });
  },
  'POST /api/reset': () => reset(),
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const handler = routes[`${req.method} ${url.pathname}`];
  if (handler) {
    try {
      const body = req.method === 'POST' ? await readBody(req) : {};
      send(res, 200, await handler(body));
    } catch (e) {
      console.error(e);
      send(res, e.status || 500, { error: e.message });
    }
    return;
  }
  const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
  try {
    const data = await readFile(join(PUBLIC, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
