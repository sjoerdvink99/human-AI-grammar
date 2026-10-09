// @ts-check
/**
 * Process 1 — teleoperation loop.
 *  (robot_pose_1 + ultrasound_image_1 + joint_torques_1)
 *  -> [human specify]   hand pad / keys + mode buttons (main.js)
 *  -> (hand_motion_1 + control_mode_1)
 *  -> [tool_1 translate] translateHandToDummyProbe
 *  -> (dummy_probe_pose_1)
 *  -> [tool_1 translate] translateDummyProbeToCommand
 *  -> (robot_command_1)
 *  -> [tool_3 execute]   executeRobotCommand (+ renderUltrasound)
 *  -> back to (robot_pose_1 + ultrasound_image_1 + joint_torques_1)
 */
import { forwardKinematics, inverseKinematics, jacobian } from './sim/kinematics.js';
import { surfaceZ, surfaceNormal, TISSUE_STIFFNESS } from './sim/phantom.js';
import { clamp, gaussian, matVec, transpose } from './sim/math.js';

/** @typedef {import('./state.js').TipPose} TipPose */
/** @typedef {import('./state.js').HandMotion} HandMotion */
/** @typedef {import('./state.js').ControlMode} ControlMode */
/** @typedef {import('./state.js').RobotCommand} RobotCommand */
/** @typedef {import('./state.js').RobotPose} RobotPose */

export const MODE_SCALE = { coarse: 1, fine: 0.3, clutch: 0 };
export const OPERATOR_WORKSPACE = { xMin: -0.16, xMax: 0.16, zMin: 0.0, zMax: 0.2, thetaMax: (35 * Math.PI) / 180 };
export const ROBOT_WORKSPACE = { xMin: -0.15, xMax: 0.14, zMin: 0.02, zMax: 0.2, thetaMax: (35 * Math.PI) / 180 };
/** Registration of the operator frame in the robot frame (pure offset). */
export const REGISTRATION = { dx: 0, dz: 0 };
export const ROBOT_STIFFNESS = { coarse: 1500, fine: 1500, clutch: 1500 }; // N/m
export const TORQUE_NOISE = 0.15; // N·m (1σ)

/**
 * [tool_1 translate] hand_motion_1 + control_mode_1 -> dummy_probe_pose_1
 * @param {TipPose} dummy current dummy probe pose (operator frame)
 * @param {HandMotion} hand accumulated hand motion since the last tick
 * @param {ControlMode} mode
 * @returns {TipPose}
 */
export function translateHandToDummyProbe(dummy, hand, mode) {
  const s = MODE_SCALE[mode];
  const W = OPERATOR_WORKSPACE;
  return {
    x: clamp(dummy.x + s * hand.dx, W.xMin, W.xMax),
    z: clamp(dummy.z + s * hand.dz, W.zMin, W.zMax),
    theta: clamp(dummy.theta + s * hand.dtheta, -W.thetaMax, W.thetaMax),
  };
}

/**
 * [tool_1 translate] dummy_probe_pose_1 -> robot_command_1
 * @param {TipPose} dummy
 * @param {ControlMode} mode
 * @param {number} seq
 * @param {number} t seconds
 * @returns {RobotCommand}
 */
export function translateDummyProbeToCommand(dummy, mode, seq, t) {
  const W = ROBOT_WORKSPACE;
  return {
    seq,
    t: Math.round(t * 1000) / 1000,
    target: {
      x: clamp(dummy.x + REGISTRATION.dx, W.xMin, W.xMax),
      z: clamp(dummy.z + REGISTRATION.dz, W.zMin, W.zMax),
      theta: clamp(dummy.theta, -W.thetaMax, W.thetaMax),
    },
    mode,
    stiffness: ROBOT_STIFFNESS[mode],
  };
}

/**
 * Contact between probe tip and skin: penetration and the force the tissue
 * exerts on the probe.
 * @param {TipPose} tip
 */
export function contactForce(tip) {
  const d = Math.max(0, surfaceZ(tip.x) - tip.z);
  const n = surfaceNormal(tip.x);
  const F = TISSUE_STIFFNESS * d * n.z;
  return { penetration: d, normal: n, magnitude: F, fx: F * n.x, fz: F * n.z };
}

/**
 * [tool_3 execute] robot_command_1 -> robot_pose_1 + joint_torques_1
 * Impedance-controlled robot: the tip moves toward the equilibrium between the
 * robot's commanded spring and the tissue spring. Joint torques are the
 * external torques τ = Jᵀ w plus sensor noise.
 * @param {RobotPose} pose
 * @param {RobotCommand} cmd
 * @param {number} dt seconds
 * @param {{latched:boolean, ceilingZ:number}} safety retract latch from process 7 (mutated: released when the operator lifts)
 * @param {() => number} [rand]
 * @returns {{robot_pose: RobotPose, joint_torques: number[], trueForce: number}}
 */
export function executeRobotCommand(pose, cmd, dt, safety, rand = Math.random) {
  const tgt = cmd.target;
  const k = TISSUE_STIFFNESS, Kr = cmd.stiffness;
  const zs = surfaceZ(tgt.x);
  let zEq = tgt.z;
  if (zs > tgt.z) zEq = zs - ((zs - tgt.z) * Kr) / (Kr + k);
  if (safety.latched) {
    if (tgt.z >= safety.ceilingZ) safety.latched = false;
    else zEq = Math.max(zEq, safety.ceilingZ);
  }
  const alpha = 1 - Math.exp(-dt / 0.08);
  const vMax = 0.4 * dt;
  const step = (/** @type {number} */ a, /** @type {number} */ b) => a + clamp((b - a) * alpha, -vMax, vMax);
  const tip = {
    x: step(pose.tip.x, tgt.x),
    z: step(pose.tip.z, zEq),
    theta: pose.tip.theta + clamp((tgt.theta - pose.tip.theta) * alpha, -2 * dt, 2 * dt),
  };
  const q = inverseKinematics(tip);
  const reached = forwardKinematics(q).tip;
  const c = contactForce(reached);
  const tau = matVec(transpose(jacobian(q)), [c.fx, c.fz, 0]).map((t) => t + TORQUE_NOISE * gaussian(rand));
  return { robot_pose: { tip: reached, q }, joint_torques: tau, trueForce: c.magnitude };
}
