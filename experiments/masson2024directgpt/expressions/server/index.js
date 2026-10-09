import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ops from './operations.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3000);

const ROUTES = {
  '/api/text/generate': ops.generateText, // P1
  '/api/text/local': ops.modifySpan, // P2
  '/api/text/referential': ops.modifyWithReferents, // P3
  '/api/text/global': ops.modifyGlobal, // P4
  '/api/svg/generate': ops.generateSvg, // P6
  '/api/svg/edit': ops.modifySvgShapes, // P7
  '/api/svg/draw': ops.drawAtLocations, // P8, P9
};

const STATIC = {
  '/': 'public/index.html',
  '/app.js': 'public/app.js',
  '/svg.js': 'public/svg.js',
  '/styles.css': 'public/styles.css',
  '/shared/tools.js': 'shared/tools.js',
};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'POST' && ROUTES[url.pathname]) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body;
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        return send(res, 400, { error: 'Invalid JSON body' });
      }
      const started = Date.now();
      const result = await ROUTES[url.pathname](body);
      console.log(`${url.pathname} ok in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      return send(res, 200, result);
    }
    if (req.method === 'GET' && STATIC[url.pathname]) {
      const file = path.join(ROOT, STATIC[url.pathname]);
      return send(res, 200, await readFile(file, 'utf8'), TYPES[path.extname(file)]);
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(url.pathname, e.message);
    send(res, e.status || 502, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
