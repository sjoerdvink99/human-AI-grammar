// Typed representations of the design. Names follow the design identifiers without versions.
import type { Quat, Vec3 } from './math';

/** robot_pose / dummy_probe_pose — probe tip pose in the robot base frame (mm, quaternion). */
export interface Pose { position: Vec3; orientation: Quat }

/** joint_torques — one value per joint (Nm). */
export type JointTorques = number[];

/** hand_motion — tracked hand movement since the last sample, in the operator's hand frame. */
export interface HandMotion {
  /** translation in robot-frame mm (already resolved from the operator's viewpoint) */
  dx: number; dy: number; dz: number;
  /** rotation increments in radians about robot-frame x, y and the probe's own axis */
  drx: number; dry: number; drz: number;
  t: number;
}

/** control_mode — chosen with the foot pedals. */
export type ControlMode = 'idle' | 'translate' | 'rotate';
export const CONTROL_MODES: ControlMode[] = ['idle', 'translate', 'rotate'];

/** robot_command — a motion command sent to the robot. */
export interface RobotCommand {
  seq: number;
  target: Pose;
  maxLinVel: number; // mm/s
  maxAngVel: number; // rad/s
  t: number;
}

/** placement — where the force display appears. */
export type Placement = 'screen' | 'probe' | 'head';
export const PLACEMENTS: Placement[] = ['screen', 'probe', 'head'];

/** visual_anchor — computed pose of the force display in world (scene) coordinates, metres. */
export interface VisualAnchor {
  placement: Placement;
  position: Vec3;
  orientation: Quat;
  /** false when the placement's tracking source is unavailable (e.g. markers out of view) */
  tracked: boolean;
}

/** vibration_pattern — pulse pattern encoding too little or too much force. */
export interface VibrationPattern {
  kind: 'none' | 'double' | 'single';
  pulseMs: number;
  /** gap between the two pulses of a double pulse */
  gapMs: number;
  /** pause after each pulse group; shorter = larger deviation */
  pauseMs: number;
  deviation: number;
}

/** force_limit_check */
export type ForceLimitCheck = 'ok' | 'exceeded';

export type RobotStatus = 'ready' | 'moving' | 'retracting' | 'stopped';

export interface FeedbackConfig {
  target_force: number;
  max_force: number;
  vibrotactile_enabled: boolean;
}

/** Messages AR app → robot / PC. */
export type ClientMessage =
  | { type: 'robot_command'; command: RobotCommand }
  | { type: 'config'; config: Partial<FeedbackConfig> };

/** Messages robot / PC → AR app. */
export interface StateMessage {
  type: 'state';
  t: number;
  robot_pose: Pose;
  joint_torques: JointTorques;
  force_1: number;
  force_2: number;
  force_deviation: number;
  target_force: number;
  max_force: number;
  vibrotactile_enabled: boolean;
  vibration_pattern: VibrationPattern | null;
  force_limit_check: ForceLimitCheck;
  robot_status: RobotStatus;
  /** contact force vector on the probe (robot frame, N) — used by the ultrasound simulator for coupling */
  in_contact: boolean;
  last_command_seq: number;
  stop_count: number;
}
