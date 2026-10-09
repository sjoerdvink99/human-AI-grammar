// [model modify]~ : mesh_2 + segments + functionality_labels_2 + style_prompt_1 -> mesh_3
//
// A text model cannot emit tens of thousands of vertices, so the model writes a compact style program
// (displacement layers + colour per aesthetic segment). This function validates the program and applies
// it to mesh_2; functional segments are masked out so their geometry is left exactly as it was.
import type { Label, MeshData, SegmentInfo, SegmentLabel, SegmentStyle, StyleLayer, StyleProgram } from '../shared/types.ts';
import { PATTERNS } from '../shared/types.ts';
import { callModel } from './llm.ts';
import { Mesh, MinHeap, faceCount, faceGeometry, vertexAdjacency, vertexNormals } from './mesh/geometry.ts';
import { evalPattern } from './mesh/patterns.ts';

/** Largest displacement, as a fraction of the bounding-box diagonal (mesh_2 has unit diagonal). */
export const MAX_DISPLACEMENT = 0.025;
/** Width of the blend band next to functional segments. */
export const BLEND_BAND = 0.03;
const FUNCTIONAL_COLOR = '#b9bec7';

const SYSTEM = `You restyle 3D-printable objects. You never change functional parts; you design surface
styling for the aesthetic parts only. You answer with a style program in JSON that a geometry engine applies
as normal displacement and vertex colour. Available patterns:
- noise: organic, rocky or cloudy random relief (fbm Perlin noise)
- ridged: sharp crests like mountains, bark or crumpled paper
- waves: parallel ripples along an axis (frequency = ripples per object height)
- stripes: vertical flutes/ribs around an axis (frequency ≈ 2 × number of ribs)
- spiral: helical ribs twisting around an axis
- bumps: round dots/studs/pebbles (cellular)
- cells: raised cell walls like honeycomb, voronoi, scales or cracked earth
- knurl: diamond cross-hatching like a knurled grip or woven basket
Each layer: amplitude 0..1 (1 = the maximum safe relief), frequency 1..60 (pattern repeats per unit
object size; ~3 = large features, ~30 = fine texture), axis x|y|z (y is up), sharpness 0..1 (0 smooth,
1 crisp). Combine 1–3 layers per segment. Pick a #rrggbb colour per segment that matches the style.
smoothing 0..3 softens the result.`;

export const STYLE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'one sentence describing how the style was interpreted' },
    smoothing: { type: 'number' },
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          segmentId: { type: 'integer' },
          color: { type: 'string' },
          layers: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                pattern: { type: 'string', enum: [...PATTERNS] },
                amplitude: { type: 'number' },
                frequency: { type: 'number' },
                axis: { type: 'string', enum: ['x', 'y', 'z'] },
                sharpness: { type: 'number' },
              },
              required: ['pattern', 'amplitude', 'frequency', 'axis', 'sharpness'],
            },
          },
        },
        required: ['segmentId', 'color', 'layers'],
      },
    },
  },
  required: ['summary', 'smoothing', 'segments'],
};

function describeSegment(s: SegmentInfo, label: Label) {
  const [, , , contact, outward, , height, radial, , up] = s.features;
  const where = [
    height < 0.25 ? 'lower part' : height > 0.75 ? 'upper part' : 'middle',
    radial > 0.7 ? 'far from the vertical axis' : radial < 0.25 ? 'near the vertical axis' : '',
    contact > 0.3 ? 'rests on the build plate' : '',
    outward < -0.3 ? 'faces inward (interior)' : outward > 0.3 ? 'faces outward' : '',
    up > 0.6 ? 'faces up' : up < -0.6 ? 'faces down' : '',
  ].filter(Boolean).join(', ');
  return `- segment ${s.id}: ${label.toUpperCase()}, ${(s.areaFraction * 100).toFixed(1)}% of surface, flatness ${s.features[1].toFixed(2)}, ${where}`;
}

export function buildPrompt(objectName: string, dims: number[], segments: SegmentInfo[], labels: SegmentLabel[], stylePrompt: string) {
  const byId = new Map(labels.map((l) => [l.segmentId, l.label]));
  const aesthetic = segments.filter((s) => byId.get(s.id) === 'aesthetic').map((s) => s.id);
  return `Object: "${objectName}", bounding box ${dims.map((d) => d.toFixed(1)).join(' × ')} (x × y × z, y up).
Segments:
${segments.map((s) => describeSegment(s, byId.get(s.id) ?? 'functional')).join('\n')}

Style request: """${stylePrompt}"""

Return one entry in "segments" for each AESTHETIC segment (ids: ${aesthetic.join(', ')}) and no entries for functional segments.`;
}

