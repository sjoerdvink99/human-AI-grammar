// JSON-file persistence for projects, design sessions and community ideas (submissions).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class Store {
  constructor(dir) {
    this.dir = dir;
    this.imagesDir = path.join(dir, 'images');
    this.file = path.join(dir, 'db.json');
    fs.mkdirSync(this.imagesDir, { recursive: true });
    this.db = fs.existsSync(this.file)
      ? JSON.parse(fs.readFileSync(this.file, 'utf8'))
      : { projects: [], sessions: [], submissions: [] };
  }

  save() {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2));
    fs.renameSync(tmp, this.file);
  }

  id() { return crypto.randomUUID().slice(0, 8); }

  writeImage(buffer, prefix = 'img') {
    const name = `${prefix}-${this.id()}.png`;
    fs.writeFileSync(path.join(this.imagesDir, name), buffer);
    return name;
  }

  imagePath(name) { return path.join(this.imagesDir, path.basename(name)); }
  readImage(name) { return fs.readFileSync(this.imagePath(name)); }

  project(id) { return this.db.projects.find((p) => p.id === id); }
  session(id) { return this.db.sessions.find((s) => s.id === id); }
  submission(id) { return this.db.submissions.find((s) => s.id === id); }
}
