import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { operations, DEFAULT_ADVISOR_PROMPT, SCRIPTED_TOPICS, MAX_FOLLOWUPS } from './src/operations.js';
import { ValidationError } from './src/validate.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

// Route -> transformation in design.json
const routes = {
  '/api/intake_question': operations.generateIntakeQuestion,
  '/api/followup_question': operations.generateFollowupQuestion,
  '/api/activity_summary': operations.composeActivitySummary,
  '/api/activity_options': operations.generateActivityOptions,
  '/api/counterproposal': operations.generateCounterproposal,
  '/api/counterproposal/modify': operations.modifyCounterproposal,
  '/api/final_decision': operations.composeFinalDecision,
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 1e6) throw new ValidationError('Request too large');
  }
  return data ? JSON.parse(data) : {};
}

/** Generative steps: retry once when the model output fails validation. */
async function runGenerative(op, input) {
  try {
    return await op(input);
  } catch (e) {
    // Input validation fails before any model call, so a retry there is cheap and fails the same way.
    if (e instanceof SyntaxError || e instanceof ValidationError || /no JSON/.test(e.message)) return await op(input);
    throw e;
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/api/config') {
      return send(res, 200, { advisor_prompt: DEFAULT_ADVISOR_PROMPT, scripted_topics: SCRIPTED_TOPICS, max_followups: MAX_FOLLOWUPS });
    }
    if (req.method === 'POST' && routes[url.pathname]) {
      const input = await readBody(req);
      const started = Date.now();
      const out = await runGenerative(routes[url.pathname], input);
      console.log(`${url.pathname} ${Date.now() - started}ms`);
      return send(res, 200, out);
    }
    if (req.method === 'GET') {
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.join(root, 'public', path.normalize(rel));
      if (!file.startsWith(path.join(root, 'public'))) return send(res, 403, { error: 'forbidden' });
      const content = await readFile(file).catch(() => null);
      if (content) return send(res, 200, content, MIME[path.extname(file)] || 'application/octet-stream');
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(url.pathname, e.message);
    send(res, e instanceof ValidationError || e instanceof SyntaxError ? 422 : 502, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`System X advisor running at http://localhost:${PORT}`));
