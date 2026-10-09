import express from 'express';
import { join } from 'node:path';
import { api } from './routes.ts';
import { AUDIO_DIR } from './tts.ts';

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use('/api', api);
app.use('/audio', express.static(AUDIO_DIR));
if (process.env.NODE_ENV === 'production') {
  const dist = join(import.meta.dirname, '..', 'dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}
const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
