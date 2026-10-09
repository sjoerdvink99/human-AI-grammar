// @ts-check
import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ONBOARDING_SURVEY } from './survey.js';
import { runOnboarding } from './process1_onboarding.js';
import { runSearch } from './process2_search.js';
import { runClarification, answerClarification } from './process3_clarify.js';
import { runExploration, answerExploration } from './process4_explore.js';
import { runFeedback } from './process5_feedback.js';
import { Answer } from './schemas.js';
import { getState, getSession, reset } from './store.js';
import { installMockIfRequested } from './mock.js';

installMockIfRequested();

export const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(join(dirname(fileURLToPath(import.meta.url)), '..', 'public')));

/**
 * Stream a process as NDJSON: one line per step event, then {done:true} or {error}.
 * @param {(emit: (e: any) => void) => Promise<void>} run
 * @returns {import('express').RequestHandler}
 */
const stream = (run) => async (_req, res) => {
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-cache');
  const emit = (/** @type {any} */ e) => res.write(JSON.stringify(e) + '\n');
  try {
    await run(emit);
    emit({ done: true });
  } catch (e) {
    console.error(e);
    emit({ error: /** @type {Error} */ (e).message });
  }
  res.end();
};

/** @param {(req: import('express').Request) => Promise<any>} fn @returns {import('express').RequestHandler} */
const json = (fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) { console.error(e); res.status(/** @type {any} */ (e).status || 500).json({ error: /** @type {Error} */ (e).message }); }
};

app.get('/api/state', (_req, res) => {
  const s = getState();
  res.json({
    initialPreferences: s.initialPreferences,
    knowledgeVersions: s.knowledgeVersions,
    historyVersions: s.historyVersions.map((v) => ({ ...v })),
    sessions: s.sessions.map((x) => ({ id: x.id, query: x.query, createdAt: x.createdAt, hasFeedback: !!x.feedback })),
  });
});
app.get('/api/survey', (_req, res) => res.json(ONBOARDING_SURVEY));
app.get('/api/session/:id', json(async (req) => getSession(String(req.params.id))));
app.post('/api/reset', json(async () => { reset(); return { ok: true }; }));

// Process 1
app.post('/api/onboarding', (req, res, next) => stream((emit) => runOnboarding(req.body?.selections ?? {}, emit))(req, res, next));
// Process 2
app.post('/api/search', (req, res, next) => stream((emit) => runSearch(String(req.body?.query ?? ''), emit))(req, res, next));
// Process 3
app.post('/api/session/:id/clarify', (req, res, next) => stream((emit) => runClarification(String(req.params.id), emit))(req, res, next));
app.post('/api/session/:id/clarify/:round/answer', json(async (req) => answerClarification(String(req.params.id), String(req.params.round), Answer.parse(req.body))));
// Process 4
app.post('/api/session/:id/explore', (req, res, next) => stream((emit) => runExploration(String(req.params.id), emit))(req, res, next));
app.post('/api/session/:id/explore/:round/answer', json(async (req) => answerExploration(String(req.params.id), String(req.params.round), Answer.parse(req.body))));
// Process 5
app.post('/api/session/:id/feedback', (req, res, next) => stream((emit) => runFeedback(String(req.params.id), req.body, emit))(req, res, next));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => console.log(`System X on http://localhost:${port} (model provider: ${process.env.MODEL_PROVIDER || 'claude-cli'})`));
}
