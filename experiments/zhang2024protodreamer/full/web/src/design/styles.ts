// style: selection categorical — the preset design styles.
export const STYLE_PRESETS = {
  none: { label: 'No preset', suffix: '' },
  minimalist: { label: 'Minimalist', suffix: 'minimalist style, clean lines, matte white and light gray, few visible seams' },
  futuristic: { label: 'Futuristic', suffix: 'futuristic style, sleek aerodynamic surfaces, glossy dark finish, glowing accent lights' },
  retro: { label: 'Retro', suffix: 'retro 1960s style, rounded forms, pastel colors, chrome trim' },
  organic: { label: 'Organic', suffix: 'organic style, soft flowing biomorphic curves, natural wood and fabric' },
  industrial: { label: 'Industrial', suffix: 'rugged industrial style, brushed metal, exposed fasteners, safety-orange accents' },
  playful: { label: 'Playful', suffix: 'playful style, bright saturated colors, chunky friendly shapes, soft-touch plastic' },
} as const;

export type Style = keyof typeof STYLE_PRESETS;
export const STYLE_NAMES = Object.keys(STYLE_PRESETS) as Style[];
