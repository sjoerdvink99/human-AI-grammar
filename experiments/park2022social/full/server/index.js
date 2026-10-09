import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateCommunity, generateCommunityAlternative, whatIf, moderate, conversationAlternatives } from './pipeline.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

async function body(req) {
  let s = '';
  for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}

function sendJSON(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
}

// Long multi-step processes stream NDJSON progress events (the ~ loading/streaming state).
async function stream(res, run) {
  res.writeHead(200, { 'content-type': 'application/x-ndjson' });
  const emit = (e) => res.write(JSON.stringify(e) + '\n');
  try { await run(emit); } catch (e) { emit({ stage: 'error', error: e.message }); }
  res.end();
}

const routes = {
  'POST /api/community': (b, res) => stream(res, (emit) => generateCommunity(b.design, emit)),                       // P1
  'POST /api/community/alternative': (b, res) => stream(res, (emit) => generateCommunityAlternative(b.design, b.personas, emit)), // P4
  'POST /api/whatif': async (b, res) => sendJSON(res, 200, await whatIf(b.conversation, b.utteranceId, b.responder)), // P2
  'POST /api/moderate': async (b, res) => sendJSON(res, 200, await moderate(b.whatifConversation, b.trollReplyId, b.moderatorComment, b.personas)), // P3
  'POST /api/alternatives': async (b, res) => sendJSON(res, 200, await conversationAlternatives(b.conversation, b.utteranceId, b.responder, b.k)), // P5
};

export const server = http.createServer(async (req, res) => {
  try {
    const route = routes[`${req.method} ${req.url}`];
    if (route) return await route(await body(req), res);
    if (req.method !== 'GET') return sendJSON(res, 404, { error: 'not found' });
    const rel = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
    const file = join(PUBLIC, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(PUBLIC)) return sendJSON(res, 403, { error: 'forbidden' });
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    if (e.code === 'ENOENT') return sendJSON(res, 404, { error: 'not found' });
    if (!res.headersSent) sendJSON(res, 400, { error: e.message });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`Simonline forum on http://localhost:${PORT} (provider: ${process.env.MODEL_PROVIDER || 'claude-cli'})`));
}
