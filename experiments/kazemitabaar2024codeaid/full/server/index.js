// HTTP server: static frontend + JSON API. No dependencies.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as proc from './processes.js';
import { registerResponse, pendingFeedback, recordFeedback, getThread } from './store.js';
import { MODEL_CONFIG } from './model.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

// route -> { run, requireFeedback (V2 gate, process 14), kind }
const routes = {
  'POST /api/v2/general': { run: proc.generalQuestionV2, gated: true, kind: 'general_v2' },
  'POST /api/v2/pseudocode': { run: proc.generateInteractivePseudocode, gated: false },
  'POST /api/v2/context': { run: proc.questionFromCodeV2, gated: true, kind: 'context_v2' },
  'POST /api/v2/write': { run: proc.helpWriteCodeV2, gated: true, kind: 'write_v2' },
  'POST /api/v2/explain': { run: proc.explainCodeV2, gated: true, kind: 'explain_v2' },
  'POST /api/v2/fix': { run: proc.helpFixCodeV2, gated: true, kind: 'fix_v2' },
  'POST /api/followup': { run: proc.followUp, gated: 'by-thread', kind: 'followup' },
  'POST /api/v1/general': { run: proc.generalQuestionV1, gated: false, kind: 'general_v1' },
  'POST /api/v1/context': { run: proc.questionFromCodeV1, gated: false, kind: 'context_v1' },
  'POST /api/v1/write': { run: proc.helpWriteCodeV1, gated: false, kind: 'write_v1' },
  'POST /api/v1/explain': { run: proc.explainCodeV1, gated: false, kind: 'explain_v1' },
  'POST /api/v1/fix': { run: proc.helpFixCodeV1, gated: false, kind: 'fix_v1' },
  'POST /api/v1/explore': { run: proc.inlineExploration, gated: false, kind: 'explore_v1' },
};

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

async function readBody(req) {
  let data = '';
  for await (const chunk of req) { data += chunk; if (data.length > 200000) throw Object.assign(new Error('Body too large'), { status: 413 }); }
  return data ? JSON.parse(data) : {};
}

export const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const sid = String(req.headers['x-session'] || 'anon').slice(0, 64);
  try {
    if (url.pathname === '/api/state' && req.method === 'GET') {
      return send(res, 200, { pendingFeedback: pendingFeedback(sid), models: MODEL_CONFIG });
    }
    if (url.pathname === '/api/feedback' && req.method === 'POST') {
      return send(res, 200, recordFeedback(sid, await readBody(req)));
    }
    const route = routes[`${req.method} ${url.pathname}`];
    if (route) {
      const body = await readBody(req);
      let gated = route.gated;
      if (gated === 'by-thread') gated = getThread(body.threadId)?.version === 'v2';
      if (gated && pendingFeedback(sid).length) {
        return send(res, 409, { error: 'Please rate the usefulness of the previous response first.', pendingFeedback: pendingFeedback(sid) });
      }
      const result = await route.run(body);
      if (route.kind) result.responseId = registerResponse(sid, { threadId: result.threadId, kind: route.kind, requireFeedback: Boolean(gated) });
      return send(res, 200, result);
    }
    if (req.method !== 'GET') return send(res, 404, { error: 'Not found' });
    const path = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!path.startsWith(PUBLIC)) return send(res, 403, { error: 'Forbidden' });
    const file = await readFile(path).catch(() => null);
    if (!file) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(file);
  } catch (e) {
    console.error(e);
    send(res, e.status || (e instanceof SyntaxError ? 400 : 500), { error: e.message || 'Server error' });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT} (model_1=${MODEL_CONFIG.model_1.model}, model_2=${MODEL_CONFIG.model_2.model}${process.env.MOCK_MODEL ? ', MOCK' : ''})`));
}
