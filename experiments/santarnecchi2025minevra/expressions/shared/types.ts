// Typed representations of the System X design. Names follow the design's identifiers without versions.

/** environment: artifact categorical — one value from a fixed set. */
export const ENVIRONMENTS = ["forest", "beach", "desert", "city", "snow", "space", "room"] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export function isEnvironment(x: unknown): x is Environment {
  return typeof x === "string" && (ENVIRONMENTS as readonly string[]).includes(x);
}

export const SHAPES = ["box", "sphere", "cylinder", "cone", "torus"] as const;
export type Shape = (typeof SHAPES)[number];
export type Vec3 = [number, number, number];

/** One primitive part of a 3D model. Units: metres, radians. Unit primitives are 1m in size before scaling. */
export interface Part {
  shape: Shape;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  color: string; // #rrggbb
}

/** generated_model / retrieved_model (local library): artifact spatial. */
export interface PrimitiveModel {
  name: string;
  parts: Part[];
}

/** The asset placed in the scene: either primitives or a glTF file URL (Sketchfab). */
export type Asset = { kind: "primitives"; model: PrimitiveModel } | { kind: "gltf"; url: string; name: string };

export type ObjectSource = "genai" | "sketchfab";

export interface SceneObject {
  id: string;
  name: string;
  source: ObjectSource;
  asset: Asset;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

/** vr_scene / genai_scene / sketchfab_scene: artifact spatial. */
export interface SceneDoc {
  environment: Environment;
  objects: SceneObject[];
}

/** One item in images (*): a model-generated candidate image. */
export interface GeneratedImage {
  id: string;
  caption: string;
  svg: string;
}

/** One item in thumbnails (*): a library search result. */
export interface LibraryHit {
  id: string;
  name: string;
  provider: "local" | "sketchfab";
  thumbnail?: string; // URL; local hits are rendered on the client from their model
  author?: string;
}
