// HTTP API for model steps + WebSocket room that shares participants, environment, layout and scene_history.

import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import * as P from './prompts.ts';
import type { ClientMsg, RoomState, ServerMsg } from '../shared/types.ts';

const PORT = Number(process.env.PORT || 8787);
const COLORS = ['#e4572e', '#29335c', '#f3a712', '#669bbc', '#a8c686', '#8e6c8a'];

const app = express();
app.use(express.json({ limit: '60mb' }));

function route<I, O>(path: string, fn: (input: I) => Promise<O>) {
  app.post(path, async (req, res) => {
    try {
      res.json({ ok: true, result: await fn(req.body as I) });
    } catch (e) {
      console.error(path, e);
      res.status(500).json({ ok: false, error: (e as Error).message });
    }
  });
}

// One endpoint per model operation in the design.
route('/api/inpaint-background', P.inpaintBackground); // process 1: model_2 modify
route('/api/expand', P.expand); // processes 2–4: model_1 expand
route('/api/generate-environment', P.inpaintEnvironment); // process 2: model_2 generate
route('/api/restyle', P.restyle); // processes 3–4: model_3 modify
route('/api/edit-region', P.editRegion); // process 5: model_4 modify
route('/api/segment', P.segment); // processes 2–5: model_5 extract

const dist = resolve(process.cwd(), 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|ws).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
}

// ------------------------------------------------------------------ shared room
const state: RoomState = { participants: [], backgrounds: {}, environment: null, foreground: [], layout: {}, history: [], busy: null };
const owners = new Map<WebSocket, Set<string>>();

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function send(ws: WebSocket, msg: ServerMsg) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); }
function broadcast(msg: ServerMsg, except?: WebSocket) { for (const c of wss.clients) if (c !== except) send(c, msg); }
const pushState = () => broadcast({ type: 'state', state });

wss.on('connection', (ws) => {
  owners.set(ws, new Set());
  send(ws, { type: 'state', state });
  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    switch (msg.type) {
      case 'join': {
        owners.get(ws)!.add(msg.id);
        if (!state.participants.find((p) => p.id === msg.id)) {
          const n = state.participants.length;
          state.participants.push({ id: msg.id, name: msg.name || `Guest ${n + 1}`, color: COLORS[n % COLORS.length] });
          // Default slot: spread participants across the stage.
          const count = state.participants.length;
          state.participants.forEach((p, i) => {
            if (!state.layout[p.id] || p.id === msg.id) state.layout[p.id] = state.layout[p.id] ?? { x: (i + 1) / (count + 1), y: 0.95, scale: 0.45 };
          });
        }
        pushState();
        break;
      }
      case 'frame':
        broadcast({ type: 'frame', id: msg.id, data: msg.data }, ws);
        break;
      case 'background':
        state.backgrounds[msg.bg.participantId] = msg.bg;
        pushState();
        break;
      case 'layout':
        state.layout = msg.layout;
        pushState();
        break;
      case 'scene':
        state.environment = msg.environment;
        state.foreground = msg.foreground;
        if (msg.layout) state.layout = msg.layout;
        pushState();
        break;
      case 'history-add':
        state.history.push(msg.design);
        pushState();
        break;
      case 'history-remove':
        state.history = state.history.filter((h) => h.id !== msg.id);
        pushState();
        break;
      case 'busy':
        state.busy = msg.label;
        pushState();
        break;
    }
  });
  ws.on('close', () => {
    const ids = owners.get(ws) ?? new Set();
    owners.delete(ws);
    state.participants = state.participants.filter((p) => !ids.has(p.id));
    for (const id of ids) { delete state.layout[id]; delete state.backgrounds[id]; }
    if (!state.participants.length) state.busy = null;
    pushState();
  });
});

server.listen(PORT, () => console.log(`server on http://localhost:${PORT}`));
