// Process orchestration. Each function is named after the design step it implements.
import { randomUUID } from 'node:crypto';
import type { LabeledExample, SegmentationResult, SessionCreated } from '../shared/types.ts';
import { Mesh, faceCount, toMeshData } from './mesh/geometry.ts';
import { segmentDescriptors } from './mesh/descriptors.ts';
import { assignLabels, matchSegments } from './mesh/match.ts';
import { preprocessMesh } from './mesh/preprocess.ts';
import { SpectralBasis, buildSpectralBasis, decompose, estimateSegmentCount } from './mesh/spectral.ts';

export interface Session {
  id: string;
  name: string;
  mesh: Mesh; // mesh_2
  scale: number;
  basis: SpectralBasis;
  examples: LabeledExample[]; // labeled_examples_1 (snapshot)
  segmentation: SegmentationResult;
  faceSegments: Int32Array;
}

export const sessions = new Map<string, Session>();

/** decompose -> match -> assign for a given segment_count (shared by process 1 and process 2). */
function segmentAndLabel(mesh: Mesh, basis: SpectralBasis, examples: LabeledExample[], segmentCount: number, suggested: number) {
  const { faceSegments, count } = decompose(mesh, basis, segmentCount); // [tool_2 decompose]
  const segments = segmentDescriptors(mesh, faceSegments, count);
  const matches = matchSegments(segments, examples); // [tool_2 match]
  const labels = assignLabels(matches); // [tool_2 assign]
  const segmentation: SegmentationResult = {
    segmentCount,
    suggestedSegmentCount: suggested,
    eigenvalues: basis.eigenvalues.map((v) => Math.round(v * 1e5) / 1e5),
    faceSegments: Array.from(faceSegments),
    segments: segments.map((s) => ({ ...s, features: s.features.map((x) => Math.round(x * 1e4) / 1e4) })),
    matches,
    labels,
  };
  return { segmentation, faceSegments };
}

/** Process 1, tool steps: mesh_1 + labeled_examples_1 -> mesh_2 -> segment_count_1 -> segments_1 -> matches_1 -> functionality_labels_1 */
export function startSession(name: string, positions: number[], indices: number[] | undefined, upAxis: 'y' | 'z', examples: LabeledExample[]): SessionCreated {
  const inputFaces = indices ? indices.length / 3 : positions.length / 9;
  const pre = preprocessMesh(positions, indices, { upAxis }); // [tool_1 modify]
  const basis = buildSpectralBasis(pre.mesh);
  const segmentCount = estimateSegmentCount(basis); // [tool_2 extract]
  const { segmentation, faceSegments } = segmentAndLabel(pre.mesh, basis, examples, segmentCount, segmentCount);
  const id = randomUUID();
  sessions.set(id, { id, name, mesh: pre.mesh, scale: pre.scale, basis, examples, segmentation, faceSegments });
  return {
    sessionId: id,
    name,
    mesh: toMeshData(pre.mesh),
    scale: pre.scale,
    stats: { inputFaces, faces: faceCount(pre.mesh), vertices: pre.mesh.positions.length / 3, operations: pre.operations },
    segmentation,
  };
}

/** Process 2: segment_count_2 (human) -> segments_2 -> matches_2 -> resegmented_labels_1 */
export function resegment(session: Session, segmentCount: number): SegmentationResult {
  const { segmentation, faceSegments } = segmentAndLabel(session.mesh, session.basis, session.examples, segmentCount, session.segmentation.suggestedSegmentCount);
  session.segmentation = segmentation;
  session.faceSegments = faceSegments;
  return segmentation;
}
