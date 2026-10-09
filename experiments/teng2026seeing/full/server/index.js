import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import * as steps from './steps.js';
import { getCards, resetCards } from './memory.js';
import { MODEL_ROLES } from './llm.js';

const app = express();
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.resolve('public')));
app.use('/shared', express.static(path.resolve('shared')));

/** Representations of each assistance cycle, carried forward from /api/cycle to /api/reflect. */
const cycles = new Map();

app.get('/api/config', (_req, res) => res.json({ roles: MODEL_ROLES }));
app.get('/api/cards', (_req, res) => res.json(getCards()));
app.post('/api/cards/reset', (_req, res) => { resetCards(); res.json([]); });

// [model_1 extract]
app.post('/api/segment', async (req, res) => {
  try { res.json({ object_detections: await steps.segmentObjects({ frame: req.body.frame }) }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// [model_2 extract]~ … [model_4 translate]: streamed as NDJSON, one line per finished step.
app.post('/api/cycle', async (req, res) => {
  const { frame, crop, object_detections, user_instruction, attention_event } = req.body;
  res.setHeader('Content-Type', 'application/x-ndjson');
  const emit = (step, data) => res.write(JSON.stringify({ step, data }) + '\n');
  const id = crypto.randomUUID();
  const ws = steps.workspaceWith({ frame, crop });
  const c = { id, thumbnail: crop };
  try {
    emit('cycle', { id });
    emit('start', 'model_2 extract');
    c.current_state = await steps.extractCurrentState({ frame, crop, object_detections, user_instruction, attention_event }, ws);
    emit('current_state', c.current_state);
    emit('start', 'model_3 translate');
    c.object_embedding = await steps.embedObject(c, ws);
    emit('object_embedding', c.object_embedding);
    c.memory_match = steps.retrieveMemory(c);
    emit('memory_match', { ...c.memory_match, card: undefined });
    emit('start', 'model_2 compose');
    c.contextual_state = await steps.composeContext(c, ws);
    emit('contextual_state', c.contextual_state);
    emit('start', 'model_2 select');
    c.feedback_strategy = await steps.selectStrategy(c, ws);
    emit('feedback_strategy', c.feedback_strategy);
    if (c.feedback_strategy.intervene) {
      emit('start', 'model_2 generate');
      c.feedback_text = await steps.generateFeedback(c, ws);
      emit('feedback_text', c.feedback_text);
      if (c.feedback_strategy.modality === 'speech' || c.feedback_strategy.modality === 'both') {
        emit('start', 'model_4 translate');
        c.speech_feedback = await steps.translateToSpeech(c, ws);
        emit('speech_feedback', c.speech_feedback);
      }
    }
    cycles.set(id, c);
    emit('done', { id });
  } catch (e) {
    emit('error', e.message);
  } finally {
    ws.cleanup();
    res.end();
  }
});

// [model_2 evaluate]~ then [model_2 modify]~ — closes the loop by revising object_cards.
app.post('/api/reflect', async (req, res) => {
  const c = cycles.get(req.body.cycle_id);
  if (!c) return res.status(404).json({ error: 'unknown cycle' });
  const { user_reaction, ar_feedback } = req.body;
  const ws = steps.workspaceWith({ reaction_frame: user_reaction.frame });
  try {
    c.user_reaction = user_reaction;
    c.ar_feedback = ar_feedback;
    c.outcome = await steps.evaluateOutcome(c, ws);
    const update = await steps.updateMemory(c, ws);
    cycles.delete(c.id);
    res.json({ outcome: c.outcome, update, object_cards: getCards() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  } finally { ws.cleanup(); }
});

const PORT = Number(process.env.PORT || 5173);
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
