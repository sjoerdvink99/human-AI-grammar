// Typed application state named after the design's identifiers (see PLAN.md / README.md).

export type Vec3 = [number, number, number];
export type ObjKind = 'box' | 'sphere' | 'cylinder' | 'billboard';

/** One primitive of the scene. position = centre of the base (y = bottom). size = [width, height, depth]. */
export interface SceneObject {
  id: string;
  name: string;
  kind: ObjKind;
  position: Vec3;
  size: Vec3;
  rotationY: number; // degrees
  color: string; // #rrggbb
  texture?: string; // SVG document applied as a texture
}

/** r1 — the scene (artifact spatial). */
export interface Scene {
  objects: SceneObject[];
}

/** r2 — the camera (artifact spatial). Angles in degrees. */
export interface Camera {
  azimuth: number;
  elevation: number;
  distance: number;
  target: Vec3;
  fov: number;
}

/** Axis-aligned rectangle in image / view coordinates. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point2 {
  x: number;
  y: number;
}

/** r15 — sketch strokes in view coordinates (artifact spatial). */
export type Stroke = Point2[];

/** r34 — a text label pinned to a region of the view (label spatial). */
export interface SpatialLabel {
  id: string;
  text: string;
  rect: Rect;
}

/** r23 — one segment of an image (artifact spatial). */
export interface Segment {
  label: string;
  elementIds: string[];
  bbox: Rect;
}

/** r21 — one decomposed object footprint in world space. */
export interface ObjectFootprint {
  objectId: string;
  name: string;
  corners: Vec3[];
}

/** r22 — one object's projected region in the generated image's coordinates. */
export interface ProjectedObject {
  objectId: string;
  name: string;
  bbox: Rect;
  depth: number;
}

/** r24 — a match between a scene object and an image segment. */
export interface SegmentMatch {
  objectId: string;
  segment: Segment;
  score: number;
}

/** r41 — a camera keyframe record. */
export interface Keyframe {
  azimuth: number;
  elevation: number;
  distance: number;
  frames: number; // frames to reach the next keyframe
}

/** Any visual artifact. All images are SVG documents. */
export interface ImageDoc {
  id: string;
  rep: string; // design identifier with version, e.g. "r6_2", "r10_1"
  svg: string;
  note: string; // prompt or operation that produced it
  createdAt: number;
}
