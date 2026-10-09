// Representations of the design, named after their identifiers (without version).

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

/** sketch: a stroke drawn on a planar canvas, in canvas-local metres (origin at centre, +x right, +y up). */
export interface Stroke {
  id: string;
  points: Vec2[];
  color: string;
  width: number; // metres
}

/** One planar canvas placed in 3D space. `paint` holds projected imagery (PNG data URL). */
export interface CanvasPlane {
  id: string;
  name: string;
  position: Vec3;
  quaternion: Quat;
  width: number;
  height: number;
  strokes: Stroke[];
  paint?: string | null;
}

/** scene: the 3D scene of planar canvases, sketches and projected images (+ sky dome). */
export interface Scene {
  version: number;
  canvases: CanvasPlane[];
  sky?: { svg: string } | null;
}

/** camera_view / camera_bookmarks: a camera viewpoint record. */
export interface CameraSnapshot {
  type: 'perspective' | 'orthographic';
  position: Vec3;
  quaternion: Quat;
  fov: number;
  aspect: number;
  near: number;
  far: number;
  ortho?: { halfW: number; halfH: number };
  target?: Vec3;
}

export interface StrokeRef {
  canvasId: string;
  strokeId: string;
}

export type ImageKind =
  | 'text_image'
  | 'sketch_image'
  | 'view_image'
  | 'referenced_image'
  | 'semantic_image'
  | 'converted_sketch'
  | 'contour_sketch'
  | 'extracted_asset'
  | 'image_layer'
  | 'depth_map'
  | 'sky_texture';

/** A visual artifact (always an SVG document produced by a model or by a tool step). */
export interface GalleryImage {
  id: string;
  kind: ImageKind;
  label: string; // versioned identifier as in the design, e.g. text_image_2
  op: string; // the transformation that produced it, e.g. "model_1 generate"
  svg: string;
  width: number;
  height: number;
  parentId?: string;
  prompt?: string;
  /** camera the image was generated from (view_image, sketch_image, referenced_image) */
  camera?: CameraSnapshot;
  /** canvases whose strokes conditioned the image (sketch_image) */
  sourceCanvasIds?: string[];
  createdAt: number;
}

export interface Job {
  id: string;
  label: string;
  status: 'running' | 'done' | 'error';
  started: number;
  ended?: number;
  error?: string;
}

/** A pending "click a destination plane" interaction. */
export type PendingPick =
  | { kind: 'strokes'; strokes: StrokeRef[] } // P1 target_canvas
  | { kind: 'image'; imageId: string } // P6 image_target
  | { kind: 'segments'; imageId: string; region: Vec2[] }; // P8 segment_target

export type EditorMode = 'navigate' | 'draw' | 'select' | 'transform' | 'pick';
