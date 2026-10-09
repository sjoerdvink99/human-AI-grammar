import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import type { Features, LabelReview, LabelSet, Modality, RatingRow, SoundSelection } from '../shared/types.ts';
import { FEATURE_KEYS } from '../shared/types.ts';
import { FILES_DIR, getDb, newId, readDataFile, save, writeDataFile } from './store.ts';
import { translateToMusic } from './processes/p1_sonify.ts';
import { encodeWav, decodeWav } from './audio/wav.ts';
import { processAudio } from './tools/tool1_modify.ts';
import { aggregateRatings, applyReviews, composeSelections, consolidateLabels, normalizeLabel } from './tools/tool2.ts';
import { extractProfile, matchByProfile, matchByRecord } from './tools/tool3.ts';

const app = express();
app.use(express.json({ limit: '5mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
fs.mkdirSync(FILES_DIR, { recursive: true });
app.use('/files', express.static(FILES_DIR));

const isModality = (m: unknown): m is Modality => m === 'image' || m === 'sound';
type H = (req: express.Request, res: express.Response) => unknown;
const wrap = (fn: H): express.RequestHandler => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
  }
};

app.get('/api/state', wrap(() => getDb()));

// Collection: add an item (r1 image + r2 caption + r3 record)
app.post(
  '/api/items',
  upload.single('image'),
  wrap((req) => {
    if (!req.file) throw new Error('image file required');
    if (!/^image\//.test(req.file.mimetype)) throw new Error('file must be an image');
    const record = JSON.parse(req.body.record || '{}');
    const id = newId('item');
    const ext = path.extname(req.file.originalname).toLowerCase() || '.png';
    const db = getDb();
    const item = {
      id,
      image: writeDataFile(id + ext, req.file.buffer),
      caption: String(req.body.caption || ''),
      record: {
        title: String(record.title || req.file.originalname),
        creator: String(record.creator || ''),
        year: Number.isFinite(Number(record.year)) && record.year !== '' ? Number(record.year) : null,
        medium: String(record.medium || ''),
        style: String(record.style || ''),
        keywords: Array.isArray(record.keywords) ? record.keywords.map(String) : [],
      },
      soundIds: [],
    };
    db.items.push(item);
    save();
    return item;
  }),
);

// Process 1 — tool_1 translate runs in the browser (canvas); results r4 are stored here.
app.post(
  '/api/features',
  wrap((req) => {
    const list = req.body.features as Features[];
    if (!Array.isArray(list)) throw new Error('features[] required');
    const db = getDb();
    for (const f of list) {
      for (const k of FEATURE_KEYS) if (typeof f[k] !== 'number' || f[k] < 0 || f[k] > 1) throw new Error(`bad ${k}`);
      db.features = db.features.filter((x) => x.itemId !== f.itemId).concat(f);
    }
    save();
    return db.features;
  }),
);

// Process 1 — [model translate]~ : r1+r2+r3+r4 -> r5
app.post(
  '/api/sonify',
  wrap(async (req) => {
    const db = getDb();
    const item = db.items.find((i) => i.id === req.body.itemId);
    if (!item) throw new Error('item not found');
    const f = db.features.find((x) => x.itemId === item.id);
    if (!f) throw new Error('run feature extraction (tool_1 translate) first');
    const { score, samples } = await translateToMusic(item, f);
    const id = newId('raw');
    const raw = { id, itemId: item.id, file: writeDataFile(id + '.wav', encodeWav(samples)), score, createdAt: new Date().toISOString() };
    db.rawAudio.push(raw);
    save();
    return raw;
  }),
);

// Process 1 — tool_1 modify : r5 -> r6
app.post(
  '/api/process-audio',
  wrap((req) => {
    const db = getDb();
    const raw = db.rawAudio.find((r) => r.id === req.body.rawId);
    if (!raw) throw new Error('raw audio not found');
    const { samples, sampleRate } = decodeWav(readDataFile(raw.file));
    const p = processAudio(samples, sampleRate);
    const id = newId('snd');
    const sound = {
      id,
      itemId: raw.itemId,
      rawId: raw.id,
      file: writeDataFile(id + '.wav', encodeWav(p.samples, sampleRate)),
      durationSec: Math.round(p.durationSec * 100) / 100,
      peakDb: p.peakDb,
      title: raw.score.title,
      createdAt: new Date().toISOString(),
    };
    db.sounds.push(sound);
    save();
    return sound;
  }),
);

// Process 1 — [human select] r7 then tool_2 compose (back to r1+r2+r3)
app.post(
  '/api/compose',
  wrap((req) => {
    const sel = req.body.selections as SoundSelection[];
    if (!Array.isArray(sel)) throw new Error('selections[] required');
    const db = getDb();
    for (const s of sel) {
      if (s.decision !== 'keep' && s.decision !== 'discard') throw new Error('bad decision');
      db.selections = db.selections.filter((x) => x.soundId !== s.soundId).concat(s);
    }
    db.items = composeSelections(db.items, sel);
    save();
    return { items: db.items, selections: db.selections };
  }),
);

// Processes 2/3 — human assign (r8_1 / r10_1)
app.put(
  '/api/labels/:modality',
  wrap((req) => {
    const m = req.params.modality;
    if (!isModality(m)) throw new Error('bad modality');
    const sets = req.body.sets as LabelSet[];
    const db = getDb();
    db.labels[m] = sets.map((s) => ({ targetId: s.targetId, labels: s.labels.map(String).filter((l) => l.trim()) }));
    save();
    return db.labels[m];
  }),
);
// Processes 2/3 — human evaluate (r9 / r11)
app.put(
  '/api/reviews/:modality',
  wrap((req) => {
    const m = req.params.modality;
    if (!isModality(m)) throw new Error('bad modality');
    const db = getDb();
    db.reviews[m] = (req.body.reviews as LabelReview[]).map((r) => ({
      label: normalizeLabel(r.label),
      action: r.action === 'drop' || r.action === 'rename' ? r.action : 'keep',
      renameTo: String(r.renameTo || ''),
      note: String(r.note || ''),
    }));
    save();
    // proposal for the second human assign step (r8_2 / r10_2)
    return { reviews: db.reviews[m], draft: applyReviews(db.labels[m], db.reviews[m]) };
  }),
);
// Processes 2/3 — tool_2 modify : r8_2 -> r8_1 (loop back; reviews are consumed)
app.post(
  '/api/labels/:modality/consolidate',
  wrap((req) => {
    const m = req.params.modality;
    if (!isModality(m)) throw new Error('bad modality');
    const db = getDb();
    db.labels[m] = consolidateLabels(req.body.sets as LabelSet[]);
    db.reviews[m] = [];
    save();
    return db.labels[m];
  }),
);

// Process 4 — r12 vocabulary edits and human select r13
app.put(
  '/api/vocabulary',
  wrap((req) => {
    const db = getDb();
    db.vocabulary = [...new Set((req.body.vocabulary as string[]).map(normalizeLabel).filter(Boolean))];
    save();
    return db.vocabulary;
  }),
);
app.put(
  '/api/descriptors',
  wrap((req) => {
    const db = getDb();
    const all = new Set([
      ...db.vocabulary,
      ...db.labels.image.flatMap((s) => s.labels),
      ...db.labels.sound.flatMap((s) => s.labels),
    ]);
    const chosen = [...new Set((req.body.descriptors as string[]).map(normalizeLabel))];
    const bad = chosen.filter((d) => !all.has(d));
    if (bad.length) throw new Error(`not in any label set: ${bad.join(', ')}`);
    db.descriptors = chosen;
    save();
    return db.descriptors;
  }),
);

// Processes 5/6 — human evaluate (r14 / r16) then tool_2 compose (r15 / r17)
app.post(
  '/api/ratings/:modality',
  wrap((req) => {
    const m = req.params.modality;
    if (!isModality(m)) throw new Error('bad modality');
    const db = getDb();
    const rows = (req.body.rows as RatingRow[]).filter(
      (r) => db.descriptors.includes(r.descriptor) && Number.isInteger(r.value) && r.value >= 1 && r.value <= 7,
    );
    if (rows.length === 0) throw new Error('no valid ratings');
    const session = { id: newId('rs'), modality: m, rater: String(req.body.rater || 'anonymous'), createdAt: new Date().toISOString(), rows };
    db.sessions.push(session);
    db.aggregates[m] = aggregateRatings(db.sessions, m, db.descriptors);
    save();
    return { session, aggregate: db.aggregates[m] };
  }),
);

// Process 7 — tool_3 extract : r15 -> r18
app.post(
  '/api/profile',
  wrap(() => {
    const db = getDb();
    const t = db.aggregates.image;
    if (!t || t.rows.length === 0) throw new Error('no aggregated image ratings (r15) yet');
    db.profile = extractProfile(t);
    save();
    return db.profile;
  }),
);

// Process 8 — tool_3 match : r19 + r3* -> r20* + r21*
app.post('/api/match/record', wrap((req) => matchByRecord(String(req.body.itemId), getDb().items)));

// Process 9 — tool_3 match : r22 + r18 + r15 + r3* -> r23* + r24*
app.post(
  '/api/match/profile',
  wrap((req) => {
    const db = getDb();
    if (!db.profile || !db.aggregates.image) throw new Error('extract the profile (process 7) first');
    return matchByProfile(req.body.target as Record<string, number>, db.profile, db.aggregates.image, db.items);
  }),
);

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/files).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 3001);
getDb();
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
