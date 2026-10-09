// HTTP server: static frontend + one endpoint per design transformation.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from './src/pipeline.mjs';
import { evaluateAgreement } from './src/metrics.mjs';
import { translateEvaluator, executeEvaluator } from './src/evaluator.mjs';
import { parseCsv } from './src/csv.mjs';
import { listTemplates, extractTemplate } from './src/templates.mjs';
import { MODELS } from './src/llm.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

function prepare(b) {
  const items = P.validateItems(b.items);
  const spec = P.validateSpec(b.mode, b.spec);
  return { mode: b.mode, items, spec, labels: P.labelSpace(b.mode, spec), model: MODELS.includes(b.model) ? b.model : 'haiku' };
}

// Each route is a single transformation; the frontend runs them in the design's order.
export const routes = {
  'POST /api/step/compose': (b) => { const x = prepare(b); return { prompts: P.composeJudgePrompts({ ...x, context: b.context }), labels: x.labels }; },
  'POST /api/step/generate': (b) => P.generateJudgments(b.prompts).then((judgments) => ({ judgments })),
  'POST /api/step/extract': (b) => P.extractRationales(b.judgments, b.model).then((rationales) => ({ rationales })),
  'POST /api/step/evaluate': (b) => P.scoreJudgments(b.judgments, b.labels, b.model).then((scores) => ({ scores })),
  'POST /api/step/select': (b) => ({ labels: P.selectLabels(b.scores) }),
  'POST /api/step/modify': (b) => ({ prompts: P.modifyPrompts(b.prompts, b.rationales, b.prelim) }),
  'POST /api/step/agreement': (b) => ({ table: evaluateAgreement(b) }),
  'POST /api/csv': (b) => ({ table: parseCsv(String(b.text ?? '')) }),
  'POST /api/translate': (b) => ({ compiled: translateEvaluator(b) }),
  'POST /api/execute': (b) => executeEvaluator(b.compiled, b.table).then((result) => ({ result })),
  'GET /api/templates': () => ({ templates: listTemplates() }),
  'POST /api/templates/extract': (b) => extractTemplate(b.id),
};

async function readBody(req) {
  let s = '';
  for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const key = `${req.method} ${url.pathname}`;
  if (routes[key]) {
    try {
      const out = await routes[key](await readBody(req));
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    } catch (e) {
      console.error(key, e.message);
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  const file = path.join(root, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(root)) return res.writeHead(403).end();
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' }).end(data);
  } catch { res.writeHead(404).end('not found'); }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => console.log(`System X on http://localhost:${port}`));
}
export default server;
