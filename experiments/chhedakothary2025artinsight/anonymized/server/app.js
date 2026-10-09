import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SessionStore, IMAGE_TYPES, AUDIO_TYPES } from './sessions.js';
import { generateDescriptions, reviseDescriptions, TOPICS, REVISION_MODES } from './operations.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp({ callModel, dataDir }) {
  const store = new SessionStore(dataDir);
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use(express.static(path.join(here, '..', 'public')));

  const fail = (res, code, msg) => res.status(code).json({ error: msg });
  const publicView = (s) => ({ ...s, imageUrl: `/api/sessions/${s.id}/image` });

  app.get('/api/config', (_req, res) => res.json({ topics: TOPICS, modes: REVISION_MODES }));

  app.param('id', (req, res, next, id) => {
    req.session = store.get(id);
    if (!req.session) return fail(res, 404, 'Session not found');
    next();
  });

  // P1 [model generate]~ ; runs in the background, the client polls the session.
  function startGenerate(s) {
    s.busy = 'generate'; s.error = null; store.save(s);
    generateDescriptions({ imagePath: store.imagePath(s), instruction: s.instruction }, callModel)
      .then((out) => {
        s.title = out.title;
        const { title, ...descr } = out;
        s.versions.push({ ...descr, source: 'generate', at: new Date().toISOString() });
        s.current = s.versions.length - 1;
        s.preferred = null; // a fresh pair has not been chosen between yet
      })
      .catch((e) => { s.error = `Generation failed: ${e.message}`; })
      .finally(() => { s.busy = null; store.save(s); });
  }

  const checkInstruction = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 1000;

  app.post('/api/sessions', (req, res) => {
    const { imageBase64, mime, instruction } = req.body || {};
    if (!IMAGE_TYPES[mime]) return fail(res, 400, 'Unsupported image type');
    if (!checkInstruction(instruction)) return fail(res, 400, 'Instruction must be 1-1000 characters');
    const imageBuffer = Buffer.from(String(imageBase64 || ''), 'base64');
    if (!imageBuffer.length || imageBuffer.length > 10 * 1024 * 1024) return fail(res, 400, 'Image must be 1 byte-10 MB');
    const s = store.create({ imageBuffer, mime, instruction: instruction.trim() });
    startGenerate(s);
    res.status(202).json(publicView(s));
  });

  app.get('/api/sessions/:id', (req, res) => res.json(publicView(req.session)));
  app.get('/api/sessions/:id/image', (req, res) =>
    res.type(req.session.image.mime).sendFile(store.imagePath(req.session)));

  // Loop back to P1 from P4: regenerate from the image, optionally with an edited instruction.
  app.post('/api/sessions/:id/generate', (req, res) => {
    const s = req.session;
    if (s.busy) return fail(res, 409, 'Busy');
    if (req.body?.instruction !== undefined) {
      if (!checkInstruction(req.body.instruction)) return fail(res, 400, 'Instruction must be 1-1000 characters');
      s.instruction = req.body.instruction.trim();
    }
    startGenerate(s);
    res.status(202).json(publicView(s));
  });

  // P2 [human_1 select] r4 + r5 -> r7
  app.post('/api/sessions/:id/preferred', (req, res) => {
    const { choice } = req.body || {};
    if (!['short', 'long'].includes(choice)) return fail(res, 400, 'choice must be short or long');
    req.session.preferred = choice; store.save(req.session);
    res.json(publicView(req.session));
  });

  // P3 [human_1 specify] r1 -> r8
  app.post('/api/sessions/:id/request', (req, res) => {
    const { topic } = req.body || {};
    if (!TOPICS[topic]) return fail(res, 400, 'Unknown topic');
    req.session.request = { topic, at: new Date().toISOString() }; store.save(req.session);
    res.json(publicView(req.session));
  });

  // P3 [human_2 generate] -> r9, with r10 from [tool translate] done in the describer's browser.
  app.post('/api/sessions/:id/voice', (req, res) => {
    const s = req.session;
    if (!s.request) return fail(res, 409, 'No question has been asked yet');
    const { audioBase64, mime, transcript } = req.body || {};
    const text = String(transcript || '').trim();
    if (!text) return fail(res, 400, 'Transcript is empty');
    if (text.length > 5000) return fail(res, 400, 'Transcript is too long');
    let audioBuffer = null, base = null;
    if (audioBase64) {
      base = String(mime || '').split(';')[0];
      if (!AUDIO_TYPES[base]) return fail(res, 400, 'Unsupported audio type');
      audioBuffer = Buffer.from(audioBase64, 'base64');
    }
    res.status(201).json(store.addVoiceNote(s, { audioBuffer, mime: base, transcript: text }));
  });

  app.get('/api/sessions/:id/voice/:noteId/audio', (req, res) => {
    const note = req.session.voiceNotes.find((n) => n.id === req.params.noteId);
    if (!note?.audioFile) return fail(res, 404, 'No audio');
    res.type(note.mime).sendFile(path.join(store.dir(req.session.id), note.audioFile));
  });

  // P4 [human_1 select] -> r11, then [model modify]~ -> r4_2, r5_2, r6_2
  app.post('/api/sessions/:id/revise', (req, res) => {
    const s = req.session;
    const { mode } = req.body || {};
    if (s.busy) return fail(res, 409, 'Busy');
    if (!REVISION_MODES[mode]) return fail(res, 400, 'Unknown revision mode');
    const cur = s.versions[s.current];
    const note = s.voiceNotes.at(-1);
    if (!cur) return fail(res, 409, 'Nothing to revise yet');
    if (!note) return fail(res, 409, 'No voice note yet');
    s.busy = 'revise'; s.error = null; store.save(s);
    reviseDescriptions({
      imagePath: store.imagePath(s), instruction: s.instruction,
      short_description: cur.short_description, long_description: cur.long_description, details: cur.details,
      transcript: note.transcript, mode,
    }, callModel)
      .then((out) => {
        s.versions.push({ ...out, source: 'revise', mode, voiceNoteId: note.id, at: new Date().toISOString() });
        s.current = s.versions.length - 1;
      })
      .catch((e) => { s.error = `Revision failed: ${e.message}`; })
      .finally(() => { s.busy = null; store.save(s); });
    res.status(202).json(publicView(s));
  });

  // Earlier versions are kept; the owner may go back to one.
  app.post('/api/sessions/:id/revert', (req, res) => {
    const v = Number(req.body?.version);
    if (!Number.isInteger(v) || v < 0 || v >= req.session.versions.length) return fail(res, 400, 'Unknown version');
    req.session.current = v; store.save(req.session);
    res.json(publicView(req.session));
  });

  return app;
}
