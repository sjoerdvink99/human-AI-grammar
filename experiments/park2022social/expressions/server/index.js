import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { store } from './store.js';
import { validateCommunityDesign, validateResponder, validateMultiverseScenario } from './schema.js';
import { process1, process2, process3, process4, process5 } from './processes.js';
import { newId } from './tools.js';
import { modelInfo } from './llm.js';

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')));

// ---------- background jobs (generative steps take a while) ----------
const jobs = new Map();
function startJob(kind, run) {
  const job = { id: newId('job'), kind, status: 'running', stage: 'starting', partial: null, result: null, error: null };
  jobs.set(job.id, job);
  const report = (stage, partial) => { job.stage = stage; if (partial) job.partial = partial; };
  run(report).then((result) => { job.status = 'done'; job.stage = 'done'; job.result = result; })
    .catch((e) => { job.status = 'error'; job.error = e.message; console.error(kind, e); });
  return job;
}
app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'no such job' });
  res.json(job);
});

const wrap = (fn) => (req, res) => {
  try { res.json(fn(req)); } catch (e) { res.status(400).json({ error: e.message }); }
};

const latestDesign = () => store.get().designs.at(-1);
const getRound = (id) => { const r = store.find('rounds', id); if (!r) throw new Error('round not found'); return r; };
const designOf = (round) => store.get().designs.find((d) => d.version === round.designVersion).design;
const findConversation = (round, id) => {
  const c = round.conversations.find((x) => x.id === id);
  if (!c) throw new Error('conversation not found');
  return c;
};

app.get('/api/state', (req, res) => res.json({ ...store.get(), model: modelInfo }));

// ---------- Process 1 (+ the human-modify loop: every save is a new design version) ----------
app.post('/api/rounds', wrap((req) => {
  const design = validateCommunityDesign(req.body.design);
  // [human modify] -> community_design: a changed design becomes a new version; an unchanged
  // one (plain regeneration) reuses the latest version.
  const latest = latestDesign();
  let version = latest?.version;
  if (!latest || JSON.stringify(latest.design) !== JSON.stringify(design)) {
    version = (latest?.version || 0) + 1;
    store.add('designs', { version, design, createdAt: Date.now() });
  }
  const round = store.add('rounds', { id: newId('round'), designVersion: version, status: 'running', personas: [], conversations: [], createdAt: Date.now() });
  const job = startJob('process1', async (report) => {
    try {
      const out = await process1(design, report);
      store.update('rounds', round.id, { ...out, status: 'done' });
      return { roundId: round.id };
    } catch (e) {
      store.update('rounds', round.id, { status: 'error', error: e.message });
      throw e;
    }
  });
  return { jobId: job.id, roundId: round.id };
}));

// ---------- Process 2: what-if ----------
app.post('/api/whatifs', wrap((req) => {
  const round = getRound(req.body.roundId);
  const conversation = findConversation(round, req.body.conversationId);
  const responder = validateResponder(req.body.responder);
  const job = startJob('process2', async (report) => {
    const whatif = await process2({ design: designOf(round), conversation, utteranceId: req.body.utteranceId, responder, personas: round.personas }, report);
    return store.add('whatifs', { id: newId('wi'), roundId: round.id, conversationId: conversation.id, utteranceId: req.body.utteranceId, responder, conversation: whatif, createdAt: Date.now() });
  });
  return { jobId: job.id };
}));

// ---------- Process 3: moderation of a what-if conversation ----------
app.post('/api/moderations', wrap((req) => {
  const whatif = store.find('whatifs', req.body.whatifId);
  if (!whatif) throw new Error('what-if not found');
  const round = getRound(whatif.roundId);
  const moderatorComment = String(req.body.moderatorComment || '').trim().slice(0, 2000);
  if (!moderatorComment) throw new Error('Moderator comment is required');
  const job = startJob('process3', async (report) => {
    const moderated = await process3({ design: designOf(round), conversation: whatif.conversation, trollReplyId: req.body.trollReplyId, moderatorComment, personas: round.personas }, report);
    return store.add('moderations', { id: newId('mo'), whatifId: whatif.id, trollReplyId: req.body.trollReplyId, moderatorComment, conversation: moderated, createdAt: Date.now() });
  });
  return { jobId: job.id };
}));

// ---------- Process 4: multiverse of whole communities ----------
app.post('/api/multiverses', wrap((req) => {
  const round = getRound(req.body.roundId);
  if (round.status !== 'done') throw new Error('round is not finished');
  const universes = Math.min(4, Math.max(2, Number(req.body.universes) || 3));
  const job = startJob('process4', async (report) => {
    const results = await process4({ design: designOf(round), personas: round.personas, universes }, report);
    return store.add('multiverses', { id: newId('mv'), roundId: round.id, universes: results, selectedIndex: null, createdAt: Date.now() });
  });
  return { jobId: job.id };
}));
app.post('/api/multiverses/:id/select', wrap((req) => store.update('multiverses', req.params.id, { selectedIndex: Number(req.body.index) })));

// ---------- Process 5: alternative continuations ----------
app.post('/api/alternatives', wrap((req) => {
  const round = getRound(req.body.roundId);
  const conversation = findConversation(round, req.body.conversationId);
  const scenario = validateMultiverseScenario(req.body.scenario);
  const job = startJob('process5', async (report) => {
    const conversations = await process5({ design: designOf(round), conversation, utteranceId: req.body.utteranceId, scenario, personas: round.personas }, report);
    return store.add('alternatives', { id: newId('alt'), roundId: round.id, conversationId: conversation.id, utteranceId: req.body.utteranceId, scenario, conversations, createdAt: Date.now() });
  });
  return { jobId: job.id };
}));

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`Community simulator on http://localhost:${PORT} (model: ${modelInfo.model})`));
