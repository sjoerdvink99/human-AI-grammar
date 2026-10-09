// System X server: static frontend + one endpoint per transformation.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ops from './lib/operations.js';
import { composeWorkedExample } from './lib/compose.js';
import { createStore } from './lib/store.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const store = createStore(process.env.EXAMPLES_FILE || join(root, 'data', 'examples.json'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

export const routes = {
  'POST /api/context-candidates': async (b) => ({ context_candidates: await ops.generateContextCandidates(b) }),
  'POST /api/context-feedback': async (b) => ({ context_feedback: await ops.evaluateContext(b) }),
  'POST /api/problem-candidates': async (b) => ({ problem_candidates: await ops.generateProblemCandidates(b) }),
  'POST /api/table-schemas': async (b) => ({ table_schemas: await ops.generateTableSchemas(b) }),
  'POST /api/sample-tables': async (b) => ({ sample_tables: await ops.generateSampleTables(b) }),
  'POST /api/code-feedback': async (b) => ({ code_feedback: await ops.evaluateCodeWithData(b) }),
  'POST /api/code-feedback-again': async (b) => ({ code_feedback: await ops.evaluateCode(b) }),
  'POST /api/examples': async (b) => ({ worked_example: store.add(composeWorkedExample(b)) }),
  'GET /api/examples': async () => ({ peer_examples: store.list() }),
};

async function readBody(req) {
  let data = '';
  for await (const chunk of req) data += chunk;
  return data ? JSON.parse(data) : {};
}

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

export const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const handler = routes[`${req.method} ${url.pathname}`];
  if (handler) {
    try {
      send(res, 200, await handler(req.method === 'POST' ? await readBody(req) : {}));
    } catch (e) {
      console.error(e.message);
      send(res, e.status || 502, { error: e.message });
    }
    return;
  }
  if (req.method !== 'GET') return send(res, 404, { error: 'not found' });
  const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
  try {
    send(res, 200, await readFile(join(root, 'public', path)), MIME[extname(path)] || 'application/octet-stream');
  } catch {
    send(res, 404, 'Not found', 'text/plain');
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => console.log(`System X running at http://localhost:${port}`));
}
