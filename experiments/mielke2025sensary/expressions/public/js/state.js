// @ts-check
/**
 * Application state: one field per representation in design.json,
 * named after the identifier without its version suffix.
 */
import { inverseKinematics, forwardKinematics } from './sim/kinematics.js';

/** @typedef {import('./sim/kinematics.js').TipPose} TipPose */
/** @typedef {{tip: TipPose, q: number[]}} RobotPose */
/** @typedef {'coarse'|'fine'|'clutch'} ControlMode */
/** @typedef {'probe'|'image'|'head'} Placement */
/** @typedef {{dx:number, dz:number, dtheta:number}} HandMotion */
/** @typedef {{seq:number, t:number, target:TipPose, mode:ControlMode, stiffness:number}} RobotCommand */
/** @typedef {{x:number, y:number, z:number, yaw:number, pitch:number}} HeadPose */
/** @typedef {{id:number, x:number, y:number}} Marker */
/** @typedef {{x:number, y:number, scale:number, axis:{x:number,y:number}, placement:Placement, tracked:boolean}} VisualAnchor */
/** @typedef {{kind:'none'|'pulse'|'continuous', carrierHz:number, pulseHz:number, amplitude:number}} VibrationPattern */
/** @typedef {{fx:number, fz:number, m:number, axial:number}} ForceEstimate */

/** @param {TipPose} tip @returns {RobotPose} */
export function makeRobotPose(tip) {
  const q = inverseKinematics(tip);
  return { tip: forwardKinematics(q).tip, q };
}

export function createState() {
  const startTip = { x: 0, z: 0.12, theta: 0 };
  return {
    // ---- process 1 ----
    /** @type {RobotPose} robot_pose_1 (replaced by robot_pose_2 after a safety retract) */
    robot_pose: makeRobotPose(startTip),
    /** @type {ImageData|null} ultrasound_image_1 */
    ultrasound_image: /** @type {ImageData|null} */ (null),
    /** @type {number[]} joint_torques_1, N·m */
    joint_torques: [0, 0, 0],
    /** @type {HandMotion} hand_motion_1: accumulated since the last control tick */
    hand_motion: { dx: 0, dz: 0, dtheta: 0 },
    /** @type {ControlMode} control_mode_1 */
    control_mode: /** @type {ControlMode} */ ('coarse'),
    /** @type {TipPose} dummy_probe_pose_1, operator frame */
    dummy_probe_pose: { x: 0, z: 0.12, theta: 0 },
    /** @type {RobotCommand|null} robot_command_1 */
    robot_command: /** @type {RobotCommand|null} */ (null),

    // ---- process 2 ----
    /** target_force_1, N */
    target_force: 10,
    /** @type {ForceEstimate} force_1: raw estimate from joint torques */
    force_raw: { fx: 0, fz: 0, m: 0, axial: 0 },
    /** force_2: low-pass filtered axial force, N */
    force: 0,
    /** force_deviation_1, N (force_2 − target_force) */
    force_deviation: 0,

    // ---- process 3 ----
    /** @type {Marker[]} screen_markers_1 as detected in the headset view */
    screen_markers: /** @type {Marker[]} */ ([]),
    /** @type {HeadPose} head_pose_1 */
    head_pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 },
    /** @type {Placement} placement_1 */
    placement: /** @type {Placement} */ ('probe'),
    /** @type {VisualAnchor|null} visual_anchor_1 */
    visual_anchor: /** @type {VisualAnchor|null} */ (null),

    // ---- process 6 ----
    /** @type {VibrationPattern} vibration_pattern_1 */
    vibration_pattern: /** @type {VibrationPattern} */ ({ kind: 'none', carrierHz: 0, pulseHz: 0, amplitude: 0 }),
    /** drive_signal_1: current envelope gain and carrier, mirrored into WebAudio */
    drive_signal: { gain: 0, carrierHz: 0 },
    /** wrist_vibration_1: actuator output amplitude 0..1 */
    wrist_vibration: 0,

    // ---- process 7 ----
    /** max_force_1, N */
    max_force: 25,
    /** @type {'ok'|'exceeded'} force_limit_check_1 */
    force_limit_check: /** @type {'ok'|'exceeded'} */ ('ok'),
    /** Retract latch set by executeRetract: robot may not go below ceilingZ until the operator lifts. */
    safety: { latched: false, ceilingZ: 0, retracts: 0 },

    // ---- feedback channel switches (which of processes 4/5/6 run) ----
    feedback: { bar: true, arrow: true, vibration: true },
    /** Tolerance band around the target force, N */
    tolerance: 1.5,
    time: 0,
  };
}

/** @typedef {ReturnType<typeof createState>} AppState */
