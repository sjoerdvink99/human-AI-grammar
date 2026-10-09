// The fixed set of part colors that tool_3 can segment, with HSV hue ranges in degrees.
export const PART_COLORS = {
  red: { hue: [345, 15] as [number, number], swatch: '#e53935', words: ['red', 'crimson', 'scarlet'] },
  orange: { hue: [15, 40] as [number, number], swatch: '#fb8c00', words: ['orange'] },
  yellow: { hue: [40, 70] as [number, number], swatch: '#fdd835', words: ['yellow'] },
  green: { hue: [70, 170] as [number, number], swatch: '#43a047', words: ['green', 'lime'] },
  blue: { hue: [170, 255] as [number, number], swatch: '#1e88e5', words: ['blue', 'cyan', 'teal', 'turquoise'] },
  purple: { hue: [255, 290] as [number, number], swatch: '#8e24aa', words: ['purple', 'violet'] },
  pink: { hue: [290, 345] as [number, number], swatch: '#d81b60', words: ['pink', 'magenta'] },
};

export type PartColor = keyof typeof PART_COLORS;
export const PART_COLOR_NAMES = Object.keys(PART_COLORS) as PartColor[];
