import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assignSpeechLabels } from './speechLabels.js';
import type { SpeechLabelRequestItem } from '../shared/labels.js';

const app = express();
app.use(express.json({ limit: '1mb' }));

// [model assign] transcripts_1 -> speech_labels_1
app.post('/api/speech-labels', async (req, res) => {
  const items = (req.body?.items ?? []) as SpeechLabelRequestItem[];
  if (!Array.isArray(items)) return res.status(400).json({ error: 'items must be an array' });
  const clean = items
    .filter((i) => i && typeof i.utteranceId === 'string')
    .map((i) => ({
      utteranceId: i.utteranceId,
      speaker: i.speaker === 'robot' ? ('robot' as const) : ('human' as const),
      text: String(i.text ?? '').slice(0, 1000),
    }));
  try {
    res.json({ labels: await assignSpeechLabels(clean) });
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
