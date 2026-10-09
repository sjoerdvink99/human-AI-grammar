import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as store from './store.js';
import * as ops from './operations.js';
import * as v from './validate.js';
import { EMOTIONS, validateEmotions } from './emotions.js';
import { composePictureBook } from './compose.js';

const PORT = Number(process.env.PORT || 5173);
const PUBLIC = path.resolve('public');
const IMAGES_PER_ROUND = 4;

const fail = (status, message) => Object.assign(new Error(message), { status });
function need(s, fields) {
  for (const f of fields) {
    const val = s[f];
    if (val == null || val === '' || (Array.isArray(val) && val.length === 0)) throw fail(409, `Missing earlier step: ${f}`);
  }
}
const latestPrompt = (s) => s.image_prompt[s.image_prompt.length - 1];
const latestRound = (s) => s.dream_images[s.dream_images.length - 1];

// ---------- background model_2 jobs ----------

function writeSvg(svg) {
  const name = `${store.newId()}.svg`;
  fs.writeFileSync(path.join(store.DIRS.images, name), svg);
  return name;
}

/** [model_2 generate]~ image_prompt -> dream_images* : a new round of 4 candidates, each filled in as it finishes. */
async function startDreamImageRound(id, feedback = '') {
  const s = await store.update(id, (s) => {
    const p = latestPrompt(s);
    s.dream_images.push({
      round: s.dream_images.length + 1, promptVersion: p.version, feedback,
      images: Array.from({ length: IMAGES_PER_ROUND }, () => ({ status: 'pending', file: '', caption: '', error: '' })),
    });
  });
  const round = latestRound(s);
  const prompt = latestPrompt(s).text;
  round.images.forEach((_, i) => {
    ops.generateImage(prompt, i)
      .then(({ svg, caption }) => ({ status: 'done', file: writeSvg(svg), caption, error: '' }))
      .catch((e) => ({ status: 'error', file: '', caption: '', error: e.message }))
      .then((result) => store.update(id, (s) => { s.dream_images[round.round - 1].images[i] = result; }));
  });
  return s;
}

/** Process 5: decompose -> expand -> model_2 generate -> tool compose. */
async function runPictureBook(id) {
  try {
    let s = store.load(id);
    const scene_segments = await ops.decomposeScenes(s);
    await store.update(id, (s) => { s.scene_segments = scene_segments; });
    const book_image_prompts = await ops.expandBookPrompts({ scene_segments });
    await store.update(id, (s) => {
      s.book_image_prompts = book_image_prompts;
      s.book_images = book_image_prompts.map(() => ({ status: 'pending', file: '', caption: '', error: '' }));
    });
    const book_images = await Promise.all(book_image_prompts.map((p, i) =>
      ops.generateImage(p, i)
        .then(({ svg, caption }) => ({ status: 'done', file: writeSvg(svg), caption, error: '' }))
        .catch((e) => ({ status: 'error', file: '', caption: '', error: e.message }))
        .then(async (r) => { await store.update(id, (s) => { s.book_images[i] = r; }); return r; })));
    s = store.load(id);
    const html = composePictureBook(scene_segments, book_images, { clientName: s.clientName, imagesDir: store.DIRS.images });
    const file = `${id}-${Date.now()}.html`;
    fs.writeFileSync(path.join(store.DIRS.books, file), html);
    await store.update(id, (s) => { s.picture_book = { file, createdAt: new Date().toISOString() }; s.book_status = 'done'; });
  } catch (e) {
    await store.update(id, (s) => { s.book_status = 'error'; s.book_error = e.message; });
  }
}

// ---------- human-authored fields (PUT /api/sessions/:id/field/:name) ----------

const FIELDS = {
  clientName: (s, b) => { s.clientName = String(b.value || '').slice(0, 80); },
  selected_elements: (s, b) => { need(s, ['dream_elements']); s.selected_elements = v.selection(b.value, s.dream_elements, 'selected_elements'); },
  initial_emotions: (s, b) => { s.initial_emotions = validateEmotions(b.value); },
  associations: (s, b) => { s.associations = v.text(b.value, 'associations', { max: 5000 }); },
  waking_triggers: (s, b) => { s.waking_triggers = v.text(b.value, 'waking_triggers', { max: 5000 }); },
  selected_changes: (s, b) => { need(s, ['positive_suggestions']); s.selected_changes = v.selection(b.value, s.positive_suggestions, 'selected_changes'); },
  reprocess_instruction: (s, b) => { s.reprocess_instruction = v.text(b.value, 'reprocess_instruction', { min: 5, max: 5000 }); },
  chosen_dream_image: (s, b) => {
    const round = s.dream_images[(b.value?.round ?? 0) - 1];
    const im = round?.images[b.value?.index];
    if (!im || im.status !== 'done') throw fail(400, 'Choose a generated image');
    if (s.chosen_dream_image?.round !== b.value.round || s.chosen_dream_image?.index !== b.value.index) {
      s.meditation_text = ''; s.text_review = null; s.spoken_meditation = null;
    }
    s.chosen_dream_image = { round: b.value.round, index: b.value.index };
  },
  text_review: (s, b) => {
    need(s, ['meditation_text']);
    s.text_review = { approved: !!b.value?.approved, comment: String(b.value?.comment || '').slice(0, 3000), reviewedAt: new Date().toISOString() };
  },
  review_emotions: (s, b) => { need(s, ['meditation_text']); s.review_emotions = validateEmotions(b.value); },
};

// ---------- routes ----------

