// Default labeled_examples (artifact record)*: descriptors of known, hand-labelled parts of
// procedural objects. Users can replace the collection by uploading JSON in the same format.
import type { LabeledExample } from '../../shared/types.ts';
import { segmentDescriptors } from './descriptors.ts';
import { preprocessMesh } from './preprocess.ts';
import { GENERATORS } from './shapes.ts';

let cache: LabeledExample[] | undefined;

export function defaultExamples(): LabeledExample[] {
  if (cache) return cache;
  const out: LabeledExample[] = [];
  for (const [name, gen] of Object.entries(GENERATORS)) {
    for (const t of [0, 0.33, 0.66, 1]) {
      const b = gen(t);
      const pre = preprocessMesh(b.positions, b.indices, { upAxis: 'y', minFaces: 8000, maxFaces: 40000 }, b.faceAttr);
      const segs = segmentDescriptors(pre.mesh, pre.faceAttr!, b.parts.length);
      segs.forEach((s, i) => {
        if (s.faceCount === 0) return;
        out.push({
          id: `${name.replace(/\s+/g, '-')}-${Math.round(t * 100)}-${i}`,
          source: name,
          part: b.parts[i].name,
          features: s.features.map((x) => Math.round(x * 10000) / 10000),
          label: b.parts[i].label,
        });
      });
    }
  }
  cache = out;
  return out;
}

export function validateExamples(data: unknown): LabeledExample[] {
  if (!Array.isArray(data) || data.length === 0) throw new Error('Examples must be a non-empty JSON array');
  const dim = defaultExamples()[0].features.length;
  return data.map((e: any, i) => {
    if (!e || !Array.isArray(e.features) || e.features.length !== dim || !e.features.every((x: unknown) => typeof x === 'number' && Number.isFinite(x)))
      throw new Error(`Example ${i}: features must be ${dim} finite numbers`);
    if (e.label !== 'functional' && e.label !== 'aesthetic') throw new Error(`Example ${i}: label must be "functional" or "aesthetic"`);
    return { id: String(e.id ?? `uploaded-${i}`), source: String(e.source ?? 'uploaded'), part: String(e.part ?? ''), features: e.features, label: e.label };
  });
}
