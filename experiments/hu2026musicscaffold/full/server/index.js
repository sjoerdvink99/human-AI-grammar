// @ts-check
// HTTP server: one endpoint per transformation in the design, plus static files and media.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUSIC_PATTERNS, getPattern } from './patterns.js';
import { expandIntent, generateGuidance, generateRefinementRules } from './model1.js';
import { matchPattern } from './model2.js';
import { generateMusic } from './model3.js';
import { refinePattern } from './tool1-refine.js';
import { renderPreview } from './tool2-preview.js';
import { analyzeAlignment } from './tool3-alignment.js';
import { acceptSong, archiveSong, listLibrary } from './tool4-library.js';
import { MEDIA_DIR } from './storage.js';
import * as S from './schema.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wav': 'audio/wav', '.mid': 'audio/midi', '.json': 'application/json', '.svg': 'image/svg+xml' };

/** music_1 is kept server-side (its score is large); the client refers to it by id. */
const songs = new Map();

const validScore = (s) => s && Array.isArray(s.tracks) && Number.isFinite(s.tempo) && Number.isFinite(s.bars) && Number.isFinite(s.beatsPerBar) && Array.isArray(s.chordsPerBar);

/** @type {Record<string, (body: any) => Promise<any>>} */
const routes = {
  'GET /api/schema': async () => ({
    genres: S.GENRES, keys: S.KEYS, modes: S.MODES, timeSignatures: S.TIME_SIGNATURES, rhythms: S.RHYTHMS, instruments: S.INSTRUMENTS, bars: S.BARS,
  }),
  'GET /api/patterns': async () => MUSIC_PATTERNS,

  // Process 1: [model_1 expand]~
  'POST /api/expand': async (b) => expandIntent(b.intent, MUSIC_PATTERNS),

  // Process 2/3: [model_1 generate]~ guidance
  'POST /api/guidance': async (b) => ({ guidance: await generateGuidance(S.normalizeAttributes(b.attributes), b.previousGuidance ? S.normalizeGuidance(b.previousGuidance) : null) }),

  // Process 1/2/3: [model_2 match]
  'POST /api/match': async (b) => matchPattern(S.normalizeAttributes(b.attributes), MUSIC_PATTERNS),

  // Process 1/2/3: [model_1 generate]~ refinement rules
  'POST /api/rules': async (b) => {
    const attributes = S.normalizeAttributes(b.attributes);
    const matched = getPattern(b.matchedPatternId);
    if (!matched) throw new Error('unknown pattern');
    return { refinementRules: await generateRefinementRules(attributes, S.normalizeGuidance(b.guidance), matched) };
  },

  // Process 1/2/3: [tool_1 modify]
  'POST /api/refine': async (b) => {
    const attributes = S.normalizeAttributes(b.attributes);
    const matched = getPattern(b.matchedPatternId);
    if (!matched) throw new Error('unknown pattern');
    return { symbolicSketch: refinePattern(matched, S.normalizeRules(b.refinementRules, attributes), attributes) };
  },

  // Process 1/2/3: [tool_2 translate]
  'POST /api/preview': async (b) => {
    if (!validScore(b.symbolicSketch)) throw new Error('invalid sketch');
    return renderPreview(b.symbolicSketch);
  },

  // Process 3: [model_3 generate]~
  'POST /api/music': async (b) => {
    if (!validScore(b.symbolicSketch)) throw new Error('invalid sketch');
    const music = await generateMusic(S.normalizeAttributes(b.attributes), b.symbolicSketch, b.confirmation);
    songs.set(music.id, music);
    const { score, ...rest } = music;
    return { music: rest };
  },

  // Process 3: [tool_3 evaluate]
  'POST /api/align': async (b) => {
    const music = songs.get(b.musicId);
    if (!music) throw new Error('unknown song');
    return { alignmentReport: await analyzeAlignment(S.normalizeAttributes(b.attributes), music) };
  },

  // Process 3: [tool_4 compose]
  'POST /api/library': async (b) => {
    const music = songs.get(b.musicId);
    if (!music) throw new Error('unknown song');
    return { entry: await archiveSong({ attributes: S.normalizeAttributes(b.attributes), sketch: b.symbolicSketch, sketchAudioUrl: b.sketchAudioUrl, music, alignmentReport: b.alignmentReport }) };
  },
  'GET /api/library': async () => ({ musicLibrary: await listLibrary() }),
  'POST /api/library/accept': async (b) => ({ entry: await acceptSong(b.id) }),
};

async function readBody(req) {
  let data = '';
  for await (const chunk of req) { data += chunk; if (data.length > 5e6) throw new Error('request too large'); }
  return data ? JSON.parse(data) : {};
}

async function serveFile(res, dir, rel) {
  const file = path.join(dir, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(dir)) { res.writeHead(403).end(); return; }
  try {
    const buf = await fs.readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' }).end(buf);
  } catch { res.writeHead(404).end('not found'); }
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const route = routes[`${req.method} ${url.pathname}`];
    if (route) {
      try {
        const body = req.method === 'POST' ? await readBody(req) : {};
        const out = await route(body);
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
      } catch (e) {
        console.error(`[${url.pathname}]`, e);
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
      }
      return;
    }
    if (url.pathname.startsWith('/media/')) return serveFile(res, MEDIA_DIR, url.pathname.slice(7));
    return serveFile(res, PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 5173);
  createServer().listen(port, () => console.log(`System X running at http://localhost:${port}`));
}
