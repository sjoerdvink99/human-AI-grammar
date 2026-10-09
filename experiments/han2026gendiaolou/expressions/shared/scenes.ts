import type { HistoricalScene } from './types';
import { CANVAS, composeImageSvg } from './compose';

const W = CANVAS.width;
const H = CANVAS.height;

// ---- small procedural painting helpers (trusted, so not sanitised) ----
const sky = (id: string, top: string, bottom: string) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`;

const hills = (y: number, color: string, amp = 40) =>
  `<path d="M0 ${y} C ${W * 0.2} ${y - amp}, ${W * 0.35} ${y + amp / 2}, ${W * 0.55} ${y - amp / 2} S ${W * 0.85} ${y - amp}, ${W} ${y - 10} V ${H} H 0 Z" fill="${color}"/>`;

function paddies(y: number, color: string, line: string): string {
  let s = `<rect x="0" y="${y}" width="${W}" height="${H - y}" fill="${color}"/>`;
  for (let i = 1; i < 6; i++) {
    const yy = y + i * i * 6;
    s += `<line x1="0" y1="${yy}" x2="${W}" y2="${yy + 8}" stroke="${line}" stroke-width="2"/>`;
  }
  for (let i = -4; i < 12; i++) {
    s += `<line x1="${W / 2 + i * 20}" y1="${y}" x2="${W / 2 + i * 120}" y2="${H}" stroke="${line}" stroke-width="1.5" opacity="0.7"/>`;
  }
  return s;
}

function houses(x0: number, y: number, n: number, wall = '#9aa0a6', roof = '#4a4f55'): string {
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + i * 46;
    s += `<rect x="${x}" y="${y - 34}" width="42" height="34" fill="${wall}"/>`;
    s += `<path d="M${x - 4} ${y - 34} L${x + 21} ${y - 52} L${x + 46} ${y - 34} Z" fill="${roof}"/>`;
    s += `<rect x="${x + 16}" y="${y - 20}" width="10" height="20" fill="#3a3d40"/>`;
  }
  return s;
}

const pond = (cx: number, cy: number, rx: number, color: string) =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${rx / 6}" fill="${color}"/>`;

function bamboo(x: number, y: number, color = '#3f6b3a'): string {
  let s = '';
  for (let i = 0; i < 7; i++) {
    s += `<path d="M${x + i * 9} ${y} q ${6 - i} -60 ${-4 + i * 2} -120" stroke="${color}" stroke-width="3" fill="none"/>`;
    s += `<ellipse cx="${x + i * 9}" cy="${y - 110}" rx="14" ry="5" fill="${color}" transform="rotate(${-30 + i * 9} ${x + i * 9} ${y - 110})"/>`;
  }
  return s;
}

function person(x: number, y: number, color = '#2b2b2b', hat = true): string {
  return (
    `<circle cx="${x}" cy="${y - 30}" r="5" fill="${color}"/>` +
    `<rect x="${x - 5}" y="${y - 25}" width="10" height="17" rx="3" fill="${color}"/>` +
    `<rect x="${x - 4}" y="${y - 8}" width="3" height="8" fill="${color}"/><rect x="${x + 1}" y="${y - 8}" width="3" height="8" fill="${color}"/>` +
    (hat ? `<path d="M${x - 10} ${y - 32} L${x} ${y - 40} L${x + 10} ${y - 32} Z" fill="#c8a85a"/>` : '')
  );
}

function stars(n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = (i * 197) % W;
    const y = (i * 83) % (H * 0.45);
    s += `<circle cx="${x}" cy="${y}" r="${(i % 3) * 0.6 + 0.6}" fill="#fff" opacity="0.8"/>`;
  }
  return s;
}

function rain(n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = (i * 137) % W;
    const y = (i * 61) % H;
    s += `<line x1="${x}" y1="${y}" x2="${x - 6}" y2="${y + 22}" stroke="#cfd8e3" stroke-width="1.2" opacity="0.6"/>`;
  }
  return s;
}

function scaffold(x: number, y: number, w: number, h: number): string {
  let s = '';
  for (let i = 0; i <= 4; i++) s += `<line x1="${x + (i * w) / 4}" y1="${y}" x2="${x + (i * w) / 4}" y2="${y + h}" stroke="#8b6b3e" stroke-width="3"/>`;
  for (let j = 0; j <= 8; j++) s += `<line x1="${x}" y1="${y + (j * h) / 8}" x2="${x + w}" y2="${y + (j * h) / 8}" stroke="#8b6b3e" stroke-width="2"/>`;
  return s;
}

const caption = (t: string) =>
  `<rect x="0" y="${H - 34}" width="${W}" height="34" fill="#000" opacity="0.45"/><text x="16" y="${H - 12}" font-family="Georgia, serif" font-size="16" fill="#fff">${t}</text>`;

function scene(id: string, title: string, year: string, build: () => Parameters<typeof composeImageSvg>[0]): HistoricalScene {
  return { id, title, year, svg: composeImageSvg({ ...build(), sanitize: false }) };
}

