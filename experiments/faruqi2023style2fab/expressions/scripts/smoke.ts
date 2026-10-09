import { defaultExamples } from '../server/mesh/examples.ts';
import { SAMPLES } from '../server/mesh/shapes.ts';
import { startSession, resegment, sessions } from '../server/pipeline.ts';
let t = Date.now();
const ex = defaultExamples();
console.log('examples', ex.length, Date.now() - t, 'ms');
for (const name of Object.keys(SAMPLES)) {
  t = Date.now();
  const b = SAMPLES[name]();
  const r = startSession(name, b.positions, b.indices, 'y', ex);
  console.log(name, r.stats.faces, 'faces', 'k=', r.segmentation.segmentCount, 'segs', r.segmentation.segments.length, Date.now() - t, 'ms');
  for (const s of r.segmentation.segments) {
    const l = r.segmentation.labels[s.id];
    console.log('  ', s.id, (s.areaFraction*100).toFixed(1)+'%', l.label, l.confidence, r.segmentation.matches[s.id].neighbors.slice(0,3).map(n=>n.source+':'+n.part).join(' | '));
  }
}
const s = [...sessions.values()][0];
t = Date.now();
const rs = resegment(s, 5);
console.log('reseg vase k=5 ->', rs.segments.length, Date.now()-t,'ms');
