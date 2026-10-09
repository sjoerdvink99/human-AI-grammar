// Typed application state. Names follow the design's identifiers (without version suffix).

export type Vec3 = [number, number, number];
export type Pt = [number, number];

/** (sketch: artifact spatial) — a stroke on the 2D sketch pad, points in 0..1 pad coordinates. */
export interface Stroke2D {
  id: string;
  points: Pt[];
  color: string;
  width: number; // in pad pixels at 512px
  /** set once the stroke has been placed onto a canvas (sketch_2) */
  placedOn?: string;
}

/** A planar canvas inside the 3D scene. Square, `size` world units wide. */
export interface Canvas3D {
  id: string;
  name: string;
  position: Vec3;
  rotation: Vec3; // Euler XYZ radians
  size: number;
  /** created from an overlay sketch (P5) */
  overlay?: boolean;
}

/** A stroke placed on a canvas: points in canvas uv (0..1, v downwards). Part of scene. */
export interface PlacedStroke {
  id: string;
  canvasId: string;
  points: Pt[];
  color: string;
  width: number;
  hidden?: boolean;
  groupId?: string;
}

/** An image placed in the 3D scene as a textured plane. */
export interface Billboard {
  id: string;
  label: string;
  svg: string;
  position: Vec3; // centre
  rotation: Vec3;
  width: number;
  height: number;
  source: 'P6' | 'P7' | 'P8';
}

/** (scene: artifact spatial) */
export interface Scene {
  canvases: Canvas3D[];
  strokes: PlacedStroke[];
  billboards: Billboard[];
  /** sky_texture applied to the environment (scene_8) */
  sky?: string;
}

/** (camera_view: selection record) and entries of (camera_bookmarks: artifact record)* */
export interface CameraView {
  id: string;
  name: string;
  position: Vec3;
  target: Vec3;
  fov: number;
}

export type ImageKind =
  | 'text_image'
  | 'sketch_image'
  | 'view_image'
  | 'referenced_image'
  | 'semantic_image'
  | 'converted_sketch'
  | 'contour_sketch'
  | 'image_layer'
  | 'extracted_asset'
  | 'render';

/** Any (…: artifact visual) produced in the app. SVG document. */
export interface ImageAsset {
  id: string;
  kind: ImageKind;
  /** design identifier this asset realises, e.g. "text_image_2" */
  designId: string;
  title: string;
  svg: string;
  parentId?: string;
  prompt?: string;
  canvasId?: string; // sketch_image: canvas it was generated from
  cameraView?: CameraView; // view_image: the camera it was generated from
  createdAt: number;
  /** how to regenerate (generative outputs) */
  recipe?: { op: string; args: any[] };
}

/** Rectangle selection on an image in 0..1 image coordinates (region, region_2, inpaint_region). */
export interface Rect01 { x: number; y: number; w: number; h: number }
/** Rectangle in SVG viewBox coordinates (masks, bboxes). */
export interface Box { x: number; y: number; w: number; h: number }

/** (image_target | segment_target: selection spatial) — a point picked in the 3D scene. */
export interface ScenePoint {
  point: Vec3;
  normal: Vec3;
  /** camera position at pick time, so placed planes can face the viewer */
  eye: Vec3;
}

export interface TraceEvent {
  id: string;
  time: number;
  process: string; // "P1".."P19"
  step: string; // e.g. "[tool translate] -> scene_3"
  status: 'ok' | 'running' | 'error';
  detail?: string;
}
