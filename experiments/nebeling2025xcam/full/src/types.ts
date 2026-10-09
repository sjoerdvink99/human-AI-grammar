// Typed representations from design.json. Names follow the design identifiers without their versions.

export type Vec3 = { x: number; y: number; z: number };

/** camera / cameras — a virtual camera with position, orientation, and settings. */
export interface VCamera {
  id: string;
  name: string;
  color: string;
  kind: 'standard' | 'mixed-reality';
  position: Vec3;
  /** radians; yaw around +Y, pitch around local X, roll around local Z */
  yaw: number;
  pitch: number;
  roll: number;
  /** vertical field of view in degrees (before zoom) */
  fov: number;
  /** optical zoom factor; effective fov = fov / zoom */
  zoom: number;
  /** metres from the camera to the focal plane */
  focusDistance: number;
  /** bokeh aperture (0 = everything sharp) */
  aperture: number;
  /** object the camera is directed at (tracked every frame), or null */
  targetId: string | null;
  targetSource: TargetSource | null;
  /** performance.now() seconds of the last target change (used by the "recent target change" rule) */
  targetChangedAt: number;
  /** 0..1 strength of the input stabilization filter */
  stabilization: number;
  /** 0..1 strength of motion smoothing (0 = immediate) */
  smoothing: number;
  locks: AxisLocks;
}

export type TargetSource = 'manual' | 'gaze' | 'gesture' | 'voice' | 'speaker' | 'activity' | 'track';

export interface AxisLocks {
  x: boolean;
  y: boolean;
  z: boolean;
  yaw: boolean;
  pitch: boolean;
  roll: boolean;
}

/** manual_controls — controller or desktop inputs that move the camera and set zoom or field of view. */
export interface ManualControls {
  source: 'keyboard' | 'mouse' | 'gizmo' | 'vr-controller' | 'slider';
  /** translation in camera-local metres (x right, y up, z forward) */
  move?: Vec3;
  /** rotation deltas in radians */
  rotate?: { yaw: number; pitch: number; roll: number };
  /** absolute pose (gizmo drag or VR grab) */
  pose?: { position: Vec3; yaw: number; pitch: number; roll: number };
  fovDelta?: number;
  zoomFactor?: number;
  fov?: number;
  zoom?: number;
}

/** Objects in scene_1. */
export interface SceneObjectInfo {
  id: string;
  name: string;
  aliases: string[];
  kind: 'prop' | 'participant' | 'player' | 'ball' | 'robot' | 'remote-operator' | 'camera-gizmo';
  dynamic: boolean;
  networked?: boolean;
}

/** object_events — movements, interactions, sounds, and events of scene objects. */
export interface ObjectEvent {
  objectId: string;
  type: 'move' | 'collision' | 'throw' | 'catch' | 'sound';
  magnitude: number;
  time: number;
}

/** voice_target — the object named in the spoken command. */
export interface VoiceTarget {
  objectId: string;
  objectName: string;
  verb: 'target' | 'focus' | 'frame' | 'release';
  score: number;
}

/** active_speaker */
export interface ActiveSpeaker {
  participantId: string;
  level: number;
}

/** hot_object */
export interface HotObject {
  objectId: string;
  heat: number;
}

/** active_camera / camera_choice */
export interface CameraSelection {
  cameraId: string;
  reason: string;
}

export type SwitchMode = 'round-robin' | 'proximity' | 'recent-target' | 'heat';

/** producer_rules — scheduling rules, shot durations, and transitions for automatic switching. */
export interface ProducerRules {
  enabled: boolean;
  mode: SwitchMode;
  minShot: number;
  maxShot: number;
  transition: 'cut' | 'fade';
  fadeDuration: number;
  candidates: string[];
}

/** object_traces */
export interface TraceFrame {
  t: number;
  objects: Record<string, [number, number, number, number, number, number, number]>; // px py pz qx qy qz qw
}

/** calibration — three matched points aligning the webcam and the virtual scene. */
export interface CalibrationPair {
  image: { u: number; v: number } | null; // normalized 0..1, origin top-left
  world: Vec3 | null;
}
