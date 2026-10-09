// Typed application state, named after the design's identifiers (without versions).
import type { Lab, RGB } from './color/convert';

/** settings (instruction record) */
export interface Settings {
  kind: 'sequential' | 'diverging';
  /** lightness range used for generation */
  lightnessMin: number;
  lightnessMax: number;
  /** sequential: dark→light or light→dark; diverging: light centre or dark centre */
  direction: 'dark-to-light' | 'light-to-dark';
  /** keep lightness monotonic (per half for diverging) when modifying curves */
  monotonicLightness: boolean;
  /** favour colormaps that stay discriminable under colour-vision deficiency */
  cvdSafe: boolean;
  numControlPoints: number;
  numCandidates: number;
  seed: number;
}

/** preferences (instruction record)* — a colour wanted at a position of the colormap */
export interface Preference {
  id: string;
  position: number; // t in [0, 1]
  lab: Lab;
  hex: string;
  /** a pin the curve must pass through (refinement); unpinned entries may be adjusted */
  pinned?: boolean;
}

/** One row of a curve table. */
export interface ControlPoint {
  t: number;
  L: number;
  a: number;
  b: number;
}

/** pref_curve / candidate_curves / selected_curve (artifact tabular) */
export interface Curve {
  id: string;
  points: ControlPoint[];
}

/** pref_colormap / candidate_colormaps / selected_colormap (artifact visual) */
export interface Colormap {
  curveId: string;
  colors: RGB[];
  /** true where the curve left the sRGB gamut and had to be chroma-reduced */
  clipped: boolean[];
}

/** color_options (artifact visual)* and chosen_color (selection visual) */
export interface ColorOption {
  id: string;
  lab: Lab;
  hex: string;
  label: string;
}

/** sample_field (artifact tabular) */
export interface SampleField {
  name: string;
  width: number;
  height: number;
  values: number[]; // row-major, normalised to [0, 1]
}

/** perceptual_metrics (evaluation numeric) */
export interface PerceptualMetrics {
  uniformity: number; // 0..1, 1 = perfectly even ΔE steps
  discriminativePower: number; // total ΔE2000 path length
  stepDeltaE: number[]; // ΔE between consecutive samples
  lightness: number[]; // L* per sample
  lightnessMonotonicity: number; // 0..1
  cvdPathLength: Record<'normal' | 'protan' | 'deutan' | 'tritan', number>;
  cvdMinRetention: number; // min over CVD types of path length / normal path length
  fieldFaithfulness: number; // correlation between data differences and colour differences
  outOfGamutFraction: number;
}

/** export_request (instruction record) */
export interface ExportRequest {
  format: 'csv' | 'json' | 'paraview' | 'matplotlib';
  count: number;
  range: '0-1' | '0-255';
  name: string;
}

/** rgb_control_points (artifact tabular) */
export interface RgbControlPoint {
  t: number;
  r: number;
  g: number;
  b: number;
}
