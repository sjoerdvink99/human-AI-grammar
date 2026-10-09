// HTTP server: static frontend + one endpoint per model-backed process.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './lib/model.js';
import * as C from './lib/compose.js';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

class BadRequest extends Error {}
const req = (cond, msg) => {
  if (!cond) throw new BadRequest(msg);
};
const str = (v, name) => (req(typeof v === 'string' && v.trim(), `${name} is required`), v);
function span(story, s, name) {
  req(s && Number.isInteger(s.start) && Number.isInteger(s.end), `${name} is required`);
  req(s.start >= 0 && s.end <= story.length && s.end > s.start, `${name} must select text in the story`);
  return s;
}

// Each handler: compose (tool) -> callModel (model) -> validate (~).
const handlers = {
  // Process 1
  async seed(b) {
    const prompt = C.composeSeedPrompt({ writingPrompt: str(b.writingPrompt, 'writing_prompt') });
    const opening = C.parseText(await callModel(prompt));
    req(opening, 'Model returned an empty opening');
    return { prompt, opening };
  },
  // Process 2
  async continue(b) {
    const story = typeof b.story === 'string' ? b.story : '';
    req(Number.isInteger(b.cursor?.pos) && b.cursor.pos >= 0 && b.cursor.pos <= story.length, 'cursor is required');
    req(story.trim(), 'story is empty — seed or write something first');
    const prompt = C.composeContinuationPrompt({ story, cursor: b.cursor });
    return { prompt, items: C.parseItems(await callModel(prompt)) };
  },
  // Process 3
  async replace(b) {
    const story = str(b.story, 'story');
    const prompt = C.composeReplacementPrompt({ story, span: span(story, b.span, 'replacement_span') });
    return { prompt, items: C.parseItems(await callModel(prompt)) };
  },
  // Process 5
  async elaborate(b) {
    const story = str(b.story, 'story');
    const prompt = C.composeElaborationPrompt({ story, span: span(story, b.span, 'elaboration_span') });
    return { prompt, items: C.parseItems(await callModel(prompt)) };
  },
  // Process 6
  async rewrite(b) {
    const story = str(b.story, 'story');
    const prompt = C.composeRewritePrompt({
      story,
      span: span(story, b.span, 'rewrite_span'),
      styleRequest: str(b.styleRequest, 'style_request'),
    });
    return { prompt, items: C.parseItems(await callModel(prompt)) };
  },
  // Process 7, and second half of process 8 (followup)
  async custom(b) {
    const story = str(b.story, 'story');
    const prompt = C.composeCustomPrompt({ story, request: str(b.request, 'request') });
    const text = C.parseText(await callModel(prompt));
    req(text, 'Model returned an empty response');
    return { prompt, text };
  },
  // Process 8, first half
  async meta(b) {
    const story = str(b.story, 'story');
    const prompt = C.composeMetaPrompt({ story });
    return { prompt, items: C.parseItems(await callModel(prompt), 5) };
  },
};

async function body(r) {
  let s = '';
  for await (const chunk of r) s += chunk;
  return s ? JSON.parse(s) : {};
}

function send(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
}

createServer(async (r, res) => {
  const url = new URL(r.url, 'http://x');
  if (r.method === 'POST' && url.pathname.startsWith('/api/')) {
    const h = handlers[url.pathname.slice(5)];
    if (!h) return send(res, 404, { error: 'unknown endpoint' });
    try {
      send(res, 200, await h(await body(r)));
    } catch (e) {
      send(res, e instanceof BadRequest || e instanceof SyntaxError ? 400 : 502, { error: e.message });
    }
    return;
  }
  const p = normalize(url.pathname === '/' ? '/index.html' : url.pathname);
  if (p.includes('..')) return send(res, 400, { error: 'bad path' });
  try {
    const data = await readFile(join(ROOT, p));
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
