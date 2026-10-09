// tool_1 (web application) backend: static files + JSON API for each model step.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, extname } from 'node:path';
import { books, frameworks } from './data.js';
import { composeGenerationRequest, composeRegenerationRequest, composeConceptRequest } from './compose.js';
import { selectConcepts, generateLearningContents, regenerateContent, changeConcept, selectExpression } from './operations.js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

const routes = {
  'GET /api/library': async () => ({
    books,
    frameworks: frameworks.map((f) => ({ grade: f.grade, subject: f.subject, concepts: f.concepts })),
  }),
  // Process 1: compose → model select → model generate~
  'POST /api/generate': async (body) => {
    const generationRequest = composeGenerationRequest(body);
    const concepts = await selectConcepts(generationRequest);
    const learningContents = await generateLearningContents(generationRequest, concepts);
    return { concepts, learningContents };
  },
  // Process 3: compose → model modify~
  'POST /api/regenerate': async (body) => {
    const regenerationRequest = composeRegenerationRequest(body);
    return { learningContent: await regenerateContent(regenerationRequest) };
  },
  // Process 4: compose → model modify~
  'POST /api/concept': async (body) => {
    const conceptRequest = composeConceptRequest(body);
    return { learningContent: await changeConcept(conceptRequest) };
  },
  // Process 7: model select (robot expression)
  'POST /api/expression': async (body) => {
    if (!body?.text || !body?.component) throw Object.assign(new Error('text and component required'), { status: 400 });
    return { expression: await selectExpression(body) };
  },
};

async function readBody(req) {
  let data = '';
  for await (const chunk of req) data += chunk;
  return data ? JSON.parse(data) : {};
}

export const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const route = routes[`${req.method} ${url.pathname}`];
  if (route) {
    try {
      const result = await route(req.method === 'POST' ? await readBody(req) : undefined);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
    } catch (e) {
      console.error(e);
      res.writeHead(e.status || 500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  if (req.method !== 'GET') return res.writeHead(405).end();
  const rel = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
  try {
    const file = await readFile(join(PUBLIC, rel));
    res.writeHead(200, { 'content-type': TYPES[extname(rel)] || 'application/octet-stream' }).end(file);
  } catch {
    res.writeHead(404).end('not found');
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => console.log(`System X running at http://localhost:${port}`));
}
