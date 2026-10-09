// HTTP routes: one endpoint per model operation of design.json.
import express, { Request, Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { anchorTrack } from '../shared/tools.ts';
import { CharId, Point, Track } from '../shared/types.ts';
import * as M from './prompts.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

const route = (path: string, fn: (body: any) => Promise<unknown>) =>
  app.post(path, async (req: Request, res: Response) => {
    try {
      res.json(await fn(req.body));
    } catch (e) {
      console.error(path, e);
      res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

const isChar = (c: unknown): c is CharId => c === 'A' || c === 'B';
const isPoint = (p: any): p is Point => p && Number.isFinite(p.x) && Number.isFinite(p.y);
const frames = (n: unknown) => Math.max(5, Math.min(120, Math.round(Number(n) || 40)));

// process 1 — model_6 expand
route('/api/setting/expand', async ({ setting }) => ({ setting: await M.expandSetting(setting) }));

// process 2 — model_7 generate (one portrait per character → collection)
route('/api/portraits', async ({ setting }) => {
  const ids: CharId[] = ['A', 'B'];
  const portraits = await Promise.all(ids.map(async (c) => ({ character: c, dataUrl: await M.generatePortrait(setting, c) })));
  return { portraits };
});

// model_1 extract (processes 3, 4, 10)
route('/api/motion/extract', async ({ motion }) => ({ action: await M.extractAction(motion) }));

// model_2 assign (processes 3, 4, 10)
route('/api/motion/active', async ({ motion, action }) => ({ active: await M.assignActiveFromMotion(motion, action) }));

// model_3 generate (processes 3, 6, 7)
route('/api/motion/proactive', async (b) => {
  if (!isChar(b.active) || !isPoint(b.start?.A) || !isPoint(b.start?.B)) throw new Error('bad input');
  const input = { action: b.action, active: b.active, start: b.start, frames: frames(b.frames), user: b.user };
  const track: Track = await M.generateProactive(input);
  return { track: anchorTrack(track, b.start[b.active]) };
});

// model_4 generate (processes 3, 6, 7)
route('/api/motion/reactive', async (b) => {
  if (!isChar(b.active) || !Array.isArray(b.activeTrack)) throw new Error('bad input');
  const reactor: CharId = b.active === 'A' ? 'B' : 'A';
  const input = { action: b.action, active: b.active, start: b.start, frames: frames(b.frames), user: b.user, activeTrack: b.activeTrack };
  const track = await M.generateReactive(input);
  return { track: anchorTrack(track, b.start[reactor]) };
});

// model_6 generate (processes 4, 10) — narration_prompt → sentence
route('/api/narrate', async ({ narrationPrompt }) => ({ sentence: await M.narrate(narrationPrompt) }));

// model_6 generate (process 5) — sentence_prompt → story_sentence
route('/api/sentence/generate', async ({ sentencePrompt }) => ({ sentence: await M.generateSentence(String(sentencePrompt ?? '')) }));

// model_5 translate (process 6)
route('/api/sentence/embed', async ({ sentence }) => ({ embedding: await M.embedSentence(M.cleanSentence(sentence)) }));

// model_6 assign (process 6)
route('/api/sentence/active', async ({ setting, sentence, action }) => ({ active: await M.assignActiveFromSentence(setting, sentence, action) }));

const dist = join(import.meta.dirname, '..', 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
