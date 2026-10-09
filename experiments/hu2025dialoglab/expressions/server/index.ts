import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AutonomyRules, ConversationDesign, DesignDraft, InterventionIntent, Run } from '../shared/types.ts';
import { CompileError, composeConversationDesign, composeConversationPrompts, validateDraft } from './compile.ts';
import { answerAnalysisQuestion, computeMetrics, extractEvents } from './analytics.ts';
import {
  composeImpromptuContext,
  composeIntoTranscript,
  endRun,
  executeTestRun,
  generateAgentTurn,
  generateCandidateMessages,
  nextSpeaker,
  runAutonomousTick,
  decideAutonomous,
  startRun,
  MAX_TEST_TURNS,
} from './runtime.ts';
import { deleteRun, listDesigns, listRuns, loadDesign, loadRun, newId, saveDesign, saveRun } from './store.ts';

const app = express();
app.use(express.json({ limit: '5mb' }));

type H = (req: Request, res: Response) => Promise<unknown> | unknown;
const h = (fn: H) => (req: Request, res: Response, next: NextFunction) => Promise.resolve(fn(req, res)).catch(next);
const fail = (res: Response, code: number, error: string, extra: object = {}) => res.status(code).json({ error, ...extra });

/** Runs that are waiting on a model call; prevents overlapping generation in one run. */
const busy = new Set<string>();
async function withRun(req: Request, res: Response, fn: (design: ConversationDesign, run: Run) => Promise<unknown>) {
  const run = loadRun(req.params.id);
  if (!run) return fail(res, 404, 'run not found');
  const design = loadDesign(run.designId);
  if (!design) return fail(res, 404, 'design not found');
  if (busy.has(run.id)) return fail(res, 409, 'the run is busy generating; try again in a moment');
  busy.add(run.id);
  try {
    const out = await fn(design, run);
    return res.json({ run, ...(out as object) });
  } finally {
    busy.delete(run.id);
  }
}

// ---------- Process 1: tool_1 compose ----------
app.post('/api/designs/preview', (req, res) => {
  const draft = req.body as DesignDraft;
  res.json({ problems: validateDraft(draft), conversationPrompts: composeConversationPrompts(draft) });
});
app.post(
  '/api/designs/compile',
  h((req, res) => {
    const draft = req.body as DesignDraft;
    const prev = draft.id ? loadDesign(draft.id) : null;
    try {
      const design = composeConversationDesign(draft, prev?.id ?? newId('design'), prev?.version ?? 0);
      saveDesign(design);
      res.json(design);
    } catch (e) {
      if (e instanceof CompileError) return fail(res, 400, 'design is incomplete', { problems: e.problems });
      throw e;
    }
  }),
);
app.get('/api/designs', (_req, res) => res.json(listDesigns()));
app.get('/api/designs/:id', (req, res) => {
  const d = loadDesign(req.params.id);
  return d ? res.json(d) : fail(res, 404, 'design not found');
});
// Process 8: human modify conversation_design (direct edits of compiled snippets)
app.put('/api/designs/:id', (req, res) => {
  const d = loadDesign(req.params.id);
  if (!d) return fail(res, 404, 'design not found');
  const patch = req.body as Partial<ConversationDesign>;
  const snippets = (patch.snippets ?? d.snippets).map((s) => ({ ...s, maxTurns: Math.max(1, Math.round(Number(s.maxTurns) || 1)) }));
  const agents = patch.agents ?? d.agents;
  const updated: ConversationDesign = {
    ...d,
    name: patch.name ?? d.name,
    snippets,
    agents,
    version: d.version + 1,
    updatedAt: new Date().toISOString(),
    // keep the studio draft in sync for turn budgets and agent personas
    draft: {
      ...d.draft,
      name: patch.name ?? d.name,
      snippetSettings: d.draft.snippetSettings.map((ss) => ({ ...ss, maxTurns: snippets.find((s) => s.nodeId === ss.nodeId)?.maxTurns ?? ss.maxTurns })),
      agentSettings: d.draft.agentSettings.map((a) => agents.find((x) => x.avatarId === a.avatarId) ?? a),
    },
  };
  saveDesign(updated);
  res.json(updated);
});

// ---------- Process 2: execute + turns ----------
app.post('/api/runs', (req, res) => {
  const d = loadDesign(String(req.body.designId));
  if (!d) return fail(res, 404, 'design not found');
  const run = startRun(d, 'live');
  res.json({ run, nextSpeaker: nextSpeaker(d, run) });
});
app.get('/api/runs', (_req, res) => res.json(listRuns()));
app.get('/api/runs/:id', (req, res) => {
  const run = loadRun(req.params.id);
  if (!run) return fail(res, 404, 'run not found');
  const d = loadDesign(run.designId);
  res.json({ run, nextSpeaker: d && run.status === 'running' ? nextSpeaker(d, run) : null, busy: busy.has(run.id) });
});
app.delete('/api/runs/:id', (req, res) => {
  deleteRun(req.params.id);
  res.json({ ok: true });
});
app.post(
  '/api/runs/:id/turn',
  h((req, res) =>
    withRun(req, res, async (d, run) => {
      if (run.status !== 'running') throw Object.assign(new Error('run has ended'), { status: 400 });
      const turn = await generateAgentTurn(d, run, req.body?.agentId);
      return { turn, nextSpeaker: run.status === 'running' ? nextSpeaker(d, run) : null };
    }),
  ),
);
app.post('/api/runs/:id/end', (req, res) => {
  const run = loadRun(req.params.id);
  if (!run) return fail(res, 404, 'run not found');
  if (run.status === 'running') endRun(run);
  res.json({ run });
});

