import { defaultExamples } from '../server/mesh/examples.ts';
import { SAMPLES } from '../server/mesh/shapes.ts';
import { startSession, sessions } from '../server/pipeline.ts';
import { modelModifyMesh } from '../server/stylize.ts';
const b = SAMPLES.vase();
const r = startSession('vase', b.positions, b.indices, 'y', defaultExamples());
const s = sessions.get(r.sessionId)!;
const t = Date.now();
const out = await modelModifyMesh({ objectName: 'vase', mesh: s.mesh, scale: s.scale, faceSegments: s.faceSegments, segments: r.segmentation.segments, labels: r.segmentation.labels, stylePrompt: 'twisted spiral ribs, ocean blue' });
console.log(Date.now() - t, 'ms', JSON.stringify(out.program), out.warnings, out.maxDisplacement);
// check functional vertices unchanged
const funcSegs = new Set(r.segmentation.labels.filter(l => l.label === 'functional').map(l => l.segmentId));
let moved = 0;
for (let f = 0; f < r.segmentation.faceSegments.length; f++) if (funcSegs.has(r.segmentation.faceSegments[f])) for (let j = 0; j < 3; j++) { const v = r.mesh.indices[3*f+j]; for (let k=0;k<3;k++) if (Math.abs(out.mesh.positions[3*v+k] - r.mesh.positions[3*v+k]) > 1e-9) moved++; }
console.log('functional coords moved:', moved);
