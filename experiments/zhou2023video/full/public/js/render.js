// tool_3 compose: augmented reality rendering. It draws the virtual character (virtual_motion
// at ar_placement), the joint_highlights and optional analysis layers over the patient video,
// in sync with the video's playback time.

import { BONES, JOINTS } from '/shared/cmas.js';
import { poseAt } from '/shared/animations.js';
import { toVideo, interpolateFrames } from '/shared/ar.js';

const COLORS = {
  character: '#18a999', characterEdge: '#0b6e63', highlight: '#ff7a1a',
  pose: '#ffd23f', mask: 'rgba(80,160,255,0.9)', surface: 'rgba(255,255,255,0.75)',
};

const JOINT_LABEL = {
  head: 'head / neck', l_shoulder: 'L shoulder', r_shoulder: 'R shoulder', l_elbow: 'L elbow', r_elbow: 'R elbow',
  l_hip: 'L hip', r_hip: 'R hip', l_knee: 'L knee', r_knee: 'R knee',
};
export const jointLabel = (j) => JOINT_LABEL[j] || j;

function lerpPose(frames, t) {
  if (!frames?.length) return null;
  if (t <= frames[0].t) return frames[0].joints;
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (t <= b.t) {
      const u = (t - a.t) / (b.t - a.t || 1);
      const out = {};
      for (const j of JOINTS) {
        if (a.joints[j] && b.joints[j]) {
          out[j] = [a.joints[j][0] + (b.joints[j][0] - a.joints[j][0]) * u, a.joints[j][1] + (b.joints[j][1] - a.joints[j][1]) * u, Math.min(a.joints[j][2], b.joints[j][2])];
        }
      }
      return out;
    }
  }
  return frames[frames.length - 1].joints;
}

function poly(ctx, pts, W, H) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H)));
  ctx.closePath();
}

