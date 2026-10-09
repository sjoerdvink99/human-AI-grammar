import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getState, setState, save, freshState } from './store.js';
import * as P from './processes.js';
import { APPS, LOCATIONS, fmtTime } from './device.js';
import { FEATURE_NAMES } from './features.js';
import { BLOCK_MINUTES } from './tools.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 3000);

function snapshot(s) {
  const { other_users_data, training_data_versions, sim, ...rest } = s;
  return {
    ...rest,
    apps: APPS,
    locations: LOCATIONS,
    feature_names: FEATURE_NAMES,
    block_minutes: BLOCK_MINUTES,
    other_users_data: { count: other_users_data.length, users: new Set(other_users_data.map((r) => r.source)).size, preview: other_users_data.slice(0, 30) },
    training_data_versions: training_data_versions.map(({ rows, ...m }) => ({ ...m, n_rows: rows.length, n_own: rows.filter((r) => r.source === 'me').length, n_overuse: rows.filter((r) => r.label === 'overuse').length })),
    sim: {
      clock: sim.clock, clock_text: fmtTime(sim.clock), location: sim.location, open: sim.open,
      blocked: Object.fromEntries(Object.entries(sim.blocked).filter(([, t]) => t > sim.clock).map(([a, t]) => [a, t - sim.clock])),
      quiet: Object.fromEntries(Object.entries(sim.quiet_until).filter(([, t]) => t > sim.clock).map(([a, t]) => [a, t - sim.clock])),
      recent: sim.log.filter((x) => x.live).slice(-8).reverse().map((x) => ({ ...x, start_text: fmtTime(x.start) })),
    },
    check_due: P.checkDue(s),
  };
}

const routes = {
  'GET /api/state': (s) => snapshot(s),
  'GET /api/training-data': (s, _b, q) => {
    const v = s.training_data_versions.find((t) => t.version === Number(q.get('version'))) ?? s.training_data_versions.at(-1);
    return v ?? { rows: [] };
  },
  'POST /api/reset': () => { setState(freshState()); return snapshot(getState()); },
  'POST /api/p1/select': (s, b) => { P.p1Select(s, b.apps); return snapshot(s); },
  'POST /api/p1/label': (s, b) => { P.p1Label(s, b.session_id, b.label); return snapshot(s); },
  'POST /api/p1/train': (s) => { P.p1Compose(s); P.startTraining(s, save).catch(() => {}); return snapshot(s); },
  'POST /api/sim/open': (s, b) => { P.simOpen(s, b.app); return snapshot(s); },
  'POST /api/sim/close': (s) => { P.simClose(s); return snapshot(s); },
  'POST /api/sim/location': (s, b) => { P.simLocation(s, b.location); return snapshot(s); },
  'POST /api/sim/advance': (s, b) => { P.simAdvance(s, b.minutes); return snapshot(s); },
  'POST /api/p2/check': async (s) => { await P.p2Check(s); return snapshot(s); },
  'POST /api/p2/feedback': (s, b) => { P.p2Feedback(s, b.round_id, b.feedback); return snapshot(s); },
  'POST /api/p2/respond': (s, b) => { P.p2Respond(s, b.round_id, b, save); return snapshot(s); },
  'POST /api/p3/detail': (s, b) => { P.p3Detail(s, b.round_id, b.feature); return snapshot(s); },
  'POST /api/p4/history': (s) => { P.p4Extract(s); return snapshot(s); },
  'POST /api/p4/label': (s, b) => { P.p4Label(s, b.id, b.label); return snapshot(s); },
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const handler = routes[`${req.method} ${url.pathname}`];
  if (handler) {
    let body = '';
    for await (const chunk of req) body += chunk;
    try {
      const s = getState();
      const out = await handler(s, body ? JSON.parse(body) : {}, url.searchParams);
      if (req.method === 'POST') save();
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    } catch (e) {
      if (req.method === 'POST') save();
      res.writeHead(e.status || 500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end('not found');
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT} (model provider: ${process.env.MODEL_PROVIDER || 'claude'})`));
}
