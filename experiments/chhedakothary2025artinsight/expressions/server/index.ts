import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DESCRIPTION_STYLES,
  RECORDING_REQUESTS,
  USE_RECORDING,
  type Artwork,
  type DescriptionStyle,
  type RecordingRequest,
  type UseRecording,
} from '../shared/types.js';
import { UPLOAD_DIR, getArtwork, listArtworks, photoPath, saveArtwork, updateArtwork } from './store.js';
import { generateDescriptions, reviseWithTranscript } from './steps.js';
import { decodeWav, transcribe, warmUpTranscriber } from './transcribe.js';

const app = express();
app.use(express.json());
app.use('/files', express.static(UPLOAD_DIR));

const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, f, cb) => cb(null, `${crypto.randomUUID()}${IMAGE_TYPES[f.mimetype] ?? ''}`),
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, f, cb) => cb(null, f.mimetype in IMAGE_TYPES),
});

const now = () => new Date().toISOString();

function load(req: express.Request, res: express.Response): Artwork | null {
  const a = getArtwork(String(req.params.id));
  if (!a) res.status(404).json({ error: 'Artwork not found' });
  return a;
}

function failWith(id: string, e: unknown) {
  console.error(e);
  updateArtwork(id, (a) => {
    a.busy = null;
    a.error = (e as Error).message;
  });
}

// ---- Process 1: [model generate]~ ---------------------------------------------------------
async function runGenerate(id: string) {
  const a = updateArtwork(id, (x) => {
    x.busy = 'generate';
    x.error = null;
  });
  try {
    const out = await generateDescriptions({ artwork_photo_path: photoPath(a), artwork_prompt: a.artwork_prompt });
    updateArtwork(id, (x) => {
      x.versions.push({ kind: 'generated', ...out, createdAt: now() });
      x.use_recording = null; // new descriptions: the use/ignore decision has to be made again
      x.busy = null;
    });
  } catch (e) {
    failWith(id, e);
  }
}

app.get('/api/artworks', (_req, res) => {
  res.json(listArtworks());
});

app.post('/api/artworks', upload.single('artwork_photo'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Upload a JPEG, PNG, WebP or GIF image as artwork_photo' });
  const a: Artwork = saveArtwork({
    id: crypto.randomUUID(),
    createdAt: now(),
    artwork_photo: { fileName: req.file.filename, url: `/files/${req.file.filename}`, mime: req.file.mimetype },
    artwork_prompt: String(req.body.artwork_prompt ?? '').slice(0, 2000),
    versions: [],
    description_style: null,
    recording_request: null,
    audio_recording: null,
    transcript: null,
    use_recording: null,
    busy: null,
    error: null,
  });
  void runGenerate(a.id);
  res.status(201).json(getArtwork(a.id));
});

app.get('/api/artworks/:id', (req, res) => {
  const a = load(req, res);
  if (a) res.json(a);
});

/** Regenerate (loop back into process 1 from the photo); the prompt may be rewritten first. */
app.post('/api/artworks/:id/generate', (req, res) => {
  const a = load(req, res);
  if (!a) return;
  if (a.busy) return res.status(409).json({ error: `Busy: ${a.busy}` });
  if (typeof req.body?.artwork_prompt === 'string') {
    updateArtwork(a.id, (x) => (x.artwork_prompt = req.body.artwork_prompt.slice(0, 2000)));
  }
  void runGenerate(a.id);
  res.json(getArtwork(a.id));
});

// ---- Process 2: [human_1 select] description_style -----------------------------------------
app.put('/api/artworks/:id/description-style', (req, res) => {
  const a = load(req, res);
  if (!a) return;
  const v = req.body?.description_style as DescriptionStyle;
  if (!DESCRIPTION_STYLES.includes(v)) return res.status(400).json({ error: 'description_style must be descriptive or creative' });
  if (!a.versions.length) return res.status(409).json({ error: 'Generate descriptions first' });
  res.json(updateArtwork(a.id, (x) => (x.description_style = v)));
});

