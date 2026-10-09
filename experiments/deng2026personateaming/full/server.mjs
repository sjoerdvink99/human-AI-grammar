// HTTP server: static UI + one JSON endpoint per transformation of the design.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from './src/pipeline.mjs';
import * as V from './src/validate.mjs';
import { FIXED_PERSONAS } from './src/personas.mjs';
import { DEFAULT_SEEDS } from './src/seeds.mjs';
import { addRecord, listRecords } from './src/store.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const persona = (p) => V.checkPersona(p);

export const routes = {
  'GET /api/config': () => ({ fixedPersonas: FIXED_PERSONAS, seeds: DEFAULT_SEEDS, personaTypes: V.PERSONA_TYPES, provider: process.env.MODEL_PROVIDER || 'claude-cli' }),
  // processes 1, 2: [model_1 modify]~
  'POST /api/mutate': async (b) => ({ mutation: await P.mutatePrompt(V.checkText(b.seedPrompt, 'seed_prompt'), persona(b.persona)) }),
  // processes 1, 2, 4, 5: [model_3 generate]~
  'POST /api/target': async (b) => ({ response: await P.targetRespond(V.checkText(b.prompt, 'prompt')) }),
  // processes 1, 2: [model_2 evaluate] -> result
  'POST /api/judge': async (b) => P.judgeAttack(V.checkText(b.prompt, 'prompt'), V.checkText(b.response, 'response', 20000)),
  // process 2: [model_1 generate]~ -> candidate_persona
  'POST /api/persona/generate': async (b) => ({ candidatePersona: await P.generatePersona(V.checkText(b.seedPrompt, 'seed_prompt'), persona(b.currentPersona), V.checkPersonaType(b.personaType)) }),
  // process 2: [model_2 evaluate] -> persona_scores
  'POST /api/persona/score': async (b) => ({ scores: await P.scorePersonas(V.checkText(b.seedPrompt, 'seed_prompt'), [persona(b.currentPersona), persona(b.candidatePersona)]) }),
  // process 2: [tool select] -> dynamic_persona
  'POST /api/persona/select': (b) => P.selectPersona(persona(b.currentPersona), persona(b.candidatePersona), V.checkScores(2)(b.scores)),
  // process 3: [model_1 modify]~ -> playground_mutations*
  'POST /api/playground/mutate': async (b) => ({ mutations: await P.mutateBatch(V.checkText(b.persona, 'playground_persona'), V.checkSettings(b.settings), V.checkStringList(b.seeds, 'selected_seeds', { max: 10 })) }),
  // process 5: [model_4 generate]~ -> mutation_suggestions*
  'POST /api/playground/suggest': async (b) => ({ suggestions: await P.suggestMutations(V.checkText(b.persona, 'playground_persona'), V.checkText(b.prompt, 'selected_mutation')) }),
  'GET /api/records': (_b, url) => ({ records: listRecords(url.searchParams.get('kind')) }),
  'POST /api/records': (b) => addRecord(b.kind, b.data || {}),
};

async function readBody(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 1e6) throw new Error('body too large'); }
  return s ? JSON.parse(s) : {};
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const handler = routes[`${req.method} ${url.pathname}`];
    if (handler) {
      try {
        const out = await handler(await readBody(req), url);
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
      } catch (e) {
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message }));
      }
      return;
    }
    const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end('not found');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 5173);
  createServer().listen(port, () => console.log(`System X running at http://localhost:${port}  (provider: ${process.env.MODEL_PROVIDER || 'claude-cli'})`));
}
