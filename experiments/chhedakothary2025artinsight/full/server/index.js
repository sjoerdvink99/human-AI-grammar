import fs from 'node:fs/promises';
import { createServer } from './app.js';
import { DATA_DIR } from './store.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

await fs.mkdir(DATA_DIR, { recursive: true });
createServer().listen(PORT, HOST, () => {
  console.log(`System X running at http://localhost:${PORT}`);
  if (process.env.MODEL_PROVIDER === 'stub') console.log('MODEL_PROVIDER=stub: using canned model output');
});
