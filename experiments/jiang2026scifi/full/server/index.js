import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTropeDatabase, TropeIndex, matchSeedTrope, matchAdditiveTropes } from './tropes.js';
import {
  ELEMENT_CATEGORIES, normalizeSettings,
  extractTropeAttributes, generateCombinationInspirations,
  extractImplicitConstraints, expandConstraintChanges, generateTransformationInspirations,
} from './novelty.js';
import { extractConsistencyFrame } from './consistencyFrame.js';
import { runConsistencyLoop, CONSISTENCY_TAGS, THRESHOLD } from './storyline.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, '..', 'public');
const PORT = Number(process.env.PORT || 5173);

const tropeDatabase = loadTropeDatabase();
const index = new TropeIndex(tropeDatabase);
const tropeById = (id) => {
  const t = tropeDatabase.find((r) => r.id === id);
  if (!t) throw httpError(400, `unknown trope ${id}`);
  return t;
};

function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

function requireBlock(block) {
  if (!block || typeof block !== 'object') throw httpError(400, 'block required');
  if (block.kind !== 'world') throw httpError(400, 'the target must be a worldbuilding block');
  if (!`${block.title || ''}${block.text || ''}`.trim()) throw httpError(400, 'the block is empty — write a seed idea first');
  return block;
}

const routes = {
  'GET /api/meta': () => ({ elementCategories: ELEMENT_CATEGORIES, consistencyTags: CONSISTENCY_TAGS, threshold: THRESHOLD }),
  'GET /api/tropes': () => tropeDatabase,

  // ---- Process 2: combination ----
  // seedTropeId is set when the writer overrides the matched seed (modifying the seed idea).
  'POST /api/combination/match': ({ block, settings, seedTropeId }) => {
    const { seedTrope, alternatives } = seedTropeId
      ? { seedTrope: tropeById(seedTropeId), alternatives: [] }
      : matchSeedTrope(index, requireBlock(block));
    const additive = matchAdditiveTropes(index, seedTrope, normalizeSettings(settings));
    return { seedTrope, alternatives, ...additive };
  },
  'POST /api/combination/extract': ({ seedTropeId, additiveTropeId, settings }) =>
    extractTropeAttributes(tropeById(seedTropeId), tropeById(additiveTropeId), settings),
  'POST /api/combination/generate': ({ tropeAttributes, settings }) => {
    if (!tropeAttributes?.seed?.attributes || !tropeAttributes?.additive?.attributes) throw httpError(400, 'tropeAttributes required');
    return generateCombinationInspirations(tropeAttributes, settings);
  },

  // ---- Process 3: transformation ----
  'POST /api/transformation/match': ({ block }) => matchSeedTrope(index, requireBlock(block)),
  'POST /api/transformation/extract': ({ seedTropeId, settings }) =>
    extractImplicitConstraints(tropeById(seedTropeId), settings).then((implicitConstraints) => ({ implicitConstraints })),
  'POST /api/transformation/expand': ({ implicitConstraints, settings }) => {
    if (!Array.isArray(implicitConstraints) || !implicitConstraints.length) throw httpError(400, 'implicitConstraints required');
    return expandConstraintChanges(implicitConstraints, settings).then((constraintChanges) => ({ constraintChanges }));
  },
  'POST /api/transformation/generate': ({ constraintChanges, settings }) => {
    if (!Array.isArray(constraintChanges) || !constraintChanges.length) throw httpError(400, 'constraintChanges required');
    return generateTransformationInspirations(constraintChanges, settings);
  },

  // ---- Process 4: consistency ----
  'POST /api/storyline/frame': ({ canvas, targetId }) => {
    try { return extractConsistencyFrame(canvas, targetId); } catch (e) { throw httpError(400, e.message); }
  },
};

async function readBody(req) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 2e6) throw httpError(413, 'body too large'); }
  if (!body) return {};
  try { return JSON.parse(body); } catch { throw httpError(400, 'invalid JSON'); }
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404).end('not found'); }
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const key = `${req.method} ${url.pathname}`;
    try {
      if (key === 'POST /api/storyline/run') {
        // Streams the generate → evaluate → execute loop as NDJSON events.
        const { frame, settings } = await readBody(req);
        if (!frame?.target) throw httpError(400, 'consistency frame required');
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' });
        try {
          await runConsistencyLoop(frame, settings, (ev) => res.write(JSON.stringify(ev) + '\n'));
        } catch (e) {
          res.write(JSON.stringify({ type: 'error', message: e.message }) + '\n');
        }
        res.end();
        return;
      }
      const handler = routes[key];
      if (handler) {
        const body = req.method === 'POST' ? await readBody(req) : {};
        const result = await handler(body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
        return;
      }
      if (req.method === 'GET') return serveStatic(req, res);
      throw httpError(404, 'not found');
    } catch (e) {
      if (!res.headersSent) res.writeHead(e.status || 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
      if (!e.status) console.error(e);
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
}
