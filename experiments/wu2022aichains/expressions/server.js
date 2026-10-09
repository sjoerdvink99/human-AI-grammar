import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ops from './lib/operations.js';
import { defaultReviewChain, validateReviewChain } from './lib/reviewChain.js';

const ROOT = fileURLToPath(new URL('./public/', import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

// POST /api/<route> → operation. Each name matches a transformation in design.json (see README).
export const ROUTES = {
  'review/extract': ops.extractProblems,                 // P1 [model extract]
  'review/suggest': ops.generateSuggestions,             // P1 [model generate]~
  'review/compose': ops.composeReview,                   // P1/P2/P3 [model compose]~
  'review/ideate': ops.generatePromptedSuggestions,      // P3 [model generate]~
  'review/chain/validate': async ({ review_chain }) => ({ review_chain: validateReviewChain(review_chain) }), // P4 [human modify]
  'flashcards/interactions': ops.generateInteractionTypes, // P5
  'flashcards/examples': ops.generateEnglishExamples,      // P5
  'flashcards/translate': ops.translateToFrench,           // P5 [model translate]~
  'metaphors/traits': ops.generateTraits,                  // P6
  'metaphors/metaphors': ops.generateMetaphors,            // P6
  'vis/describe': ops.describeVisualization,             // P7 [model translate]
  'vis/constraints': ops.extractRelevantConstraints,     // P7 [model extract]
  'vis/evaluate': ops.evaluateVisualization,             // P7 [model evaluate]~
  'vis/fix': ops.fixVisualization,                       // P7 [model modify]~
  'text/shorthand-type': ops.classifyShorthand,          // P8 [model assign]
  'text/expand': ops.expandShorthand,                    // P8 [model expand]~
  'text/phrase-type': ops.classifyPhrase,                // P9 [model assign]
  'text/complete': ops.generateCompletions,              // P9 [model generate]~
};

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 1e6) throw new Error('Request too large');
  }
  return data ? JSON.parse(data) : {};
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api/review/chain/default' && req.method === 'GET') {
        return send(res, 200, { review_chain: defaultReviewChain() });
      }
      if (url.pathname.startsWith('/api/')) {
        const fn = ROUTES[url.pathname.slice(5)];
        if (!fn || req.method !== 'POST') return send(res, 404, { error: 'Not found' });
        const body = await readBody(req);
        const started = Date.now();
        const result = await fn(body);
        console.log(`${url.pathname} ${Date.now() - started}ms`);
        return send(res, 200, result);
      }
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const path = normalize(join(ROOT, rel));
      if (!path.startsWith(ROOT)) return send(res, 403, 'Forbidden', 'text/plain');
      const file = await readFile(path);
      return send(res, 200, file, TYPES[extname(path)] || 'application/octet-stream');
    } catch (e) {
      if (e.code === 'ENOENT') return send(res, 404, 'Not found', 'text/plain');
      console.error(url.pathname, e.message);
      return send(res, 400, { error: e.message });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
}
