// Session store: in memory, mirrored to data/<id>/session.json with the image and audio files.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
export const AUDIO_TYPES = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };

export class SessionStore {
  constructor(dataDir) {
    this.dataDir = path.resolve(dataDir);
    this.sessions = new Map();
    fs.mkdirSync(this.dataDir, { recursive: true });
    for (const id of fs.readdirSync(this.dataDir)) {
      const f = path.join(this.dataDir, id, 'session.json');
      if (fs.existsSync(f)) {
        const s = JSON.parse(fs.readFileSync(f, 'utf8'));
        s.busy = null; // a process interrupted by a restart is not running any more
        this.sessions.set(id, s);
      }
    }
  }

  dir(id) { return path.join(this.dataDir, id); }

  create({ imageBuffer, mime, instruction }) {
    const id = crypto.randomUUID();
    fs.mkdirSync(this.dir(id), { recursive: true });
    const imageFile = `image.${IMAGE_TYPES[mime]}`;
    fs.writeFileSync(path.join(this.dir(id), imageFile), imageBuffer);
    const s = {
      id,
      createdAt: new Date().toISOString(),
      image: { file: imageFile, mime },        // r1
      instruction,                             // r2
      title: null,                             // r3
      versions: [],                            // r4/r5/r6* versions: {short_description, long_description, details, source, ...}
      current: -1,
      preferred: null,                         // r7 'short' | 'long'
      request: null,                           // r8 {topic, at}
      voiceNotes: [],                          // r9 + r10: {id, topic, audioFile, mime, transcript, at}
      busy: null,                              // 'generate' | 'revise' | null
      error: null,
    };
    this.sessions.set(id, s);
    this.save(s);
    return s;
  }

  get(id) { return this.sessions.get(id) || null; }

  imagePath(s) { return path.join(this.dir(s.id), s.image.file); }

  addVoiceNote(s, { audioBuffer, mime, transcript }) {
    const noteId = crypto.randomUUID().slice(0, 8);
    let audioFile = null;
    if (audioBuffer) {
      audioFile = `voice-${noteId}.${AUDIO_TYPES[mime]}`;
      fs.writeFileSync(path.join(this.dir(s.id), audioFile), audioBuffer);
    }
    const note = { id: noteId, topic: s.request?.topic ?? null, audioFile, mime, transcript, at: new Date().toISOString() };
    s.voiceNotes.push(note);
    this.save(s);
    return note;
  }

  save(s) {
    fs.writeFileSync(path.join(this.dir(s.id), 'session.json'), JSON.stringify(s, null, 2));
  }
}
