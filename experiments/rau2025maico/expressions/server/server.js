import http from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateSamples, DEFAULT_SETTINGS } from './generate.js';
import { parseMelody, toMidi } from '../public/shared/music.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const EXPORTS = join(ROOT, 'exports');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mid': 'audio/midi' };

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readBody(req) {
  let s = '';
  for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}

// [tool execute]: write marked samples as MIDI files.
// items: [{id, voices:[notationString,...]}]
export async function exportSamples(items, kind) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = join(EXPORTS, `${kind}-${stamp}`);
  await mkdir(dir, { recursive: true });
  const files = [];
  for (const it of items) {
    const voices = it.voices.map(v => parseMelody(v).notes);
    const name = `${String(it.id).replace(/[^\w-]/g, '_')}.mid`;
    await writeFile(join(dir, name), toMidi(voices));
    files.push({ id: it.id, url: `/exports/${kind}-${stamp}/${name}` });
  }
  return files;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/api/defaults') return send(res, 200, { settings: DEFAULT_SETTINGS });
    if (req.method === 'POST' && url.pathname === '/api/generate') {
      const { primer, settings, validate } = await readBody(req);
      const out = await generateSamples(primer, settings, { validate: validate !== false });
      return send(res, 200, out);
    }
    if (req.method === 'POST' && url.pathname === '/api/export') {
      const { items, kind } = await readBody(req);
      if (!Array.isArray(items) || !items.length) return send(res, 400, { error: 'Nothing marked for export' });
      return send(res, 200, { files: await exportSamples(items, kind === 'polyphonic' ? 'polyphonic' : 'monophonic') });
    }
    if (req.method === 'GET') {
      const base = url.pathname.startsWith('/exports/') ? ROOT : PUBLIC;
      const rel = url.pathname === '/' ? '/index.html' : url.pathname;
      const file = normalize(join(base, rel));
      if (!file.startsWith(base)) return send(res, 403, 'forbidden', 'text/plain');
      const data = await readFile(file);
      const type = TYPES[extname(file)] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, ...(type === 'audio/midi' ? { 'Content-Disposition': 'attachment' } : {}) });
      return res.end(data);
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    if (e.code === 'ENOENT') return send(res, 404, 'not found', 'text/plain');
    console.error(e);
    send(res, 500, { error: e.message });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 5173);
  http.createServer(handle).listen(port, () => console.log(`System X on http://localhost:${port}`));
}

export { handle };
