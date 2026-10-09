// HTTP server: static frontend + the two model steps of the design.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './lib/model.mjs';
import { LENSES } from './public/tools.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = Number(process.env.PORT || 5173);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

// ---------- P1: model_1 generate~  (r1_1 + r2_1 -> r3_1) ----------
export async function generateSuggestion({ document, prompt }) {
  if (!String(prompt || '').trim()) throw new Error('Prompt (r2) is empty');
  const system = [
    'You are a writing assistant embedded in a document editor.',
    'The writer gives you their current document and a request.',
    'Respond ONLY with text the writer could paste into their document: no preamble, no explanations, no markdown headings, no quotation marks around the whole answer.',
    'Match the language, voice, and tense of the document. Keep it concise unless asked otherwise.',
  ].join(' ');
  const user = `<document>\n${document || '(empty document)'}\n</document>\n\n<request>\n${prompt}\n</request>`;
  const { text } = await callModel({ system, prompt: user });
  const suggestion = text.trim();
  if (!suggestion) throw new Error('Model returned no text');
  return { suggestion };
}

// ---------- P2: model_2 assign  (r1_2 + r5_1 + r6_1 -> r7_1*) ----------
export async function assignLabelsModel({ document, lens, items }) {
  const L = LENSES[lens];
  if (!L) throw new Error(`Unknown lens ${lens}`);
  if (!Array.isArray(items) || !items.length) return { labels: [] };
  const schema = {
    type: 'object',
    properties: {
      labels: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' }, label: { type: 'string', enum: L.labels } },
          required: ['id', 'label'],
        },
      },
    },
    required: ['labels'],
  };
  const system = `You are an annotator. For every sentence, assign exactly one label describing ${L.describe}. Allowed labels: ${L.labels.join(', ')}. Return one entry per sentence id.`;
  const body = items.map(it => {
    const sug = lens === 'reliance' && it.linkedSuggestions?.length
      ? `\n   linked AI text: ${it.linkedSuggestions.map(s => JSON.stringify(s)).join(' | ')}` : '';
    return `- ${it.id}: ${JSON.stringify(it.text)}${sug}`;
  }).join('\n');
  const user = `Full document for context:\n<document>\n${document}\n</document>\n\nLens: ${L.name}\nSentences to label:\n${body}\n\nReturn JSON {"labels":[{"id":..., "label":...}]}.`;
  const { json } = await callModel({ system, prompt: user, schema });
  const labels = Array.isArray(json?.labels) ? json.labels : [];
  return { labels: labels.filter(x => x && typeof x.id === 'string').map(x => ({ id: x.id, label: String(x.label) })) };
}

async function readJson(req) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 2e6) throw new Error('Body too large'); }
  return body ? JSON.parse(body) : {};
}

const routes = { '/api/generate': generateSuggestion, '/api/assign': assignLabelsModel };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'POST' && routes[url.pathname]) {
      const t0 = Date.now();
      const result = await routes[url.pathname](await readJson(req));
      console.log(`${url.pathname} ${Date.now() - t0}ms`);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(result));
    }
    let p = path.normalize(path.join(ROOT, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    const data = await fs.readFile(p);
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    const code = e.code === 'ENOENT' ? 404 : 500;
    if (code === 500) console.error(e.message);
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
}
