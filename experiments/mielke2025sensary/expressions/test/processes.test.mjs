import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forwardKinematics, inverseKinematics, jacobian } from '../public/js/sim/kinematics.js';
import { surfaceZ } from '../public/js/sim/phantom.js';
import { matVec, transpose } from '../public/js/sim/math.js';
import { createState } from '../public/js/state.js';
import {
  translateHandToDummyProbe, translateDummyProbeToCommand, executeRobotCommand, contactForce,
} from '../public/js/p1_teleop.js';
import { translateTorquesToForce, modifyForceFilter, translateForceDeviation } from '../public/js/p2_force.js';
import {
  computeHomography, applyHomography, detectScreenMarkers, translateVisualAnchor, MARKERS, HEAD_LOCKED,
} from '../public/js/p3_anchor.js';
import { arrowGeometry } from '../public/js/p5_arrow.js';
import { translateVibrationPattern, translateDriveSignal } from '../public/js/p6_vibration.js';
import { evaluateForceLimit, executeRetract } from '../public/js/p7_safety.js';
import { renderUltrasound, US } from '../public/js/ultrasound.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const noNoise = () => 0.5;

test('IK and FK agree across the workspace', () => {
  for (const tip of [{ x: 0, z: 0.1, theta: 0 }, { x: -0.12, z: 0.06, theta: 0.3 }, { x: 0.12, z: 0.15, theta: -0.4 }]) {
    const got = forwardKinematics(inverseKinematics(tip)).tip;
    close(got.x, tip.x); close(got.z, tip.z); close(got.theta, tip.theta);
  }
});

test('P1 tool_1: hand motion is scaled by control mode; clutch freezes the dummy probe', () => {
  const d = { x: 0, z: 0.1, theta: 0 };
  const hand = { dx: 0.01, dz: -0.02, dtheta: 0.1 };
  const coarse = translateHandToDummyProbe(d, hand, 'coarse');
  const fine = translateHandToDummyProbe(d, hand, 'fine');
  const clutch = translateHandToDummyProbe(d, hand, 'clutch');
  close(coarse.x, 0.01); close(fine.x, 0.003); assert.deepEqual(clutch, d);
  const cmd = translateDummyProbeToCommand(coarse, 'coarse', 7, 1.23456);
  assert.equal(cmd.seq, 7); assert.equal(cmd.mode, 'coarse'); close(cmd.target.z, 0.08); assert.equal(cmd.t, 1.235);
});

test('P1 tool_3 execute + P2: pressing into the skin produces torques that translate back to the contact force', () => {
  const s = createState();
  const z = surfaceZ(0) - 0.02;
  const cmd = translateDummyProbeToCommand({ x: 0, z, theta: 0 }, 'coarse', 0, 0);
  let pose = s.robot_pose, out;
  for (let i = 0; i < 300; i++) {
    out = executeRobotCommand(pose, cmd, 1 / 60, s.safety, noNoise);
    pose = out.robot_pose;
  }
  // exact (noise-free) torques for the same pose
  const c = contactForce(pose.tip);
  const tau = matVec(transpose(jacobian(pose.q)), [c.fx, c.fz, 0]);
  const f = translateTorquesToForce(tau, pose.q, pose.tip.theta);
  close(f.axial, c.fz, 1e-6); // theta = 0: axial = component along +z
  assert.ok(c.magnitude > 8 && c.magnitude < 12, `force ${c.magnitude}`);
  // the noisy estimate is still close
  const noisy = translateTorquesToForce(out.joint_torques, pose.q, pose.tip.theta);
  assert.ok(Math.abs(noisy.axial - c.fz) < 2);
});

test('P2 tool_2: filter converges and deviation is force − target', () => {
  let f = 0;
  for (let i = 0; i < 200; i++) f = modifyForceFilter(f, 10, 1 / 60);
  close(f, 10, 1e-3);
  assert.equal(translateForceDeviation(12, 10), 2);
});

