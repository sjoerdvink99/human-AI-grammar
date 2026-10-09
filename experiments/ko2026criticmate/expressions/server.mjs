import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { STEPS } from './lib/steps.mjs';
import { DEFAULT_GUIDELINES } from './lib/defaultGuidelines.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const UPLOADS = path.join(ROOT, 'data', 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

// The representations each model step may see = the state preceding it in design.json.
// `screenshot` is resolved server-side from its id; `default_guidelines` is injected from the server.
export const STEP_INPUTS = {
  extractSections: ['screenshot', 'task', 'default_guidelines'],
  extractComponents: ['screenshot', 'task', 'sections'],
  generateComponentAnalyses: ['screenshot', 'task', 'sections', 'components'],
  composeSectionAnalyses: ['screenshot', 'task', 'sections', 'components', 'component_analyses'],
  composeGuidelines: ['screenshot', 'task', 'component_analyses', 'section_analyses', 'default_guidelines', 'priorities'],
  modifyGuidelines: ['screenshot', 'task', 'component_analyses', 'section_analyses', 'guidelines', 'guideline_notes'],
  evaluateSectionGaps: ['screenshot', 'task', 'component_analyses', 'section_analyses', 'guidelines'],
  evaluateComponentGaps: ['screenshot', 'task', 'component_analyses', 'section_analyses', 'guidelines', 'section_gaps'],
  composeRootCauses: ['screenshot', 'task', 'component_analyses', 'section_analyses', 'guidelines', 'section_gaps', 'component_gaps'],
  generateCritiques: ['screenshot', 'task', 'component_analyses', 'section_analyses', 'guidelines', 'section_gaps', 'component_gaps', 'root_causes'],
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json' };

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
async function readBody(req, limit = 25e6) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw new Error('Body too large'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
function screenshotPath(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{16}\.(png|jpg|webp)$/.test(id)) throw new Error('Invalid screenshot id');
  const p = path.join(UPLOADS, id);
  if (!fs.existsSync(p)) throw new Error('Screenshot not found; upload it again');
  return p;
}

export function buildInput(step, body) {
  const input = {};
  for (const key of STEP_INPUTS[step]) {
    if (key === 'screenshot') input.screenshot = { path: screenshotPath(body.screenshot?.id) };
    else if (key === 'default_guidelines') input.default_guidelines = DEFAULT_GUIDELINES;
    else input[key] = body[key];
  }
  if (typeof input.task !== 'string' || !input.task.trim()) throw new Error('A task description is required');
  return input;
}

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/api/default-guidelines') return send(res, 200, DEFAULT_GUIDELINES);

    if (req.method === 'POST' && url.pathname === '/api/upload') {
      const { dataUrl } = await readBody(req);
      const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(dataUrl || '');
      if (!m) return send(res, 400, { error: 'Upload a PNG, JPEG or WebP image' });
      const buf = Buffer.from(m[2], 'base64');
      const id = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16) + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
      fs.writeFileSync(path.join(UPLOADS, id), buf);
      return send(res, 200, { id, url: `/uploads/${id}` });
    }

    const stepMatch = /^\/api\/steps\/(\w+)$/.exec(url.pathname);
    if (req.method === 'POST' && stepMatch) {
      const step = stepMatch[1];
      if (!STEPS[step]) return send(res, 404, { error: `Unknown step ${step}` });
      const body = await readBody(req);
      const t0 = Date.now();
      const output = await STEPS[step](buildInput(step, body));
      console.log(`[step] ${step} ok in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      return send(res, 200, { output });
    }

    if (req.method === 'GET') {
      let file;
      if (url.pathname.startsWith('/uploads/')) file = path.join(UPLOADS, path.basename(url.pathname));
      else file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
      if (!file.startsWith(PUBLIC) && !file.startsWith(UPLOADS)) return send(res, 403, { error: 'Forbidden' });
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, { error: 'Not found' });
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      return fs.createReadStream(file).pipe(res);
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(`[error] ${url.pathname}: ${e.message}`);
    send(res, 500, { error: e.message });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.requestTimeout = 0; // model calls can take minutes
  server.headersTimeout = 0;
  const port = Number(process.env.PORT || 3000);
  server.listen(port, () => console.log(`System X running at http://localhost:${port} (provider: ${process.env.MODEL_PROVIDER || 'claude-cli'})`));
}
