// Typed application state, named after the design's identifiers (without versions).

export type Lab = [number, number, number];

export type LightnessProfile = 'increasing' | 'decreasing' | 'diverging' | 'free';

/** settings: optimization settings such as color-space constraints and smoothness */
export interface Settings {
  lightnessProfile: LightnessProfile;
  lMin: number;
  lMax: number;
  maxChroma: number;
  /** 0..1 weight of curvature penalty */
  smoothness: number;
  /** 0..1 weight of perceptual-uniformity term */
  uniformity: number;
  controlPoints: number;
  iterations: number;
  /** number of ideation suggestions */
  suggestions: number;
}

/** preferences: preferred colors placed at approximate positions and extents along the scale */
export interface Preference {
  id: string;
  color: string; // hex
  position: number; // 0..1, centre of block
  extent: number; // 0..1, width of block
}

export interface ControlPoint {
  t: number;
  L: number;
  a: number;
  b: number;
}

/** pref_curve / candidate_curves / selected_curve: control points of a colormap (tabular) */
export interface Curve {
  points: ControlPoint[];
}

/** pref_colormap / candidate_colormaps / selected_colormap: rendered gradient (visual) */
export interface Colormap {
  hex: string[]; // 256 samples
}

export type CurveOrigin = 'pref_curve' | 'selected_curve';

/** color_options: suggested hue or chroma alternatives for the color at a point */
export interface ColorOption {
  kind: 'hue' | 'chroma';
  delta: number;
  label: string;
  hex: string;
}

/** sample_field: a sample scalar field (tabular grid) */
export interface ScalarField {
  name: string;
  width: number;
  height: number;
  values: Float32Array; // normalised 0..1, row-major
}

/** perceptual_metrics */
export interface Metrics {
  t: number[];
  lightness: number[];
  chroma: number[];
  speed: number[]; // ΔE2000 per 1% of scale
  totalLength: number; // ΔE2000 along the whole map
  uniformityCV: number; // coefficient of variation of speed (lower is more uniform)
  lightnessMonotonicity: number; // fraction of steps that follow the dominant direction
  lightnessRange: number;
  smoothness: number; // mean |second difference| of control points in Lab
  cvdLength: { protan: number; deutan: number; tritan: number };
  minStepCvd: number; // smallest per-1% ΔE under any CVD simulation
}

export type ExportFormat = 'csv' | 'json' | 'paraview';

/** export_request: the designer's request to export the finished colormap */
export interface ExportRequest {
  format: ExportFormat;
  points: 'control' | number; // control points or N resampled points
  range: '0-1' | '0-255';
}

/** rgb_control_points row */
export interface RgbPoint {
  t: number;
  r: number;
  g: number;
  b: number;
}

export interface HistoryEntry {
  id: string;
  label: string;
  origin: CurveOrigin;
  curve: Curve;
  colormap: Colormap;
  preferences: Preference[];
  at: number;
}

export const DEFAULT_SETTINGS: Settings = {
  lightnessProfile: 'increasing',
  lMin: 15,
  lMax: 95,
  maxChroma: 80,
  smoothness: 0.5,
  uniformity: 0.5,
  controlPoints: 8,
  iterations: 3000,
  suggestions: 6,
};
