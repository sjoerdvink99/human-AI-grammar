// Deterministic tool steps of process 2.
import { ANIMATION_LIBRARY, type Animation } from './animations';
import { getAction, JOINTS, type JointName } from './cmas';
import type {
  ArPlacement, HeatRegion, JointHighlight, MaskPolygon, Point, PoseFrame, SceneSurface,
} from './types';

/** tool_1 match: (cmas_action, machine_grade, animation_library) → virtual_motion */
export function tool1MatchAnimation(cmasAction: string, machineGrade: number, library: Animation[] = ANIMATION_LIBRARY): Animation {
  const forAction = library.filter((a) => a.actionId === cmasAction);
  if (forAction.length === 0) throw new Error(`No animation for action ${cmasAction}`);
  // exact grade, otherwise the nearest available grade
  return forAction.reduce((best, a) => (Math.abs(a.grade - machineGrade) < Math.abs(best.grade - machineGrade) ? a : best));
}

interface Box { minX: number; minY: number; maxX: number; maxY: number }

function boxOf(points: Point[]): Box | null {
  if (points.length === 0) return null;
  const b = { minX: 1, minY: 1, maxX: 0, maxY: 0 };
  for (const [x, y] of points) {
    b.minX = Math.min(b.minX, x); b.minY = Math.min(b.minY, y);
    b.maxX = Math.max(b.maxX, x); b.maxY = Math.max(b.maxY, y);
  }
  return b;
}

function inBox(p: Point, [x, y, w, h]: [number, number, number, number]) {
  return p[0] >= x && p[0] <= x + w && p[1] >= y && p[1] <= y + h;
}

/** horizontal extent of the animated figure in body-height units */
function figureWidth(anim: Animation): number {
  let min = Infinity, max = -Infinity;
  for (const k of anim.keys) for (const [x] of Object.values(k.pose)) { min = Math.min(min, x); max = Math.max(max, x); }
  return Math.max(0.3, max - min);
}

export interface Tool2Input {
  cmasAction: string;
  virtualMotion: Animation;
  featureHeatmap: HeatRegion[];
  patientMask: MaskPolygon[];
  sceneSurfaces: SceneSurface[];
  patientPose: PoseFrame[];
  aspect: number; // video width / height
}

/** tool_2 select: (heatmap, mask, surfaces, pose) → ar_placement + joint_highlights */
export function tool2SelectPlacementAndJoints(input: Tool2Input): { arPlacement: ArPlacement; jointHighlights: JointHighlight[] } {
  const { patientMask, patientPose, sceneSurfaces, featureHeatmap, virtualMotion, aspect } = input;

  // patient footprint from the mask, falling back to pose keypoints
  const maskPts = patientMask.flatMap((m) => m.polygon);
  const posePts = patientPose.flatMap((p) => Object.values(p.keypoints) as Point[]);
  const patient = boxOf(maskPts.length ? maskPts : posePts) ?? { minX: 0.35, minY: 0.2, maxX: 0.65, maxY: 0.9 };

  // body length: largest per-frame extent (works for lying and standing)
  let bodyLen = 0;
  for (const m of patientMask.length ? patientMask : patientPose.map((p) => ({ frame: p.frame, polygon: Object.values(p.keypoints) as Point[] }))) {
    const b = boxOf(m.polygon);
    if (b) bodyLen = Math.max(bodyLen, b.maxY - b.minY, (b.maxX - b.minX) * aspect);
  }
  if (bodyLen === 0) bodyLen = 0.6;

  const floors = sceneSurfaces.filter((s) => s.kind === 'floor');
  const floorBox = boxOf(floors.flatMap((f) => f.polygon));

  const freeLeft = patient.minX - (floorBox ? Math.max(0, floorBox.minX) : 0);
  const freeRight = (floorBox ? Math.min(1, floorBox.maxX) : 1) - patient.maxX;
  const side: 'left' | 'right' = freeRight >= freeLeft ? 'right' : 'left';
  const free = Math.max(0.12, side === 'right' ? freeRight : freeLeft);

  // figure height in frame-height units: patient-sized, shrunk to fit the free floor width
  const widthUnits = figureWidth(virtualMotion);
  let height = Math.min(Math.max(bodyLen, 0.2), 0.9);
  const maxByWidth = ((free * 0.9) * aspect) / widthUnits;
  height = Math.max(0.12, Math.min(height, maxByWidth));

  const anchorX = side === 'right' ? patient.maxX + free / 2 : patient.minX - free / 2;
  let anchorY = patient.maxY;
  if (floorBox) anchorY = Math.min(Math.max(anchorY, floorBox.minY), floorBox.maxY);
  anchorY = Math.min(0.98, anchorY);

  // facing: toward the same direction the patient faces (nose vs hips in the first pose frame)
  let facing: 1 | -1 = 1;
  const first = patientPose[0]?.keypoints;
  if (first?.nose && (first.left_hip || first.right_hip)) {
    const hip = (first.left_hip ?? first.right_hip)!;
    facing = first.nose[0] >= hip[0] ? 1 : -1;
  }

  const arPlacement: ArPlacement = { anchor: [anchorX, anchorY], height, side, facing };

  // joint highlights: action-relevant joints plus joints inside high-weight heatmap regions
  const keyJoints = new Set(getAction(input.cmasAction).keyJoints);
  const score = new Map<JointName, number>();
  for (const j of JOINTS) score.set(j, keyJoints.has(j) ? 0.4 : 0);
  for (const pf of patientPose) {
    const regions = featureHeatmap.filter((r) => r.frame === pf.frame);
    for (const [j, p] of Object.entries(pf.keypoints) as [JointName, Point][]) {
      const heat = regions.filter((r) => inBox(p, r.box)).reduce((s, r) => Math.max(s, r.weight), 0);
      score.set(j, Math.max(score.get(j)!, (keyJoints.has(j) ? 0.4 : 0) + 0.6 * heat));
    }
  }
  const jointHighlights: JointHighlight[] = [...score.entries()]
    .filter(([, w]) => w >= 0.35)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([joint, weight]) => ({
      joint,
      weight: Math.min(1, weight),
      positions: patientPose.filter((p) => p.keypoints[joint]).map((p) => ({ frame: p.frame, point: p.keypoints[joint]! })),
    }))
    .filter((h) => h.positions.length > 0);

  return { arPlacement, jointHighlights };
}
