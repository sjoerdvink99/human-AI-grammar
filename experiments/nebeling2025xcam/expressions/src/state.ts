// Typed representations shared by all processes (named after design identifiers without version).

export type Vec3 = [number, number, number];

/** camera: artifact record — one virtual camera. */
export interface CameraRecord {
  position: Vec3;
  target: Vec3;
  /** vertical field of view in degrees */
  fov: number;
  /** roll in degrees */
  roll: number;
}

export interface CameraVersion {
  version: number; // camera_<version>
  process: string; // which process produced it
  record: CameraRecord;
  time: number;
}

export const INITIAL_CAMERA: CameraRecord = {
  position: [0, 2.2, 9],
  target: [0, 1, 0],
  fov: 50,
  roll: 0,
};

export function cloneCamera(c: CameraRecord): CameraRecord {
  return { position: [...c.position], target: [...c.target], fov: c.fov, roll: c.roll };
}

type Listener = () => void;

/**
 * The single shared camera (camera_1 … camera_7 in the design are versions of it).
 * `live` is what is rendered; `commit` stores a version so earlier versions can be compared/reverted.
 */
export class CameraStore {
  live: CameraRecord = cloneCamera(INITIAL_CAMERA);
  history: CameraVersion[] = [{ version: 1, process: 'initial', record: cloneCamera(INITIAL_CAMERA), time: Date.now() }];
  private listeners: Listener[] = [];

  onChange(l: Listener) {
    this.listeners.push(l);
  }
  set(c: CameraRecord) {
    this.live = cloneCamera(c);
  }
  commit(process: string, c: CameraRecord = this.live) {
    this.live = cloneCamera(c);
    const version = this.history[this.history.length - 1].version + 1;
    this.history.push({ version, process, record: cloneCamera(c), time: Date.now() });
    if (this.history.length > 60) this.history.splice(1, 1); // keep camera_1 forever
    this.listeners.forEach((l) => l());
  }
  revert(version: number) {
    const v = this.history.find((h) => h.version === version);
    if (v) this.commit(`revert to camera_${version}`, v.record);
  }
}