/** historical_scenes_1 — the collection of illustrated historical moments. */
export const historicalScenes: HistoricalScene[] = [
  scene('village-fields', 'A tower above the paddy fields', '1930s', () => ({
    defs: sky('s1', '#9cc7e8', '#eaf2f7'),
    background:
      `<rect width="${W}" height="${H}" fill="url(#s1)"/>` +
      hills(330, '#9fb59a') + paddies(420, '#a9c46c', '#8aa557') +
      houses(120, 430, 6) + bamboo(40, 430) + pond(330, 470, 160, '#6f9fb8'),
    tower: { x: 640, y: 440, scale: 0.8 },
    foreground: person(420, 560) + person(460, 565) + caption('Village with paddy fields and fish pond, 1930s'),
  })),
  scene('early-tower', 'An early brick refuge', 'Ming–Qing', () => ({
    defs: sky('s2', '#d8c9a8', '#f2ead8'),
    background:
      `<rect width="${W}" height="${H}" fill="url(#s2)"/>` +
      hills(360, '#b5ab8a') + paddies(440, '#b8b27a', '#9c9560') +
      `<rect x="240" y="300" width="150" height="150" fill="#8f5a43"/><path d="M230 300 L315 262 L400 300 Z" fill="#4a3a30"/>` +
      `<rect x="300" y="390" width="30" height="60" fill="#2b2420"/><rect x="270" y="330" width="14" height="18" fill="#2b2420"/><rect x="346" y="330" width="14" height="18" fill="#2b2420"/>` +
      houses(430, 450, 4, '#a79b85', '#5a4a3d'),
    tower: { x: 830, y: 420, scale: 0.4, tint: '#d8c9a8', tintStrength: 0.4 },
    foreground: caption('An early, squat brick tower — later concrete towers rise in the distance'),
  })),
  scene('night-watch', 'Night watch against bandits', '1920s', () => ({
    defs: sky('s3', '#0d1630', '#2b3a5c'),
    background:
      `<rect width="${W}" height="${H}" fill="url(#s3)"/>` + stars(70) +
      `<circle cx="820" cy="90" r="34" fill="#f4eed0"/>` +
      hills(360, '#1d2a40') + paddies(440, '#1f3326', '#2c4634') + houses(80, 450, 5, '#39414c', '#20252c') +
      `<path d="M560 120 L300 470 L420 470 Z" fill="#fff8c0" opacity="0.18"/>`,
    tower: { x: 580, y: 460, scale: 0.85, tint: '#13203f', tintStrength: 0.45 },
    foreground: `<circle cx="566" cy="122" r="7" fill="#fff8c0"/>` + person(200, 560, '#0b0f18', false) + person(232, 560, '#0b0f18', false) + caption('Watchmen scan the fields at night; a searchlight sweeps from the tower'),
  })),
  scene('remittance-letter', 'A letter from abroad', '1920s', () => ({
    defs: sky('s4', '#f0d9b5', '#fbf3e4'),
    background:
      `<rect width="${W}" height="${H}" fill="url(#s4)"/>` + hills(380, '#c9b48d') + paddies(460, '#c7c08a', '#a9a26e') + houses(100, 470, 3, '#a59a88'),
    tower: { x: 800, y: 470, scale: 0.75 },
    foreground:
      `<g transform="translate(330 250) rotate(-6)"><rect width="300" height="200" fill="#fffaf0" stroke="#b7a07a" stroke-width="3"/>` +
      `<rect x="20" y="20" width="80" height="50" fill="#c84b3a" opacity="0.85"/>` +
      Array.from({ length: 7 }, (_, i) => `<line x1="20" y1="${95 + i * 14}" x2="${260 - (i % 3) * 30}" y2="${95 + i * 14}" stroke="#7a6a52" stroke-width="2"/>`).join('') +
      `<text x="120" y="55" font-family="Georgia, serif" font-size="16" fill="#7a6a52">San Francisco → Kaiping</text></g>` +
      person(260, 560, '#3b2f28') + caption('Qiaopi: letters and money sent home by emigrants financed the towers'),
  })),
  scene('construction', 'Building with imported cement', '1925', () => ({
    defs: sky('s5', '#bcd3e6', '#eef3f6'),
    background:
      `<rect width="${W}" height="${H}" fill="url(#s5)"/>` + hills(340, '#a8b89a') + paddies(450, '#b9c67a', '#99a75f') + houses(60, 460, 4),
    tower: { x: 540, y: 470, scale: 0.85 },
    foreground:
      scaffold(460, 150, 160, 320) +
      `<g fill="#a99f8c"><rect x="700" y="510" width="40" height="30"/><rect x="745" y="510" width="40" height="30"/><rect x="722" y="482" width="40" height="30"/></g>` +
      `<text x="706" y="530" font-family="monospace" font-size="9" fill="#fff">CEMENT</text>` +
      person(680, 560) + person(800, 562) + person(430, 565) + caption('Reinforced concrete, steel shutters and Western-style crowns, 1920s'),
  })),
  scene('ruishi', 'Ruishi Lou in Jinjiangli', '1925', () => ({
    defs: sky('s6', '#e6b98a', '#fbe7cf'),
    background:
      `<rect width="${W}" height="${H}" fill="url(#s6)"/>` + `<circle cx="160" cy="140" r="50" fill="#fff1cf"/>` + hills(370, '#c49a76') + paddies(450, '#c9b16e', '#a99159') + houses(560, 460, 7, '#a99b8f') + bamboo(860, 460, '#5b6b3a'),
    tower: { x: 360, y: 470, scale: 0.95, tint: '#e89a4f', tintStrength: 0.18 },
    foreground: caption('Ruishi Lou, often called the tallest diaolou, in the evening light'),
  })),
  scene('today', 'World Heritage today', '2007–now', () => ({
    defs: sky('s7', '#86b7e0', '#e8f3fb'),
    background:
      `<rect width="${W}" height="${H}" fill="url(#s7)"/>` + hills(330, '#8fb08a') + paddies(430, '#9fc46a', '#86a957') + houses(80, 440, 5) + pond(700, 480, 180, '#6fa6c4'),
    tower: { x: 480, y: 440, scale: 0.78 },
    foreground: person(600, 570, '#2f4f7f', false) + person(630, 572, '#7f2f4f', false) + person(660, 570, '#2f2f2f', false) + caption('Visitors at a World Heritage village; conservation keeps the original fabric'),
  })),
];

export const sceneById = (id: string) => historicalScenes.find((s) => s.id === id);