test('P3: homography recovers known points and anchor follows placement', () => {
  const dst = [{ x: 10, y: 20 }, { x: 300, y: 30 }, { x: 290, y: 250 }, { x: 5, y: 240 }];
  const H = computeHomography(MARKERS, dst);
  MARKERS.forEach((m, i) => { const p = applyHomography(H, m); close(p.x, dst[i].x, 1e-6); close(p.y, dst[i].y, 1e-6); });
  const s = createState();
  const head = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  const markers = detectScreenMarkers(head, () => 0.5);
  assert.equal(markers.length, 4);
  const onProbe = translateVisualAnchor(s.robot_pose, markers, head, 'probe');
  const onImage = translateVisualAnchor(s.robot_pose, markers, head, 'image');
  const locked = translateVisualAnchor(s.robot_pose, markers, head, 'head');
  assert.ok(onProbe.tracked && onImage.tracked);
  assert.ok(onImage.x > onProbe.x);
  close(onImage.scale, 1, 0.05);
  assert.equal(locked.x, HEAD_LOCKED.x);
  // turning the head moves screen-anchored feedback but not head-locked feedback
  const turned = { ...head, yaw: 0.1 };
  const m2 = detectScreenMarkers(turned, () => 0.5);
  assert.ok(translateVisualAnchor(s.robot_pose, m2, turned, 'image').x < onImage.x - 50);
  assert.equal(translateVisualAnchor(s.robot_pose, m2, turned, 'head').x, HEAD_LOCKED.x);
  // markers out of view → untracked fallback
  const away = { ...head, yaw: 0.6 };
  const lost = translateVisualAnchor(s.robot_pose, detectScreenMarkers(away), away, 'probe');
  assert.equal(lost.tracked, false);
});

test('P5: arrow says press when too low, ease off when too high, hold in band', () => {
  const anchor = { x: 100, y: 100, scale: 1, axis: { x: 0, y: 1 }, placement: 'head', tracked: true };
  assert.equal(arrowGeometry(-5, anchor, 1.5).kind, 'press');
  assert.equal(arrowGeometry(5, anchor, 1.5).kind, 'ease');
  assert.equal(arrowGeometry(0.5, anchor, 1.5).kind, 'hold');
  const press = arrowGeometry(-5, anchor, 1.5);
  assert.ok(press.to.y > press.from.y); // points down the probe axis
});

test('P6: vibration encoding and drive signal', () => {
  assert.equal(translateVibrationPattern(10, 0.5, 1.5).kind, 'none');
  assert.equal(translateVibrationPattern(0, -10, 1.5).kind, 'none'); // no contact
  const low = translateVibrationPattern(5, -5, 1.5);
  const lower = translateVibrationPattern(2, -8, 1.5);
  assert.equal(low.kind, 'pulse'); assert.ok(lower.pulseHz > low.pulseHz);
  const high = translateVibrationPattern(15, 5, 1.5);
  assert.equal(high.kind, 'continuous'); assert.equal(high.carrierHz, 250);
  const drive = translateDriveSignal(low, 0.01);
  assert.equal(drive.gain, low.amplitude);
  assert.equal(translateDriveSignal(low, 0.5 / low.pulseHz + 0.001).gain, 0);
});

test('P7: exceeding the max force retracts the probe and latches until the operator lifts', () => {
  const s = createState();
  assert.equal(evaluateForceLimit(20, 25), 'ok');
  assert.equal(evaluateForceLimit(30, 25), 'exceeded');
  const pose = s.robot_pose;
  assert.equal(executeRetract('ok', pose, s.safety), pose);
  const pose2 = executeRetract('exceeded', pose, s.safety);
  close(pose2.tip.z, pose.tip.z + 0.02, 1e-6);
  assert.ok(s.safety.latched);
  // deep command is held at the ceiling
  const deep = translateDummyProbeToCommand({ x: 0, z: 0.02, theta: 0 }, 'coarse', 0, 0);
  let p = pose2;
  for (let i = 0; i < 120; i++) p = executeRobotCommand(p, deep, 1 / 60, s.safety).robot_pose;
  assert.ok(p.tip.z >= s.safety.ceilingZ - 1e-9);
  // lifting releases
  const lifted = translateDummyProbeToCommand({ x: 0, z: 0.2, theta: 0 }, 'coarse', 0, 0);
  executeRobotCommand(p, lifted, 1 / 60, s.safety);
  assert.equal(s.safety.latched, false);
});

test('ultrasound image is dark without contact and bright with contact', () => {
  const img = { data: new Uint8ClampedArray(US.cols * US.rows * 4), width: US.cols, height: US.rows };
  const mean = () => { let s = 0; for (let i = 0; i < img.data.length; i += 4) s += img.data[i]; return s / (img.data.length / 4); };
  renderUltrasound({ x: 0, z: 0.12, theta: 0 }, 0, img, 0);
  const off = mean();
  renderUltrasound({ x: 0, z: surfaceZ(0) - 0.01, theta: 0 }, 10, img, 0);
  const on = mean();
  assert.ok(on > off * 3, `on ${on} off ${off}`);
});
