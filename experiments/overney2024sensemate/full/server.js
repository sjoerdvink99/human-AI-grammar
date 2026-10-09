import http from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel as defaultCallModel } from './lib/model.js';
import { loadCodebook, extractCode } from './lib/codebook.js';
import { tokenize } from './lib/text.js';
import { generateRecommendations } from './lib/pipeline.js';
import { Store } from './lib/store.js';
import {
  composeQuestions, composeRationaleFeedback, composeAnswersFeedback, composeMissedThemeFeedback,
} from './lib/feedback.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

export function createApp({ callModel = defaultCallModel, dataDir = join(ROOT, 'data'), statePath } = {}) {
  const codebook = loadCodebook(join(dataDir, 'codebook.json'));
  const snippets = JSON.parse(readFileSync(join(dataDir, 'snippets.json'), 'utf8')).map((s) => ({ ...s, ...tokenize(s.text) }));
  const store = new Store(statePath === undefined ? join(dataDir, 'state.json') : statePath);
  const cacheDir = join(dataDir, 'cache');
  const inflight = new Map();

  const snippetById = (id) => snippets.find((s) => s.id === id);

  async function recommendationsFor(snippet, regenerate) {
    const file = join(cacheDir, `${snippet.id}.json`);
    if (!regenerate && existsSync(file)) {
      const cached = JSON.parse(readFileSync(file, 'utf8'));
      if (cached.text === snippet.text) return cached;
    }
    if (inflight.has(snippet.id)) return inflight.get(snippet.id);
    const p = generateRecommendations(callModel, codebook, snippet)
      .then((result) => {
        const out = { ...result, generatedAt: new Date().toISOString() };
        mkdirSync(cacheDir, { recursive: true });
        writeFileSync(file, JSON.stringify(out, null, 2));
        return out;
      })
      .finally(() => inflight.delete(snippet.id));
    inflight.set(snippet.id, p);
    return p;
  }

  function cachedRecommendation(snippetId, themeId) {
    const file = join(cacheDir, `${snippetId}.json`);
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, 'utf8')).recommendations.find((r) => r.themeId === themeId) || null;
  }

  const routes = {
    'GET /api/init': () => ({
      codebook: codebook.map(({ id, name }) => ({ id, name })),
      snippets,
      assignments: store.data.assignments,
      decisions: store.data.decisions,
    }),
    // P2 tool extract
    'GET /api/code': (_b, q) => extractCode(codebook, q.get('id')) ?? fail(404, 'unknown code'),
    // P1 human assign
    'POST /api/assign': (b) => {
      need(snippetById(b.snippetId), 'unknown snippet');
      need(codebook.some((t) => t.id === b.themeId), 'unknown theme');
      return store.setHumanTheme(b.snippetId, b.themeId, Boolean(b.checked));
    },
    // P3 model pipeline
    'GET /api/recommendations': async (_b, q) => {
      const s = need(snippetById(q.get('snippetId')), 'unknown snippet');
      return recommendationsFor(s, q.get('regenerate') === '1');
    },
    // P4 human evaluate + P5 tool assign
    'POST /api/decision': (b) => {
      const s = need(snippetById(b.snippetId), 'unknown snippet');
      const rec = need(cachedRecommendation(s.id, b.themeId), 'no such recommendation');
      const result = store.applyDecision(s.id, b.themeId, b.decision);
      // P8 tool compose: questions appear after a rejection
      const questions = b.decision === 'reject' ? composeQuestions(rec, s.words) : [];
      return { ...result, questions };
    },
    // P7 tool compose
    'POST /api/feedback/rationale': (b) => {
      const s = need(snippetById(b.snippetId), 'unknown snippet');
      const rec = need(cachedRecommendation(s.id, b.themeId), 'no such recommendation');
      return store.addFeedback(composeRationaleFeedback({
        snippetId: s.id, themeId: b.themeId, original: rec.rationale, corrected: b.corrected, n: s.words.length,
      }));
    },
    // P8 answers
    'POST /api/feedback/answers': (b) => {
      const s = need(snippetById(b.snippetId), 'unknown snippet');
      const rec = need(cachedRecommendation(s.id, b.themeId), 'no such recommendation');
      return store.addFeedback(composeAnswersFeedback({
        snippetId: s.id, themeId: b.themeId, questions: composeQuestions(rec, s.words), answers: b.answers || [],
      }));
    },
    // P9 tool compose
    'POST /api/feedback/missed': (b) => {
      const s = need(snippetById(b.snippetId), 'unknown snippet');
      need(codebook.some((t) => t.id === b.themeId), 'unknown theme');
      need(!cachedRecommendation(s.id, b.themeId), 'theme was recommended by the AI');
      return store.addFeedback(composeMissedThemeFeedback({ snippetId: s.id, themeId: b.themeId, indices: b.indices, words: s.words }));
    },
    'GET /api/feedback': () => store.data.feedback,
  };

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const handler = routes[`${req.method} ${url.pathname}`];
    if (handler) {
      try {
        const body = req.method === 'POST' ? await readJson(req) : {};
        const out = await handler(body, url.searchParams);
        send(res, 200, out);
      } catch (e) {
        send(res, e.status || 500, { error: e.message });
      }
      return;
    }
    if (req.method !== 'GET') return send(res, 404, { error: 'not found' });
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (rel.includes('..')) return send(res, 400, { error: 'bad path' });
    const file = join(ROOT, 'public', rel);
    if (!existsSync(file)) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
}

function fail(status, message) {
  const e = new Error(message);
  e.status = status;
  throw e;
}
function need(x, message) {
  if (!x) fail(400, message);
  return x;
}
function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (d) => (s += d));
    req.on('end', () => {
      try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(Object.assign(e, { status: 400 })); }
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, () => console.log(`System X running at http://localhost:${port}`));
}
