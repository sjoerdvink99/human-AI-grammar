import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addRetrospectiveLabel,
  advanceClock,
  answerLabelPrompt,
  appUsageHistory,
  check,
  endSession,
  publicState,
  respondToIntervention,
  setMonitoredApps,
  startTraining,
} from './pipeline.ts';
import { getState, reset } from './store.ts';
import { AVAILABLE_APPS } from '../shared/apps.ts';

const app = express();
app.use(express.json({ limit: '1mb' }));

const wrap = (fn: (req: express.Request, res: express.Response) => unknown) => async (req: express.Request, res: express.Response) => {
  try {
    await fn(req, res);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
};

app.get('/api/state', wrap((_req, res) => res.json(publicState())));
app.get('/api/apps', wrap((_req, res) => res.json(AVAILABLE_APPS))); // available_apps
app.post('/api/reset', wrap((_req, res) => { reset(); res.json(publicState()); }));

app.post('/api/monitored-apps', wrap((req, res) => { setMonitoredApps(req.body.apps ?? []); res.json(publicState()); }));
app.post('/api/clock', wrap((req, res) => { advanceClock(Number(req.body.simNow)); res.json({ ok: true }); }));
app.post('/api/check', wrap(async (req, res) => res.json(await check(req.body.context))));
app.post('/api/sessions/:id/end', wrap((req, res) => { endSession(String(req.params.id), Number(req.body.simTime)); res.json({ ok: true }); }));
app.post('/api/label-prompts/:id', wrap((req, res) => { answerLabelPrompt(String(req.params.id), req.body.overuse ?? null); res.json(publicState()); }));
app.post('/api/train', wrap((req, res) => {
  const s = getState();
  if (s.labels.length < Number(process.env.MIN_LABELS_TO_TRAIN ?? 4)) return res.status(400).json({ error: 'not enough labels yet' });
  void startTraining(req.body?.reason ?? 'requested');
  res.json(publicState());
}));
app.post('/api/interventions/:id/response', wrap((req, res) => {
  const iv = respondToIntervention(String(req.params.id), req.body.feedback ?? null, req.body.response, Number(req.body.simTime));
  if (!iv) return res.status(404).json({ error: 'not found' });
  res.json(iv);
}));
app.get('/api/history', wrap((_req, res) => res.json(appUsageHistory())));
app.post('/api/history/:sessionId/label', wrap((req, res) => {
  const l = addRetrospectiveLabel(String(req.params.sessionId), Boolean(req.body.overuse));
  if (!l) return res.status(404).json({ error: 'session not found' });
  res.json(l);
}));

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port} (model provider: ${process.env.MODEL_PROVIDER ?? 'claude'})`));
