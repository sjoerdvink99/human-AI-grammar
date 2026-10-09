import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from './pipeline.js';
import { PRESETS } from './presets.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.env.PORT || 3000);

// One endpoint per transformation; body = named representations, reply = produced representations.
const ROUTES = {
  'select-preset': ({ r2 }) => ({ r3: P.selectPreset(r2) }),
  'compose-title-prompt': ({ r1, r3 }) => ({ r4: P.composeTitlePrompt(r1, r3) }),
  'generate-title': async ({ r4 }) => ({ r5: await P.generateTitle(r4) }),
  'generate-title-candidates': async ({ r4 }) => ({ r17: await P.generateTitleCandidates(r4) }),
  'pick-candidate': ({ r17, r18 }) => ({ r5: P.pickCandidate(r17, r18) }),
  'compose-characters-prompt': ({ r1, r3, r5 }) => ({ r6: P.composeCharactersPrompt(r1, r3, r5) }),
  'generate-characters': async ({ r6, r7, r19 }) => ({ r7: await P.generateCharacters(r6, r7, r19) }),
  'compose-plot-prompt': ({ r1, r3, r7 }) => ({ r8: P.composePlotPrompt(r1, r3, r7) }),
  'generate-scenes': async ({ r8 }) => ({ r9: await P.generateScenes(r8) }),
  'compose-plot-continuation-prompt': ({ r8, r9 }) => ({ r20: P.composePlotContinuationPrompt(r8, r9) }),
  'expand-scenes': async ({ r20, r9 }) => ({ r9: await P.expandScenes(r20, r9) }),
  'extract-places': ({ r9 }) => ({ r10: P.extractPlaces(r9) }),
  'compose-location-prompts': ({ r1, r3, r5, r10 }) => ({ r11: P.composeLocationPrompts(r1, r3, r5, r10) }),
  'generate-locations': async ({ r11, r10 }) => ({ r12: await P.generateLocations(r11, r10) }),
  'match-scenes-to-locations': ({ r9, r12 }) => ({ r13: P.matchScenesToLocations(r9, r12) }),
  'compose-dialogue-prompts': ({ r1, r3, r5, r7, r9, r12, r13 }) => ({ r14: P.composeDialoguePrompts(r1, r3, r5, r7, r9, r12, r13) }),
  'generate-dialogues': async ({ r14 }) => ({ r15: await P.generateDialogues(r14) }),
  'extract-dialogue': ({ r14, r15, r23 }) => P.extractDialogue(r14, r15, r23),
  'compose-dialogue-continuation-prompt': ({ r24, r25 }) => ({ r26: P.composeDialogueContinuationPrompt(r24, r25) }),
  'expand-dialogue': async ({ r26, r25 }) => ({ r25: await P.expandDialogue(r26, r25) }),
  'replace-dialogue': ({ r15, r23, r25 }) => ({ r15: P.replaceDialogue(r15, r23, r25) }),
  'compose-script': ({ r5, r9, r12, r15 }) => ({ r16: P.composeScript(r5, r9, r12, r15) }),
};

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
  try {
    if (req.method === 'GET' && url.pathname === '/api/presets') return send(200, PRESETS);
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const route = ROUTES[url.pathname.slice(5)];
      if (!route) return send(404, { error: 'unknown step' });
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const t0 = Date.now();
      const result = await route(JSON.parse(raw || '{}'));
      console.log(`${url.pathname} ${Date.now() - t0}ms`);
      return send(200, result);
    }
    if (req.method === 'GET') {
      const path = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
      if (!path.startsWith(PUBLIC)) return send(403, 'forbidden', 'text/plain');
      return send(200, await readFile(path), TYPES[extname(path)] || 'application/octet-stream');
    }
    send(405, { error: 'method not allowed' });
  } catch (e) {
    console.error(url.pathname, e.message);
    send(e.code === 'ENOENT' ? 404 : 500, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`Listening on http://localhost:${PORT}${process.env.MOCK_MODEL ? ' (mock model)' : ''}`));
