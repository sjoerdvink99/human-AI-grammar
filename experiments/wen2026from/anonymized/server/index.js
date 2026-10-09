import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as p1 from './process1.js';
import { rasterize, encodeAudio, composeCard, duet, DATA_DIR, runDir } from './tools.js';

const app = express();
app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.resolve('public')));
app.use('/files', express.static(DATA_DIR));

const route = (url, fn) => app.post(url, async (req, res) => {
  try { res.json(await fn(req.body, req)); }
  catch (e) { console.error(url, e.message); res.status(500).json({ error: e.message }); }
});

// Process 1
route('/api/p1/question', b => p1.askQuestion(b).then(q => ({ question: q })));             // r2 | r4 | r6
route('/api/p1/brief', b => p1.composeBrief(b).then(r8 => ({ r8 })));                       // r8
route('/api/p1/picture-prompt', b => p1.expandPicturePrompt(b).then(r9 => ({ r9 })));       // r9
route('/api/p1/music-brief', b => p1.expandMusicBrief(b).then(r10 => ({ r10 })));           // r10
route('/api/p1/instrument', b => p1.selectInstrument(b).then(r11 => ({ r11 })));            // r11
route('/api/p1/picture', async b => {                                                       // r12
  const r12 = await p1.generatePicture(b);
  await fs.mkdir(runDir(b.runId), { recursive: true });
  await fs.writeFile(path.join(runDir(b.runId), 'r12.svg'), r12);
  return { r12 };
});
route('/api/p1/rasterize', async b => rasterize(b.runId, await fs.readFile(path.join(runDir(b.runId), 'r12.svg'), 'utf8'))); // r13
route('/api/p1/music', b => p1.generateMusic(b));                                           // r14
route('/api/p1/encode', b => encodeAudio(b.runId));                                         // r15
route('/api/p1/compose', b => composeCard(b.runId, b));                                     // r16

// Process 2: body is the raw WAV of r17
app.post('/api/p2/duet/:runId/:take', express.raw({ type: 'audio/wav', limit: '30mb' }), async (req, res) => {
  try { res.json(await duet(req.params.runId, req.body, Number(req.params.take) || 1)); }
  catch (e) { console.error('duet', e.message); res.status(500).json({ error: e.message }); }
});

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`Scene Song Studio on http://localhost:${port}`));
