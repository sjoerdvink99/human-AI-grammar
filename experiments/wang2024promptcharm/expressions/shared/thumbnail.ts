// Deterministic thumbnail renderer for bundled gallery entries (no image model involved).
// Palette and composition are derived from the prompt's modifiers and the entry seed.

const PALETTES: [RegExp, string[]][] = [
  [/neon|cyberpunk|synthwave|vaporwave/, ["#0d0221", "#ff2a6d", "#05d9e8", "#d1f7ff"]],
  [/pastel|soft|ghibli|whimsical/, ["#fde2e4", "#bee1e6", "#e2ece9", "#cddafd"]],
  [/dark|gothic|horror|noir|moody/, ["#0b0b0f", "#2b2d42", "#8d99ae", "#d90429"]],
  [/golden hour|sunset|warm|autumn/, ["#2d1e2f", "#f4a259", "#f9dc5c", "#bc4b51"]],
  [/watercolor|impressionis|monet/, ["#f6f1e9", "#8ecae6", "#ffb703", "#a3b18a"]],
  [/forest|nature|green|botanical/, ["#132a13", "#31572c", "#90a955", "#ecf39e"]],
  [/ocean|underwater|blue|ice|winter/, ["#03045e", "#0077b6", "#00b4d8", "#caf0f8"]],
  [/minimal|flat|clean|vector/, ["#f8f9fa", "#212529", "#e63946", "#457b9d"]],
  [/fantasy|magic|ethereal|dreamy/, ["#231942", "#5e548e", "#9f86c0", "#e0b1cb"]],
  [/steampunk|bronze|vintage|sepia/, ["#3e2723", "#8d6e63", "#d7ccc8", "#ffb74d"]],
];

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function renderThumbnail(prompt: string, seed: number): string {
  const p = prompt.toLowerCase();
  const palette = PALETTES.find(([re]) => re.test(p))?.[1] ?? ["#22223b", "#4a4e69", "#9a8c98", "#f2e9e4"];
  const r = rng(seed);
  const shapes: string[] = [];
  const n = 5 + Math.floor(r() * 6);
  for (let i = 0; i < n; i++) {
    const c = palette[1 + Math.floor(r() * 3)];
    const x = Math.round(r() * 256), y = Math.round(r() * 256), s = Math.round(20 + r() * 90);
    const o = (0.35 + r() * 0.5).toFixed(2);
    shapes.push(
      r() < 0.6
        ? `<circle cx="${x}" cy="${y}" r="${s}" fill="${c}" opacity="${o}"/>`
        : `<rect x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s * 0.7}" rx="8" fill="${c}" opacity="${o}" transform="rotate(${Math.round(r() * 90)} ${x} ${y})"/>`,
    );
  }
  const horizon = Math.round(140 + r() * 70);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${palette[0]}"/><stop offset="1" stop-color="${palette[2]}"/></linearGradient></defs><rect width="256" height="256" fill="url(#g)"/>${shapes.join("")}<path d="M0 ${horizon} Q128 ${horizon - 40} 256 ${horizon} V256 H0Z" fill="${palette[0]}" opacity="0.55"/></svg>`;
}
