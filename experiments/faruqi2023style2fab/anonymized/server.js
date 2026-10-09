// System X server: static front end + one endpoint per transformation.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeLayout, extractThreshold, decomposeZones, matchZones, assignLabels, validateLabels, renderLayoutSvg,
} from './src/tools.js';
import { modifyLayout } from './src/modelOps.js';
import { ZONE_TYPES, OBJECT_KINDS, LABEL_SET } from './src/zoneTypes.js';
import { SAMPLES } from './src/samples.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const PORT = Number(process.env.PORT ?? 5173);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

export const routes = {
  'GET /api/config': () => ({ zoneTypes: ZONE_TYPES, objectKinds: OBJECT_KINDS, labelSet: LABEL_SET, samples: SAMPLES }),
  // P1 tool_1 modify: r1_1 -> r1_2
  'POST /api/normalize': ({ layout }) => ({ layout: normalizeLayout(layout) }),
  // P1 tool_2 extract: r1_2 -> r3_1
  'POST /api/extract': ({ layout }) => ({ threshold: extractThreshold(layout) }),
  // P1/P2 tool_2 decompose: r1_2 + r3 -> r4
  'POST /api/decompose': ({ layout, threshold }) => ({ zones: decomposeZones(layout, threshold) }),
  // P1/P2 tool_2 match: r4 + r2 -> r5
  'POST /api/match': ({ layout, zones, zoneTypes }) => ({ matches: matchZones(layout, zones, zoneTypes ?? ZONE_TYPES) }),
  // P1/P2 tool_2 assign: r5 -> r6 / r9
  'POST /api/assign': ({ matches }) => ({ labels: assignLabels(matches) }),
  // P1 model modify~: r1_2 + r4 + r6 + r7 -> r1_3
  'POST /api/modify': async ({ layout, zones, labels, instruction }) =>
    modifyLayout(layout, zones, validateLabels(labels, zones), instruction),
  // P1 tool_3 translate: r1_3 -> r8
  'POST /api/render': ({ layout, title }) => ({ svg: renderLayoutSvg(layout, { title }) }),
};

async function readBody(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 2e6) throw new Error('Body too large'); }
  return s ? JSON.parse(s) : {};
}

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const key = `${req.method} ${url.pathname}`;
  if (routes[key]) {
    try {
      const body = req.method === 'POST' ? await readBody(req) : {};
      send(res, 200, await routes[key](body));
    } catch (e) {
      send(res, 400, { error: e.message });
    }
    return;
  }
  if (req.method !== 'GET') return send(res, 404, { error: 'Not found' });
  const rel = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
  try {
    const data = await readFile(join(PUBLIC, rel));
    send(res, 200, data, MIME[extname(rel)] ?? 'application/octet-stream');
  } catch {
    send(res, 404, 'Not found', 'text/plain');
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
}