function drawProps(ctx, clip, placement, W, H) {
  const P = (x, y) => { const [vx, vy] = toVideo(placement, [x, y]); return [vx * W, vy * H]; };
  const rect = (x0, y0, x1, y1) => {
    const pts = [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];
    ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
  };
  ctx.save();
  ctx.fillStyle = 'rgba(24,169,153,0.18)';
  ctx.strokeStyle = 'rgba(11,110,99,0.8)';
  ctx.lineWidth = 2;
  for (const p of clip.props) {
    if (p === 'mat') { rect(-0.58, 0, 0.62, -0.02); ctx.fill(); ctx.stroke(); }
    if (p === 'chair') { rect(-0.18, 0.25, 0.1, 0.28); ctx.fill(); ctx.stroke(); rect(-0.2, 0.25, -0.17, 0.62); ctx.fill(); ctx.stroke(); rect(-0.18, 0, -0.16, 0.25); ctx.fill(); rect(0.08, 0, 0.1, 0.25); ctx.fill(); }
    if (p === 'stool') { rect(0.1, 0, 0.36, 0.15); ctx.fill(); ctx.stroke(); }
    if (p === 'object') { const [x, y] = P(0.24, 0.03); ctx.beginPath(); ctx.arc(x, y, 0.02 * placement.scale * H, 0, 7); ctx.fill(); ctx.stroke(); }
    if (p === 'target') { const [x, y] = P(0.4, 0.44); ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.arc(x, y, 0.035 * placement.scale * H, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
  }
  ctx.restore();
}

function drawCharacter(ctx, pose, placement, W, H) {
  const P = {};
  for (const j of JOINTS) { const [x, y] = toVideo(placement, pose[j]); P[j] = [x * W, y * H]; }
  const unit = placement.scale * H; // pixels per character unit
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // torso
  ctx.fillStyle = 'rgba(24,169,153,0.75)';
  ctx.strokeStyle = COLORS.characterEdge;
  ctx.lineWidth = Math.max(1.5, unit * 0.008);
  ctx.beginPath();
  ctx.moveTo(...P.l_shoulder); ctx.lineTo(...P.r_shoulder); ctx.lineTo(...P.r_hip); ctx.lineTo(...P.l_hip); ctx.closePath();
  ctx.fill(); ctx.stroke();
  // limbs as capsules: outline then fill
  for (const [w, color] of [[0.075, COLORS.characterEdge], [0.06, COLORS.character]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(3, unit * w);
    for (const [a, b] of BONES) { ctx.beginPath(); ctx.moveTo(...P[a]); ctx.lineTo(...P[b]); ctx.stroke(); }
    const neckBase = [(P.l_shoulder[0] + P.r_shoulder[0]) / 2, (P.l_shoulder[1] + P.r_shoulder[1]) / 2];
    ctx.beginPath(); ctx.moveTo(...neckBase); ctx.lineTo(...P.head); ctx.stroke();
  }
  ctx.fillStyle = COLORS.character;
  ctx.strokeStyle = COLORS.characterEdge;
  ctx.lineWidth = Math.max(1.5, unit * 0.008);
  ctx.beginPath(); ctx.arc(...P.head, unit * 0.065, 0, 7); ctx.fill(); ctx.stroke();
  ctx.restore();
  return P;
}

function drawPatientPose(ctx, joints, W, H) {
  ctx.save();
  ctx.strokeStyle = COLORS.pose;
  ctx.fillStyle = COLORS.pose;
  ctx.lineWidth = 2;
  for (const [a, b] of BONES) {
    if (joints[a] && joints[b] && joints[a][2] >= 0.3 && joints[b][2] >= 0.3) {
      ctx.beginPath(); ctx.moveTo(joints[a][0] * W, joints[a][1] * H); ctx.lineTo(joints[b][0] * W, joints[b][1] * H); ctx.stroke();
    }
  }
  for (const j of JOINTS) if (joints[j]) { ctx.beginPath(); ctx.arc(joints[j][0] * W, joints[j][1] * H, 3, 0, 7); ctx.fill(); }
  ctx.restore();
}

function ring(ctx, x, y, r, pulse) {
  ctx.beginPath(); ctx.arc(x, y, r * (1 + 0.15 * pulse), 0, 7); ctx.stroke();
}

/**
 * Draw one augmented frame. `state` is the run state; `layers` toggles optional overlays.
 */
export function renderAugmented(ctx, { W, H, t, duration, state, layers, now = performance.now() }) {
  ctx.clearRect(0, 0, W, H);
  const { virtual_motion: clip, ar_placement: placement } = state;
  if (layers.surfaces && state.scene_surfaces) {
    ctx.save(); ctx.strokeStyle = COLORS.surface; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5; ctx.font = '12px system-ui'; ctx.fillStyle = COLORS.surface;
    for (const s of state.scene_surfaces.surfaces) { poly(ctx, s.polygon, W, H); ctx.stroke(); ctx.fillText(s.label, s.polygon[0][0] * W + 4, s.polygon[0][1] * H + 14); }
    ctx.restore();
  }
  if (layers.heatmap && state.feature_heatmap) {
    const regions = interpolateFrames(state.feature_heatmap.frames, t, 'regions') || [];
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const r of regions) {
      const g = ctx.createRadialGradient(r.x * W, r.y * H, 0, r.x * W, r.y * H, r.r * H);
      g.addColorStop(0, `rgba(255,40,40,${0.55 * r.weight})`); g.addColorStop(1, 'rgba(255,40,40,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(r.x * W, r.y * H, r.r * H, 0, 7); ctx.fill();
    }
    ctx.restore();
  }
  if (layers.mask && state.patient_mask) {
    const p = interpolateFrames(state.patient_mask.frames, t, 'polygon');
    if (p) { ctx.save(); ctx.strokeStyle = COLORS.mask; ctx.fillStyle = 'rgba(80,160,255,0.12)'; ctx.lineWidth = 2; poly(ctx, p, W, H); ctx.fill(); ctx.stroke(); ctx.restore(); }
  }
  const patientJoints = state.patient_pose ? lerpPose(state.patient_pose.frames, t) : null;
  if (layers.pose && patientJoints) drawPatientPose(ctx, patientJoints, W, H);

  let charPts = null;
  if (layers.character && clip && placement) {
    drawProps(ctx, clip, placement, W, H);
    charPts = drawCharacter(ctx, poseAt(clip, t / (duration || 1)), placement, W, H);
  }

  if (layers.highlights && state.joint_highlights) {
    const list = interpolateFrames(state.joint_highlights.frames, t, 'joints') || [];
    const pulse = (Math.sin(now / 180) + 1) / 2;
    ctx.save();
    ctx.strokeStyle = COLORS.highlight; ctx.fillStyle = COLORS.highlight; ctx.lineWidth = 3;
    ctx.font = 'bold 13px system-ui';
    for (const h of list) {
      const pj = patientJoints?.[h.joint];
      if (pj) {
        ring(ctx, pj[0] * W, pj[1] * H, 14, pulse);
        ctx.fillText(`${jointLabel(h.joint)} Δ${h.diff}°`, pj[0] * W + 18, pj[1] * H - 8);
      }
      const cj = charPts?.[h.joint];
      if (cj) {
        ring(ctx, cj[0], cj[1], 12, pulse);
        if (pj) { ctx.setLineDash([3, 5]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(pj[0] * W, pj[1] * H); ctx.lineTo(...cj); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 3; }
      }
    }
    ctx.restore();
  }
}
