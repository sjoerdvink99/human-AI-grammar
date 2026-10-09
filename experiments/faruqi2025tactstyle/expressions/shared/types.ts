/** A square grid of values in [0,1], row-major. */
export interface Grid {
  size: number;
  data: number[];
}

/** vae_weights — numeric parameters of the modified VAE decoder (see shared/modifiedVae.ts). */
export interface VaeWeights {
  w_lum: number;
  w_edge: number;
  w_local: number;
  blur_radius: number;
  contrast: number;
  bias: number;
  gamma: number;
  /** mean squared error of the decoder on the training pairs */
  loss: number;
  epochs: number;
  trained_at: string;
  rationale: string;
}

/** One training example: training_images[i] + reference_heightfields[i], already reduced to grids. */
export interface TrainingPair {
  name: string;
  texture: Grid; // luminance of the texture image
  height: Grid; // reference heightfield
}

/** Features of a texture image (texture_prompt / segment_prompt) sent to the model. */
export interface TextureFeatures {
  name: string;
  lum: Grid;
  meanRgb: [number, number, number];
  /** PNG data URL of a downsampled copy, so the model can look at the image itself */
  imageDataUrl?: string;
}

/** Summary of colored_mesh / segment_colored_mesh passed to the model. */
export interface ColoredMeshSummary {
  vertexCount: number;
  faceCount: number;
  sizeMm: [number, number, number];
  coloredFraction: number;
}

export interface HeightfieldRequest {
  texture: TextureFeatures;
  coloredMesh: ColoredMeshSummary;
  weights: VaeWeights;
}

/** heightfield / segment_heightfield — model output. */
export interface Heightfield {
  grid: Grid;
  description: string;
}

export const HEIGHTFIELD_SIZE = 32;
export const TEXTURE_GRID_SIZE = 24;