// ---------- Process 3: human message ----------
app.post(
  '/api/runs/:id/human',
  h((req, res) =>
    withRun(req, res, async (d, run) => {
      const text = String(req.body?.text ?? '').trim();
      if (!text) throw Object.assign(new Error('message is empty'), { status: 400 });
      const turn = composeIntoTranscript(d, run, { speakerId: 'human', speakerName: d.humanName, text, kind: 'human' });
      return { turn, nextSpeaker: run.status === 'running' ? nextSpeaker(d, run) : null };
    }),
  ),
);

// ---------- Process 4: impromptu intervention ----------
app.post(
  '/api/runs/:id/intervention/candidates',
  h((req, res) =>
    withRun(req, res, async (d, run) => {
      const intent = req.body?.intent as InterventionIntent;
      const agentId = String(req.body?.agentId || nextSpeaker(d, run));
      const candidates = await generateCandidateMessages(d, run, intent, agentId);
      return { candidates, agentId, intent };
    }),
  ),
);
app.post(
  '/api/runs/:id/intervention/apply',
  h((req, res) =>
    withRun(req, res, async (d, run) => {
      const { intent, chosenMessage, agentId, turns } = req.body ?? {};
      if (!String(chosenMessage ?? '').trim()) throw Object.assign(new Error('choose a message first'), { status: 400 });
      run.impromptu = composeImpromptuContext(intent, String(chosenMessage), String(agentId), Number(turns) || 1);
      saveRun(run);
      const turn = await generateAgentTurn(d, run, String(agentId));
      return { turn, nextSpeaker: run.status === 'running' ? nextSpeaker(d, run) : null };
    }),
  ),
);
app.post('/api/runs/:id/intervention/clear', (req, res) => {
  const run = loadRun(req.params.id);
  if (!run) return fail(res, 404, 'run not found');
  run.impromptu = null;
  saveRun(run);
  res.json({ run });
});

// ---------- Process 5: autonomy ----------
app.put('/api/runs/:id/autonomy', (req, res) => {
  const run = loadRun(req.params.id);
  if (!run) return fail(res, 404, 'run not found');
  const r = req.body as AutonomyRules;
  run.autonomyRules = {
    enabled: !!r.enabled,
    silenceSec: Math.max(0, Number(r.silenceSec) || 0),
    dominanceShare: Math.min(1, Math.max(0.3, Number(r.dominanceShare) || 0.6)),
    window: Math.max(2, Math.round(Number(r.window) || 6)),
    topicKeywords: (Array.isArray(r.topicKeywords) ? r.topicKeywords : []).map(String).filter((s) => s.trim()),
    wrapUpAfter: Math.max(0, Math.round(Number(r.wrapUpAfter) || 0)),
    cooldownTurns: Math.max(1, Math.round(Number(r.cooldownTurns) || 4)),
  };
  saveRun(run);
  const d = loadDesign(run.designId);
  res.json({ run, decision: d && run.status === 'running' ? decideAutonomous(d, run) : null });
});
app.post(
  '/api/runs/:id/autonomy/tick',
  h((req, res) => {
    if (busy.has(req.params.id)) return res.json({ skipped: true });
    return withRun(req, res, async (d, run) => {
      const out = await runAutonomousTick(d, run);
      return { ...out, nextSpeaker: run.status === 'running' ? nextSpeaker(d, run) : null };
    });
  }),
);

// ---------- Process 6 + 7: analytics ----------
function selectRuns(ids: unknown): Run[] {
  return (Array.isArray(ids) ? ids : []).map((id) => loadRun(String(id))).filter((r): r is Run => !!r);
}
app.post('/api/analytics', (req, res) => {
  const runs = selectRuns(req.body?.runIds);
  const events = runs.flatMap(extractEvents);
  const snippetTitles: Record<string, string> = {};
  for (const id of new Set(runs.map((r) => r.designId)))
    for (const s of loadDesign(id)?.snippets ?? []) snippetTitles[s.nodeId] = s.title;
  res.json({ events, metrics: computeMetrics(runs, events), snippetTitles });
});
app.post(
  '/api/analytics/ask',
  h(async (req, res) => {
    const runs = selectRuns(req.body?.runIds);
    const question = String(req.body?.question ?? '').trim();
    if (!runs.length) return fail(res, 400, 'select at least one run');
    if (!question) return fail(res, 400, 'ask a question');
    const metrics = computeMetrics(runs, runs.flatMap(extractEvents));
    res.json({ answer: await answerAnalysisQuestion(runs, metrics, question) });
  }),
);

// ---------- Process 8: test run + review ----------
app.post('/api/designs/:id/test', (req, res) => {
  const d = loadDesign(req.params.id);
  if (!d) return fail(res, 404, 'design not found');
  const run = startRun(d, 'test');
  busy.add(run.id);
  executeTestRun(d, run).finally(() => busy.delete(run.id));
  res.json({ run, maxTurns: MAX_TEST_TURNS });
});
app.get('/api/runs/:id/review', (req, res) => {
  const run = loadRun(req.params.id);
  if (!run) return fail(res, 404, 'run not found');
  const events = extractEvents(run);
  res.json({ run, metrics: computeMetrics([run], events), busy: busy.has(run.id) });
});

// ---------- static (production) ----------
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[error]', err.message);
  res.status(err.status ?? 500).json({ error: err.message });
});

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
