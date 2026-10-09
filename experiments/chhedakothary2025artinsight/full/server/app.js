// HTTP API + static file server (no dependencies).
import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './store.js';
import { generateArtworkDescriptions, updateWithChildContext } from './operations.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MAX_BODY = 25 * 1024 * 1024;
const busy = new Set(); // artwork ids with a model call in flight

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw Object.assign(new Error('Upload too large'), { status: 413 });
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

function decodeBase64(data) {
  const b64 = String(data || '').replace(/^data:[^,]*,/, '');
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length) throw Object.assign(new Error('Empty file'), { status: 400 });
  return buf;
}

// Public view of an artwork: hides file names, adds URLs.
function view(a) {
  const { history, ...rest } = a;
  return {
    ...rest,
    busy: busy.has(a.id),
    photo_url: `/api/artworks/${a.id}/photo`,
    audio_url: a.audio_recording ? `/api/artworks/${a.id}/audio` : null,
    previous_versions: history.length,
  };
}

// Runs a model operation in the background; the client polls the artwork status.
function runInBackground(artwork, status, op, apply) {
  busy.add(artwork.id);
  artwork.status = status;
  artwork.error = null;
  const started = store.saveArtwork(artwork);
  started
    .then(() => op(artwork))
    .then(async (result) => {
      const latest = await store.getArtwork(artwork.id);
      apply(latest, result);
      latest.status = 'ready';
      await store.saveArtwork(latest);
    })
    .catch(async (err) => {
      console.error(`[${status}] ${artwork.id}:`, err.message);
      const latest = await store.getArtwork(artwork.id).catch(() => null);
      if (latest) {
        latest.status = latest.version > 0 ? 'ready' : 'error';
        latest.error = `Could not ${status === 'updating' ? 'update' : 'generate'} descriptions: ${err.message}`;
        await store.saveArtwork(latest);
      }
    })
    .finally(() => busy.delete(artwork.id));
  return started;
}

// Process 1 result: title_1, descriptive_description_1, creative_description_1, questions_1
function applyGenerated(a, r) {
  if (a.version > 0) a.history.push(snapshot(a));
  Object.assign(a, r, { version: a.version + 1, based_on_transcript: false });
}

// Process 4 result: descriptive_description_2, creative_description_2, questions_2 (title unchanged)
function applyUpdated(a, r) {
  a.history.push(snapshot(a));
  Object.assign(a, r, { version: a.version + 1, based_on_transcript: true });
}

function snapshot(a) {
  const { title, descriptive_description, creative_description, questions, version, transcript, based_on_transcript } = a;
  return { title, descriptive_description, creative_description, questions, version, transcript, based_on_transcript, replaced_at: new Date().toISOString() };
}

async function handleApi(req, res, parts) {
  // parts: ['api', 'artworks', id?, action?]
  const [, , artworkId, act] = parts;

  if (req.method === 'POST' && parts.length === 2) {
    // artwork_photo_1 upload, then Process 1 starts automatically.
    const body = await readJson(req);
    const artwork = await store.createArtwork(decodeBase64(body.image), body.mime);
    await runInBackground(artwork, 'generating', generateArtworkDescriptions, applyGenerated);
    return send(res, 202, view(artwork));
  }
  if (!artworkId) return send(res, 404, { error: 'Not found' });
  const artwork = await store.getArtwork(artworkId);

  if (req.method === 'GET' && !act) return send(res, 200, view(artwork));

  if (req.method === 'GET' && act === 'photo') {
    res.writeHead(200, { 'Content-Type': artwork.artwork_photo.mime, 'Cache-Control': 'private, max-age=86400' });
    return createReadStream(store.photoPath(artwork)).pipe(res);
  }
  if (req.method === 'GET' && act === 'audio') {
    if (!artwork.audio_recording) return send(res, 404, { error: 'No recording' });
    res.writeHead(200, { 'Content-Type': artwork.audio_recording.mime, 'Cache-Control': 'no-store' });
    return createReadStream(store.audioPath(artwork)).pipe(res);
  }
  if (busy.has(artwork.id)) return send(res, 409, { error: 'The AI is still working on this artwork' });

  if (req.method === 'POST' && act === 'generate') {
    // Loop back to Process 1 from artwork_photo_1.
    await runInBackground(artwork, 'generating', generateArtworkDescriptions, applyGenerated);
    return send(res, 202, view(artwork));
  }
  if (req.method === 'POST' && act === 'recording') {
    // Process 3 output: audio_recording_1 + transcript_1 (transcribed by the speech-recognition tool).
    const body = await readJson(req);
    const transcript = String(body.transcript || '').replace(/\s+/g, ' ').trim().slice(0, 10000);
    artwork.audio_recording = await store.saveRecording(artwork, decodeBase64(body.audio), body.mime);
    artwork.transcript = transcript || null;
    await store.saveArtwork(artwork);
    return send(res, 200, view(artwork));
  }
  if (req.method === 'POST' && act === 'update') {
    // Process 4: use_recording_1 -> [model modify]~
    if (!artwork.transcript) return send(res, 400, { error: 'There is no transcript to use yet' });
    if (!artwork.version) return send(res, 400, { error: 'Descriptions have not been generated yet' });
    await runInBackground(artwork, 'updating', updateWithChildContext, applyUpdated);
    return send(res, 202, view(artwork));
  }
  return send(res, 404, { error: 'Not found' });
}

async function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath).replace(/^\/+/, '');
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'Forbidden' });
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    send(res, 404, { error: 'Not found' });
  }
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] === 'api' && parts[1] === 'artworks') return await handleApi(req, res, parts);
      if (req.method === 'GET') return await serveStatic(req, res, url.pathname);
      send(res, 405, { error: 'Method not allowed' });
    } catch (err) {
      if (!err.status) console.error(err);
      if (!res.headersSent) send(res, err.status || 500, { error: err.message });
    }
  });
}