const clamp = (x: unknown, lo: number, hi: number, d: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);

/** Validates generative output against the representation constraints. */
export function validateProgram(raw: unknown, labels: SegmentLabel[]): { program: StyleProgram; warnings: string[] } {
  const warnings: string[] = [];
  if (!raw || typeof raw !== 'object') throw new Error('Model did not return a style program');
  const r = raw as any;
  const aesthetic = new Set(labels.filter((l) => l.label === 'aesthetic').map((l) => l.segmentId));
  const segments: SegmentStyle[] = [];
  for (const s of Array.isArray(r.segments) ? r.segments : []) {
    const id = Number(s?.segmentId);
    if (!aesthetic.has(id)) {
      warnings.push(`Ignored styling for segment ${s?.segmentId}: it is not an aesthetic segment.`);
      continue;
    }
    const layers: StyleLayer[] = [];
    for (const l of Array.isArray(s.layers) ? s.layers.slice(0, 4) : []) {
      if (!PATTERNS.includes(l?.pattern)) {
        warnings.push(`Ignored unknown pattern "${l?.pattern}".`);
        continue;
      }
      layers.push({
        pattern: l.pattern,
        amplitude: clamp(l.amplitude, 0, 1, 0.5),
        frequency: clamp(l.frequency, 1, 60, 8),
        axis: ['x', 'y', 'z'].includes(l.axis) ? l.axis : 'y',
        sharpness: clamp(l.sharpness, 0, 1, 0.3),
      });
    }
    const color = /^#[0-9a-fA-F]{6}$/.test(s.color) ? s.color : '#d9a066';
    segments.push({ segmentId: id, layers, color });
  }
  for (const id of aesthetic) if (!segments.some((s) => s.segmentId === id)) warnings.push(`Model left aesthetic segment ${id} unstyled.`);
  if (!segments.some((s) => s.layers.length)) throw new Error('The model returned no usable styling layers — try regenerating or rephrasing the style.');
  return { program: { summary: String(r.summary ?? ''), segments, smoothing: Math.round(clamp(r.smoothing, 0, 3, 1)) }, warnings };
}