async function api(req, res, parts, body) {
  const [, , id, action, name] = parts; // /api/sessions/:id/:action/:name
  const m = req.method;
  if (parts[1] === 'emotions') return EMOTIONS;
  if (parts[1] !== 'sessions') throw fail(404, 'Not found');
  if (!id) {
    if (m === 'GET') return store.list();
    if (m === 'POST') return store.save(store.emptySession(String(body.clientName || '').slice(0, 80)));
  }
  if (!action && m === 'GET') return store.load(id);
  if (action === 'field' && m === 'PUT') {
    const setter = FIELDS[name];
    if (!setter) throw fail(404, 'Unknown field');
    return store.update(id, (s) => setter(s, body));
  }
  if (m !== 'POST') throw fail(404, 'Not found');
  const s = store.load(id);
  switch (action) {
    // process 1
    case 'condense': {
      const nightmare_text = v.text(body.nightmare_text, 'nightmare_text', { min: 10, max: 20000 });
      const dream_scene = await ops.condenseNightmare({ nightmare_text });
      return store.update(id, (s) => {
        s.nightmare_text = nightmare_text; s.dream_scene = dream_scene;
        s.dream_elements = []; s.selected_elements = [];
      });
    }
    case 'extract': {
      need(s, ['nightmare_text', 'dream_scene']);
      const dream_elements = await ops.extractDreamElements(s);
      return store.update(id, (s) => { s.dream_elements = dream_elements; s.selected_elements = []; });
    }
    // process 2
    case 'suggest': {
      need(s, ['dream_scene', 'selected_elements', 'initial_emotions', 'associations', 'waking_triggers']);
      const positive_suggestions = await ops.suggestPositiveChanges(s);
      return store.update(id, (s) => { s.positive_suggestions = positive_suggestions; s.selected_changes = []; });
    }
    case 'ending': {
      need(s, ['selected_changes', 'reprocess_instruction']);
      const reprocessed_ending = await ops.generateReprocessedEnding(s);
      return store.update(id, (s) => { s.reprocessed_ending = reprocessed_ending; });
    }
    case 'image-prompt': {
      need(s, ['reprocessed_ending']);
      const text = await ops.expandImagePrompt(s);
      return store.update(id, (s) => { s.image_prompt.push({ version: s.image_prompt.length + 1, text, feedback: '' }); });
    }
    case 'images': {
      need(s, ['image_prompt']);
      return startDreamImageRound(id);
    }
    // process 3 (loop): feedback -> revised prompt -> new round
    case 'refine': {
      need(s, ['image_prompt', 'dream_images']);
      const feedback = v.text(body.feedback, 'image_feedback', { min: 3, max: 3000 });
      const round = latestRound(s);
      const text = await ops.reviseImagePrompt({ prompt: latestPrompt(s).text, images: round.images, feedback });
      await store.update(id, (s) => {
        s.dream_images[s.dream_images.length - 1].feedbackGiven = feedback;
        s.image_prompt.push({ version: s.image_prompt.length + 1, text, feedback });
      });
      return startDreamImageRound(id, feedback);
    }
    // process 4
    case 'meditation': {
      need(s, ['chosen_dream_image', 'dream_scene', 'initial_emotions', 'reprocess_instruction', 'reprocessed_ending']);
      const c = s.chosen_dream_image;
      const caption = s.dream_images[c.round - 1].images[c.index].caption;
      const meditation_text = await ops.generateMeditation(s, caption);
      return store.update(id, (s) => { s.meditation_text = meditation_text; s.text_review = null; s.spoken_meditation = null; });
    }
    // process 5
    case 'book': {
      need(s, ['meditation_text', 'review_emotions']);
      if (s.book_status === 'running') throw fail(409, 'Picture book is already being created');
      const out = await store.update(id, (s) => {
        s.book_status = 'running'; s.book_error = ''; s.scene_segments = []; s.book_image_prompts = []; s.book_images = []; s.picture_book = null;
      });
      runPictureBook(id);
      return out;
    }
    default: throw fail(404, 'Not found');
  }
}

/** [human_1 generate] spoken_meditation: audio recorded in the browser while the therapist reads aloud. */
async function uploadAudio(req, res, id) {
  const s = store.load(id);
  need(s, ['meditation_text']);
  const mime = String(req.headers['content-type'] || '');
  if (!/^audio\//.test(mime)) throw fail(400, 'Expected audio');
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 80e6) throw fail(413, 'Recording too large'); chunks.push(c); }
  const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
  const file = `${id}-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(store.DIRS.audio, file), Buffer.concat(chunks));
  return store.update(id, (s) => { s.spoken_meditation = { file, mime, recordedAt: new Date().toISOString() }; });
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' };
function serveFile(res, root, rel) {
  const p = path.resolve(root, '.' + path.posix.normalize('/' + rel));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);
  try {
    if (parts[0] === 'api') {
      if (parts[1] === 'sessions' && parts[3] === 'audio' && req.method === 'POST') {
        const out = await uploadAudio(req, res, parts[2]);
        res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(out));
      }
      let body = {};
      if (req.method === 'POST' || req.method === 'PUT') {
        let raw = ''; for await (const c of req) raw += c;
        body = raw ? JSON.parse(raw) : {};
      }
      const out = await api(req, res, parts, body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(out));
    }
    if (parts[0] === 'files' && store.DIRS[parts[1]]) return serveFile(res, store.DIRS[parts[1]], parts.slice(2).join('/'));
    return serveFile(res, PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
  } catch (e) {
    const status = e.status || (e instanceof SyntaxError ? 400 : 500);
    if (status === 500) console.error(e);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});
server.requestTimeout = 0;
server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
