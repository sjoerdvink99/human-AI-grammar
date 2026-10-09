// HTTP server: static front end + JSON API. Each route is labelled with the design step it runs.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BOOKS, getBook } from './data/books.js';
import { VISUAL_CONTEXTS } from './data/visualContexts.js';
import { FRAMEWORKS, getFramework } from './data/frameworks.js';
import { CONCEPT_SET, DOMAINS, EXPRESSIONS, MODES } from './data/concepts.js';
import { DEFAULT_PROMPT_INSTRUCTIONS } from './data/promptInstructions.js';
import { DENSITIES, validateSettings, validateConcepts, validatePartText } from './validate.js';
import * as tools from './tools.js';
import * as steps from './steps.js';
import * as store from './store.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const SPEECH = join(process.cwd(), 'data', 'speech');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wav': 'audio/wav', '.svg': 'image/svg+xml', '.json': 'application/json' };

const send = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((resolve, reject) => {
  let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
});
const mustLoad = (id) => { const p = store.load(id); if (!p) throw Object.assign(new Error('project not found'), { status: 404 }); return p; };

/** Keep delegation in step with the current learning contents (parent overrides are kept). */
function refreshDelegation(p) {
  if (!p.delegation) return;
  p.delegation = tools.assignDelegation({ mode: p.delegation.mode, book: getBook(p.bookId), learningContents: p.learningContents, frameworks: FRAMEWORKS, overrides: p.delegation.overrides });
}

const routes = {
  'GET /api/library': async () => ({
    books: BOOKS, visualContexts: VISUAL_CONTEXTS, frameworks: FRAMEWORKS, conceptSet: CONCEPT_SET, domains: DOMAINS,
    densities: DENSITIES, expressions: EXPRESSIONS, modes: MODES, promptInstructions: DEFAULT_PROMPT_INSTRUCTIONS,
  }),
  'GET /api/projects': async () => store.list(),
  'GET /api/projects/:id': async ({ id }) => mustLoad(id),

  // Process 1: human select book + specify settings → tool_1 compose → model select concepts
  'POST /api/projects': async (_, body) => {
    const book = getBook(body.bookId);
    if (!book) throw new Error('select a book');
    const settings = validateSettings(body.settings || {}, FRAMEWORKS);
    const promptInstructions = String(body.promptInstructions || DEFAULT_PROMPT_INSTRUCTIONS).slice(0, 4000);
    const generationRequest = tools.composeGenerationRequest({ book, visualContexts: VISUAL_CONTEXTS, frameworks: FRAMEWORKS, promptInstructions, settings });
    const concepts = await steps.selectConcepts(generationRequest);
    return store.createProject({ bookId: book.id, settings, promptInstructions, generationRequest, concepts, status: 'concepts' });
  },
  // Process 1: model generate~ → learning_contents_1*
  'POST /api/projects/:id/generate': async ({ id }) => {
    const p = mustLoad(id);
    const lcs = await steps.generateLearningContents(p.generationRequest, p.concepts, getBook(p.bookId));
    p.history = []; p.learningContents = []; p.version = 0;
    store.pushVersion(p, lcs, 'generated');
    p.status = 'ready';
    refreshDelegation(p);
    return store.save(p);
  },
  // Process 2: human select content_part → human modify → learning_contents_2*
  'POST /api/projects/:id/edit': async ({ id }, { componentId, text }) => {
    const p = mustLoad(id);
    const t = validatePartText(text);
    let found = false;
    const next = p.learningContents.map((lc) => ({ ...lc, components: lc.components.map((c) => (c.id === componentId ? ((found = true), { ...c, text: t }) : c)) }));
    if (!found) throw new Error('unknown content part');
    store.pushVersion(p, next, 'edited by parent', [componentId]);
    refreshDelegation(p);
    return store.save(p);
  },
  // Process 3: human select content_parts → tool_1 compose → model modify~
  'POST /api/projects/:id/regenerate': async ({ id }, { componentIds }) => {
    const p = mustLoad(id);
    const request = tools.composeRegenerationRequest({ book: getBook(p.bookId), concepts: p.concepts, learningContents: p.learningContents, contentParts: componentIds || [] });
    const next = await steps.regenerateParts(request, p.learningContents);
    store.pushVersion(p, next, 'regenerated parts', componentIds);
    refreshDelegation(p);
    return store.save(p);
  },
  // Process 4: human select concepts_2 → tool_1 compose → model modify~
  'POST /api/projects/:id/concepts': async ({ id }, { conceptIds }) => {
    const p = mustLoad(id);
    const concepts = validateConcepts(conceptIds || []);
    const book = getBook(p.bookId);
    const request = tools.composeConceptRequest({ book, concepts, learningContents: p.learningContents });
    const next = await steps.modifyForConcepts(request, p.learningContents, book, getFramework(p.settings.frameworkId));
    store.pushVersion(p, next, 'changed concepts', next.flatMap((l) => l.components.map((c) => c.id)));
    p.concepts = concepts;
    refreshDelegation(p);
    return store.save(p);
  },
  'POST /api/projects/:id/undo': async ({ id }) => { const p = mustLoad(id); store.undo(p); refreshDelegation(p); return store.save(p); },

  // Process 5: human specify mode_1 → tool_1 assign → delegation_1
  'POST /api/projects/:id/mode': async ({ id }, { mode }) => {
    const p = mustLoad(id);
    p.delegation = tools.assignDelegation({ mode, book: getBook(p.bookId), learningContents: p.learningContents, frameworks: FRAMEWORKS });
    return store.save(p);
  },
  // Process 6: human modify delegation_1 → delegation_2
  'POST /api/projects/:id/delegation': async ({ id }, { itemId, actor }) => {
    const p = mustLoad(id);
    if (!p.delegation) throw new Error('choose a mode first');
    p.delegation = tools.modifyDelegation(p.delegation, itemId, actor);
    return store.save(p);
  },

  // Process 7: model select robot_expression_1, tool_2 translate → robot_speech_1
  'POST /api/robot/expression': async (_, { component }) => ({ expression: await steps.selectRobotExpression(component) }),
  'POST /api/robot/speech': async (_, { text, expression }) => tools.translateSpeech(validatePartText(String(text).slice(0, 600)), expression),
};

function match(method, path) {
  for (const key of Object.keys(routes)) {
    const [m, pattern] = key.split(' ');
    if (m !== method) continue;
    const names = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, n) => (names.push(n), '([^/]+)')) + '$');
    const mm = path.match(re);
    if (mm) return { handler: routes[key], params: Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(mm[i + 1])])) };
  }
  return null;
}

async function serveFile(res, base, rel) {
  const file = normalize(join(base, rel));
  if (!file.startsWith(base) || !existsSync(file)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(await readFile(file));
}

export const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      const m = match(req.method, url.pathname);
      if (!m) return send(res, 404, { error: 'no route' });
      const body = req.method === 'POST' ? await readBody(req) : {};
      return send(res, 200, await m.handler(m.params, body));
    }
    if (url.pathname.startsWith('/speech/')) return serveFile(res, SPEECH, url.pathname.slice(8));
    return serveFile(res, PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
  } catch (e) {
    console.error(e.message);
    send(res, e.status || 400, { error: e.message });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  server.listen(port, () => console.log(`System X running at http://localhost:${port}`));
}