// ---- Process 3: [human_1 specify] recording_request ----------------------------------------
app.put('/api/artworks/:id/recording-request', (req, res) => {
  const a = load(req, res);
  if (!a) return;
  const v = req.body?.recording_request as RecordingRequest;
  if (!(v in RECORDING_REQUESTS)) return res.status(400).json({ error: 'Unknown recording_request' });
  res.json(updateArtwork(a.id, (x) => (x.recording_request = v)));
});

// ---- Process 3: [human_2 generate] audio_recording, then [tool translate] transcript --------
app.post('/api/artworks/:id/audio-recording', express.raw({ type: 'audio/wav', limit: '50mb' }), (req, res) => {
  const a = load(req, res);
  if (!a) return;
  if (!a.recording_request) return res.status(409).json({ error: 'No recording has been requested yet' });
  if (a.busy) return res.status(409).json({ error: `Busy: ${a.busy}` });
  const buf = req.body as Buffer;
  let durationSec: number;
  try {
    durationSec = decodeWav(buf).durationSec;
  } catch {
    return res.status(400).json({ error: 'Body must be a WAV file' });
  }
  if (durationSec < 0.5) return res.status(400).json({ error: 'Recording is too short' });
  const fileName = `${crypto.randomUUID()}.wav`;
  fs.writeFileSync(path.join(UPLOAD_DIR, fileName), buf);
  const updated = updateArtwork(a.id, (x) => {
    x.audio_recording = { fileName, url: `/files/${fileName}`, durationSec, recordedAt: now() };
    x.transcript = null;
    x.use_recording = null;
    x.busy = 'transcribe';
    x.error = null;
  });
  void (async () => {
    try {
      const text = await transcribe(path.join(UPLOAD_DIR, fileName));
      updateArtwork(a.id, (x) => {
        x.transcript = text || '(no speech detected)';
        x.busy = null;
      });
    } catch (e) {
      failWith(a.id, e);
    }
  })();
  res.json(updated);
});

// ---- Process 4: [human_1 select] use_recording, then [model modify]~ ------------------------
app.put('/api/artworks/:id/use-recording', (req, res) => {
  const a = load(req, res);
  if (!a) return;
  const v = req.body?.use_recording as UseRecording;
  if (!USE_RECORDING.includes(v)) return res.status(400).json({ error: 'use_recording must be use or ignore' });
  if (!a.transcript || !a.versions.length) return res.status(409).json({ error: 'Need descriptions and a transcript first' });
  if (a.busy) return res.status(409).json({ error: `Busy: ${a.busy}` });
  const updated = updateArtwork(a.id, (x) => {
    x.use_recording = v;
    if (v === 'use') {
      x.busy = 'modify';
      x.error = null;
    }
  });
  if (v === 'use') {
    const cur = a.versions[a.versions.length - 1];
    void (async () => {
      try {
        const out = await reviseWithTranscript({
          artwork_photo_path: photoPath(a),
          artwork_prompt: a.artwork_prompt,
          descriptive_description: cur.descriptive_description,
          creative_description: cur.creative_description,
          questions: cur.questions,
          transcript: a.transcript!,
        });
        updateArtwork(a.id, (x) => {
          x.versions.push({ kind: 'revised', title: cur.title, ...out, createdAt: now() });
          x.busy = null;
        });
      } catch (e) {
        failWith(a.id, e);
      }
    })();
  }
  res.json(updated);
});

// Clear stale busy flags left by a crash or restart.
for (const a of listArtworks()) if (a.busy) updateArtwork(a.id, (x) => ((x.busy = null), (x.error = 'Interrupted by a server restart; try again.')));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/files).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 3001);
app.listen(port, () => {
  console.log(`System X server on http://localhost:${port}`);
  warmUpTranscriber();
});
