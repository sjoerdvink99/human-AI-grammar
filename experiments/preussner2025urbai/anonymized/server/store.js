// JSON-file persistence: one active project plus the shared image library (r12*).
import { readFileSync, existsSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { normalizeSvg } from './svg.js';

export function emptyProject() {
  return {
    brief: '',               // r1  instruction language
    sourceImage: null,       // r2  artifact visual (SVG string)
    sourceName: '',
    sourceSetAt: 0,
    attributes: [],          // r3* label categorical {facet, value}
    ratings: [],             // r4* evaluation numeric {facet, value, importance|null}
    region: null,            // r5  selection spatial {x,y,width,height}
    editRequest: '',         // r6  instruction language
    versions: [],            // r7_n artifact visual, each with checks (r8*) and suggestions (r9*)
    currentVersionId: null,
    compare: null,           // pending P2 selection {keptId, candidateId}
    refineRequest: '',       // r10 instruction language
    spec: null,              // r11 artifact record
    fitLabels: [],           // r13* label categorical {id,label,reason}
    final: null,             // r14_n {libraryId, name, versions:[svg], verdict (r15), comments (r16)}
  };
}

export class Store {
  constructor(dir, samplesDir) {
    this.file = path.join(dir, 'db.json');
    mkdirSync(dir, { recursive: true });
    if (existsSync(this.file)) {
      this.db = JSON.parse(readFileSync(this.file, 'utf8'));
    } else {
      this.db = { project: emptyProject(), library: [] };
      if (samplesDir && existsSync(samplesDir)) {
        for (const f of readdirSync(samplesDir).filter(f => f.endsWith('.svg')).sort()) {
          const svg = normalizeSvg(readFileSync(path.join(samplesDir, f), 'utf8'));
          this.db.library.push({ id: randomUUID(), name: f.replace(/\.svg$/, '').replace(/[-_]/g, ' '), svg, origin: 'sample', createdAt: Date.now() });
        }
      }
      this.save();
    }
  }
  get project() { return this.db.project; }
  get library() { return this.db.library; }
  save() { writeFileSync(this.file, JSON.stringify(this.db)); }
  resetProject() { this.db.project = emptyProject(); this.save(); }
  addToLibrary({ name, svg, origin }) {
    const existing = this.db.library.find(i => i.svg === svg);
    if (existing) return existing;
    const item = { id: randomUUID(), name, svg, origin, createdAt: Date.now() };
    this.db.library.push(item);
    this.save();
    return item;
  }
}

export const newId = () => randomUUID();
