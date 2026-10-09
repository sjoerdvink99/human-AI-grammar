// Typed application state. Every key is named after its design identifier (r1 … r21) without its version.
// See PLAN.md for the mapping of identifiers to meanings.

/** r1: artifact spatial — robot pose in world metres / radians. */
export interface R1Pose {
  x: number;
  y: number;
  heading: number;
}

/** r3: artifact numeric — one raw sensor reading (ADC counts) stamped with time and pose. */
export interface R3RawReading {
  t: number;
  x: number;
  y: number;
  raw: number;
}

/** r4: instruction spatial — target point specified by the operator. */
export interface R4Target {
  x: number;
  y: number;
}

/** r5: instruction categorical — motion mode. */
export const R5_MODES = ['direct', 'planned', 'survey'] as const;
export type R5Mode = (typeof R5_MODES)[number];

/** r6: artifact spatial — planned path as a polyline of waypoints. */
export type R6Path = R4Target[];

/** r7: instruction record — command sent to the robot. */
export interface R7Command {
  id: number;
  type: 'follow_path';
  mode: R5Mode;
  waypoints: R4Target[];
  speed: number; // m/s
}

/** r8: instruction numeric — sensor processing parameters. */
export interface R8Params {
  gain: number; // ppm per count
  offset: number; // counts subtracted before gain
  smoothingWindow: number; // samples (odd/any >=1)
  outlierZ: number; // reject samples more than z robust-std from local median
}

/** r9: artifact numeric — calibrated (r9_1) or filtered (r9_2) samples in ppm. */
export interface R9Sample {
  t: number;
  x: number;
  y: number;
  value: number;
}

/** r10: artifact numeric — interpolated field grid plus summary statistics. */
export interface R10Field {
  cols: number;
  rows: number;
  cellSize: number; // metres
  values: Float32Array; // NaN where no data nearby
  min: number;
  max: number;
  mean: number;
  peak: { x: number; y: number; value: number } | null;
}

/** r12: artifact spatial — registration of the base map: the world rectangle it covers. */
export interface R12Registration {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** r13: instruction categorical — view orientation. */
export const R13_ORIENTATIONS = ['north-up', 'heading-up'] as const;
export type R13Orientation = (typeof R13_ORIENTATIONS)[number];

/** r14: artifact spatial — viewport transform world → screen: screen = R(rotation)·(world − center)·scale + screenCenter, y flipped. */
export interface R14Viewport {
  scale: number; // px per metre
  rotation: number; // radians applied to world before projection
  centerX: number; // world point at the screen centre
  centerY: number;
  width: number;
  height: number;
}

/** r17: instruction record — sonification mapping for the current value. */
export interface R17Sonification {
  level: number; // 0..1 normalised against r10 range
  frequency: number; // Hz
  pulseRate: number; // pulses per second
  gain: number; // 0..1
}

/** r18: instruction audio — the synthesized pulse train actually emitted. */
export interface R18Audio {
  frequency: number;
  pulseMs: number;
  gapMs: number;
  gain: number;
}

/** r19: artifact haptic — vibration pattern (ms on/off) executed on the actuator. */
export type R19Haptic = number[];

/** r20: instruction numeric — safety threshold in ppm. */
export type R20Threshold = number;

/** r21: evaluation categorical. */
export type R21Safety = 'safe' | 'caution' | 'danger';
