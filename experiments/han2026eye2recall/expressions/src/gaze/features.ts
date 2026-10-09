// tool_1 extract (feature part): one camera frame of face landmarks → an eye feature vector.
// The same extraction feeds calibration_samples_1 (during calibration) and gaze_samples_1 (during viewing).

export interface Landmark {
  x: number;
  y: number;
  z?: number;
}

// MediaPipe Face Mesh indices (478 landmarks with iris refinement).
const RIGHT_EYE = { outer: 33, inner: 133, upper: 159, lower: 145, iris: 468 };
const LEFT_EYE = { outer: 263, inner: 362, upper: 386, lower: 374, iris: 473 };
const NOSE_TIP = 1;
const FOREHEAD = 10;
const CHIN = 152;
const CHEEK_R = 234;
const CHEEK_L = 454;

function eyeFeatures(lm: Landmark[], e: typeof RIGHT_EYE): [number, number] {
  const a = lm[e.outer];
  const b = lm[e.inner];
  const i = lm[e.iris];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1e-9;
  // position of the iris along the eye axis (0 = outer corner, 1 = inner corner)
  const h = ((i.x - a.x) * dx + (i.y - a.y) * dy) / len2;
  // vertical position of the iris between the lids, normalized by eye width
  const up = lm[e.upper];
  const lo = lm[e.lower];
  const v = (i.y - (up.y + lo.y) / 2) / Math.sqrt(len2);
  const open = (lo.y - up.y) / Math.sqrt(len2); // eyelid opening also tracks vertical gaze
  return [h, v + 0.5 * open];
}

/** Feature vector: iris position in both eyes + head position, yaw, pitch and scale. */
export function extractEyeFeatures(lm: Landmark[]): number[] | null {
  if (!lm || lm.length < 478) return null;
  const [rh, rv] = eyeFeatures(lm, RIGHT_EYE);
  const [lh, lv] = eyeFeatures(lm, LEFT_EYE);
  const nose = lm[NOSE_TIP];
  const faceW = Math.hypot(lm[CHEEK_L].x - lm[CHEEK_R].x, lm[CHEEK_L].y - lm[CHEEK_R].y) || 1e-9;
  const faceH = Math.hypot(lm[CHIN].x - lm[FOREHEAD].x, lm[CHIN].y - lm[FOREHEAD].y) || 1e-9;
  const midX = (lm[CHEEK_L].x + lm[CHEEK_R].x) / 2;
  const midY = (lm[CHIN].y + lm[FOREHEAD].y) / 2;
  const yaw = (nose.x - midX) / faceW;
  const pitch = (nose.y - midY) / faceH;
  return [rh, rv, lh, lv, (rh + lh) / 2, (rv + lv) / 2, nose.x, nose.y, faceW, yaw, pitch];
}
