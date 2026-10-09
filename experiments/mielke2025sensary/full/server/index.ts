// Robot controller (tool_3) + external PC bridge (tool_2), connected to the AR app (tool_1) over WebSocket.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize as normPath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { RobotController } from './robotController';
import { ForceBridge } from './forceBridge';
import type { ClientMessage, StateMessage } from '../shared/types';

const PORT = Number(process.env.PORT ?? 8787);
const SIM_HZ = 100;
const STATE_HZ = 30;
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

const robot = new RobotController();
const bridge = new ForceBridge();

const MIME: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const rel = normPath(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, rel === '/' ? 'index.html' : rel);
  try {
    if (!file.startsWith(DIST) || !(await stat(file)).isFile()) file = join(DIST, 'index.html');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Client not built. Run `npm run build` or use `npm run dev`.');
  }
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg: ClientMessage;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg.type === 'robot_command') robot.execute(msg.command);
    else if (msg.type === 'config') {
      const c = msg.config;
      if (typeof c.target_force === 'number' && c.target_force >= 0 && c.target_force <= 60) bridge.targetForce = c.target_force;
      if (typeof c.max_force === 'number' && c.max_force > 0 && c.max_force <= 60) robot.maxForce = c.max_force;
      if (typeof c.vibrotactile_enabled === 'boolean') bridge.vibrotactileEnabled = c.vibrotactile_enabled;
    }
  });
});

setInterval(() => {
  robot.step(1 / SIM_HZ);
  bridge.process(robot.force1);
}, 1000 / SIM_HZ);

setInterval(() => {
  const state: StateMessage = {
    type: 'state',
    t: Date.now(),
    robot_pose: robot.pose,
    joint_torques: robot.jointTorques,
    force_1: robot.force1,
    force_2: bridge.force2,
    force_deviation: bridge.deviation,
    target_force: bridge.targetForce,
    max_force: robot.maxForce,
    vibrotactile_enabled: bridge.vibrotactileEnabled,
    vibration_pattern: bridge.pattern,
    force_limit_check: robot.forceLimitCheck,
    robot_status: robot.status,
    in_contact: robot.contact.inContact,
    last_command_seq: robot.lastSeq,
    stop_count: robot.stopCount,
  };
  const data = JSON.stringify(state);
  for (const c of wss.clients) if (c.readyState === WebSocket.OPEN) c.send(data);
}, 1000 / STATE_HZ);

server.listen(PORT, () => console.log(`System X robot/PC server on http://localhost:${PORT}  (ws: /ws)`));
