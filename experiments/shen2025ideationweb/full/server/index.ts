import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { router } from './routes.ts';

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/api', router);

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
