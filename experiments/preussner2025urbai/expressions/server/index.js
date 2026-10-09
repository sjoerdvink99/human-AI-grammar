import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { createApp, ensureDemoProject } from './app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const store = new Store(process.env.DATA_DIR || path.join(here, '..', 'data'));
await ensureDemoProject(store);
const port = Number(process.env.PORT || 3000);
const server = createApp(store).listen(port, () => console.log(`System X running at http://localhost:${port}`));
server.requestTimeout = 0; // model calls can take minutes
server.headersTimeout = 0;
