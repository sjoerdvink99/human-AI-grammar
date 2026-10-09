import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { ExportItem, ExportedFile, GenerateRequest } from '../shared/types.ts';
import { MODEL_IDS } from '../shared/types.ts';
import { midiFromVoices } from '../shared/midi.ts';
import { generateSamples } from './generate.ts';

const app = express();
app.use(express.json({ limit: '20mb' }));
const root = process.cwd();
const exportDir = path.join(root, 'exports');
fs.mkdirSync(exportDir, { recursive: true });
app.use('/exports', express.static(exportDir));

/** Process 1 & 6: model generation, streamed as NDJSON. */
app.post('/api/generate', async (req, res) => {
  const body = req.body as GenerateRequest;
  const s = body?.settings;
  if (!body?.primer?.notes?.length || !s) return res.status(400).json({ error: 'A primer and sampling settings are required.' });
  if (!s.models.length || !s.models.every((m) => MODEL_IDS.includes(m))) return res.status(400).json({ error: 'Choose at least one model.' });
  if (!s.temperatures.length || s.temperatures.some((t) => !(t > 0 && t <= 2))) return res.status(400).json({ error: 'Temperatures must be in (0, 2].' });
  s.samplesPerRun = Math.max(1, Math.min(16, Math.round(s.samplesPerRun)));
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-cache');
  await generateSamples(body.primer, s, body.session, (e) => res.write(JSON.stringify(e) + '\n'));
  res.end();
});

/** Process 2 & 4: [tool execute] — writes marked samples as Standard MIDI Files. */
app.post('/api/export', (req, res) => {
  const items = (req.body?.items ?? []) as ExportItem[];
  if (!items.length) return res.status(400).json({ error: 'Nothing to export.' });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(exportDir, stamp);
  fs.mkdirSync(dir, { recursive: true });
  const files: ExportedFile[] = items.map((item) => {
    const filename = `${item.kind}-${item.id}.mid`.replace(/[^\w.-]/g, '_');
    fs.writeFileSync(path.join(dir, filename), midiFromVoices(item.voices, item.id));
    return { ...item, filename, url: `/exports/${stamp}/${filename}`, exportedAt: new Date().toISOString() };
  });
  res.json({ files, folder: `exports/${stamp}` });
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(root, 'dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