/** Applies a validated style program to mesh_2; returns mesh_3 (same topology). */
export function applyProgram(mesh: Mesh, faceSegments: ArrayLike<number>, labels: SegmentLabel[], program: StyleProgram) {
  const nv = mesh.positions.length / 3;
  const nf = faceCount(mesh);
  const geo = faceGeometry(mesh);
  const vn = vertexNormals(mesh, geo.normals, geo.areas);
  const labelOf = new Map(labels.map((l) => [l.segmentId, l.label]));
  const styleOf = new Map(program.segments.map((s) => [s.segmentId, s]));

  // Which vertices touch functional faces (locked), and which aesthetic segments each vertex belongs to.
  const locked = new Uint8Array(nv);
  const vSegs: Map<number, number>[] = Array.from({ length: nv }, () => new Map());
  for (let f = 0; f < nf; f++) {
    const s = faceSegments[f];
    const functional = labelOf.get(s) !== 'aesthetic';
    for (let j = 0; j < 3; j++) {
      const v = mesh.indices[3 * f + j];
      if (functional) locked[v] = 1;
      else vSegs[v].set(s, (vSegs[v].get(s) ?? 0) + 1);
    }
  }

  // Geodesic distance (Dijkstra over edges) from locked vertices -> smooth blend weight.
  const adj = vertexAdjacency(mesh);
  const dist = new Float64Array(nv).fill(Infinity);
  const heap = new MinHeap();
  let anyLocked = false;
  for (let v = 0; v < nv; v++) if (locked[v]) {
    dist[v] = 0;
    heap.push(0, v);
    anyLocked = true;
  }
  const P = mesh.positions;
  while (heap.size) {
    const [d, v] = heap.pop();
    if (d > dist[v] || d > BLEND_BAND) continue;
    for (const u of adj[v]) {
      const nd = d + Math.hypot(P[3 * u] - P[3 * v], P[3 * u + 1] - P[3 * v + 1], P[3 * u + 2] - P[3 * v + 2]);
      if (nd < dist[u]) {
        dist[u] = nd;
        heap.push(nd, u);
      }
    }
  }
  const smoothstep = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const weight = new Float64Array(nv);
  for (let v = 0; v < nv; v++) weight[v] = locked[v] ? 0 : anyLocked ? smoothstep(dist[v] / BLEND_BAND) : 1;

  // Displacement field.
  let disp = new Float64Array(nv);
  for (let v = 0; v < nv; v++) {
    if (!weight[v] || vSegs[v].size === 0) continue;
    const p: [number, number, number] = [P[3 * v], P[3 * v + 1], P[3 * v + 2]];
    let total = 0, wsum = 0;
    for (const [s, w] of vSegs[v]) {
      const style = styleOf.get(s);
      let d = 0;
      for (const l of style?.layers ?? []) d += l.amplitude * evalPattern(l, p);
      total += d * w;
      wsum += w;
    }
    disp[v] = (total / (wsum || 1)) * MAX_DISPLACEMENT;
  }
  for (let pass = 0; pass < program.smoothing; pass++) {
    const next = new Float64Array(nv);
    for (let v = 0; v < nv; v++) {
      if (!weight[v]) continue;
      let s = disp[v];
      for (const u of adj[v]) s += disp[u];
      next[v] = s / (adj[v].length + 1);
    }
    disp = next;
  }
  // Clamp so that combined layers never exceed the safe relief.
  const positions = new Float64Array(P);
  const colors = new Array<number>(nv * 3);
  const fc = hex(FUNCTIONAL_COLOR);
  let maxDisp = 0;
  for (let v = 0; v < nv; v++) {
    const d = Math.max(-MAX_DISPLACEMENT, Math.min(MAX_DISPLACEMENT, disp[v])) * weight[v];
    maxDisp = Math.max(maxDisp, Math.abs(d));
    for (let k = 0; k < 3; k++) positions[3 * v + k] += vn[3 * v + k] * d;
    let col = fc;
    if (vSegs[v].size && !locked[v]) {
      const [s] = [...vSegs[v].entries()].sort((a, b) => b[1] - a[1])[0];
      const c = hex(styleOf.get(s)?.color ?? FUNCTIONAL_COLOR);
      const t = anyLocked ? smoothstep(dist[v] / (BLEND_BAND * 0.3)) : 1;
      col = [0, 1, 2].map((k) => fc[k] * (1 - t) + c[k] * t) as [number, number, number];
    }
    colors[3 * v] = col[0];
    colors[3 * v + 1] = col[1];
    colors[3 * v + 2] = col[2];
  }
  return { mesh: { positions, indices: mesh.indices } as Mesh, colors, maxDisplacement: maxDisp };
}

function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export async function modelModifyMesh(input: {
  objectName: string;
  mesh: Mesh;
  scale: number;
  faceSegments: ArrayLike<number>;
  segments: SegmentInfo[];
  labels: SegmentLabel[];
  stylePrompt: string;
}): Promise<{ program: StyleProgram; warnings: string[]; mesh: MeshData; maxDisplacement: number }> {
  if (!input.stylePrompt.trim()) throw new Error('Write a style prompt first.');
  if (!input.labels.some((l) => l.label === 'aesthetic')) throw new Error('No segment is labelled aesthetic, so nothing may be restyled. Mark at least one segment as aesthetic.');
  const { positions } = input.mesh;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], positions[i + k]);
    max[k] = Math.max(max[k], positions[i + k]);
  }
  const dims = max.map((m, k) => (m - min[k]) * input.scale);
  const prompt = buildPrompt(input.objectName, dims, input.segments, input.labels, input.stylePrompt);
  const res = await callModel({ system: SYSTEM, prompt, schema: STYLE_SCHEMA });
  const { program, warnings } = validateProgram(res.json, input.labels);
  const applied = applyProgram(input.mesh, input.faceSegments, input.labels, program);
  return {
    program,
    warnings,
    maxDisplacement: applied.maxDisplacement * input.scale,
    mesh: {
      positions: Array.from(applied.mesh.positions, (x) => Math.round(x * 1e5) / 1e5),
      indices: Array.from(applied.mesh.indices),
      colors: applied.colors.map((c) => Math.round(c * 1000) / 1000),
    },
  };
}
