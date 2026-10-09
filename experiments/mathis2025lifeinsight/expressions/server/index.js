import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAnswer, validateAnswerRequest } from './model.js';
import { DEFAULT_SYSTEM_PROMPT } from './prompts.js';

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readJson(req, limit = 8 * 1024 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('request too large'), { status: 413 });
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/api/config') {
      return send(res, 200, { defaultSystemPrompt: DEFAULT_SYSTEM_PROMPT });
    }
    if (req.method === 'POST' && req.url === '/api/answer') {
      const body = await readJson(req);
      const errors = validateAnswerRequest(body);
      if (errors.length) return send(res, 400, { error: errors.join('; ') });
      const answer = await generateAnswer(body);
      return send(res, 200, { answer });
    }
    if (req.method === 'GET') {
      const path = normalize(join(PUBLIC, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0])));
      if (!path.startsWith(PUBLIC)) return send(res, 403, 'forbidden', 'text/plain');
      const data = await readFile(path).catch(() => null);
      if (!data) return send(res, 404, 'not found', 'text/plain');
      return send(res, 200, data, TYPES[extname(path)] || 'application/octet-stream');
    }
    send(res, 405, { error: 'method not allowed' });
  } catch (e) {
    console.error(e);
    send(res, e.status || 500, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
