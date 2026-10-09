// available_avatars_1 and available_content_1: the built-in visual library (SVG, generated here so the app has no binary assets).
import type { Avatar, ContentItem } from '../shared/types.ts';

interface AvatarSpec {
  id: string;
  name: string;
  skin: string;
  hair: string;
  shirt: string;
  hairStyle: 'short' | 'long' | 'bun' | 'bald' | 'curly';
  glasses?: boolean;
}

const SPECS: AvatarSpec[] = [
  { id: 'av_maya', name: 'Maya', skin: '#f1c27d', hair: '#3b2a1a', shirt: '#4f7cff', hairStyle: 'long' },
  { id: 'av_theo', name: 'Theo', skin: '#e0ac69', hair: '#1f1f1f', shirt: '#2fb67c', hairStyle: 'short', glasses: true },
  { id: 'av_ines', name: 'Inès', skin: '#8d5524', hair: '#111', shirt: '#e25d5d', hairStyle: 'curly' },
  { id: 'av_kenji', name: 'Kenji', skin: '#ffdbac', hair: '#2b2b2b', shirt: '#9b6bff', hairStyle: 'short' },
  { id: 'av_ruth', name: 'Ruth', skin: '#f5d0b0', hair: '#c9c9c9', shirt: '#f0a43a', hairStyle: 'bun', glasses: true },
  { id: 'av_sam', name: 'Sam', skin: '#c68642', hair: '#000', shirt: '#2aa3c7', hairStyle: 'bald' },
  { id: 'av_lena', name: 'Lena', skin: '#ffe0bd', hair: '#d9a441', shirt: '#d65ca8', hairStyle: 'long' },
  { id: 'av_omar', name: 'Omar', skin: '#a0662f', hair: '#2a1a10', shirt: '#5a6b7d', hairStyle: 'curly', glasses: true },
];

function avatarSvg(s: AvatarSpec): string {
  const hair = {
    short: `<path d="M30 38 Q50 14 70 38 L70 32 Q50 8 30 32Z" fill="${s.hair}"/>`,
    long: `<path d="M27 40 Q50 6 73 40 L76 78 L66 78 L66 42 Q50 26 34 42 L34 78 L24 78Z" fill="${s.hair}"/>`,
    bun: `<circle cx="50" cy="14" r="9" fill="${s.hair}"/><path d="M30 36 Q50 12 70 36 L70 30 Q50 10 30 30Z" fill="${s.hair}"/>`,
    bald: '',
    curly: [30, 38, 46, 54, 62, 70].map((x, i) => `<circle cx="${x}" cy="${i % 2 ? 22 : 26}" r="8" fill="${s.hair}"/>`).join(''),
  }[s.hairStyle];
  const glasses = s.glasses
    ? `<g fill="none" stroke="#222" stroke-width="2"><circle cx="42" cy="44" r="6"/><circle cx="58" cy="44" r="6"/><path d="M48 44h4"/></g>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 120">
<path d="M18 120 Q18 78 50 76 Q82 78 82 120Z" fill="${s.shirt}"/>
<rect x="44" y="62" width="12" height="16" fill="${s.skin}"/>
<ellipse cx="50" cy="44" rx="20" ry="23" fill="${s.skin}"/>
${hair}
<circle cx="42" cy="44" r="2.4" fill="#222"/><circle cx="58" cy="44" r="2.4" fill="#222"/>
<path d="M43 55 Q50 60 57 55" stroke="#7a3b2e" stroke-width="2" fill="none" stroke-linecap="round"/>
${glasses}
</svg>`;
}

export const AVAILABLE_AVATARS: Avatar[] = SPECS.map((s) => ({ id: s.id, name: s.name, color: s.shirt, svg: avatarSvg(s) }));

const bg = (id: string, name: string, body: string): ContentItem => ({
  id,
  name,
  kind: 'background',
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice">${body}</svg>`,
});
const prop = (id: string, name: string, body: string): ContentItem => ({
  id,
  name,
  kind: 'prop',
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`,
});

export const AVAILABLE_CONTENT: ContentItem[] = [
  bg('bg_cafe', 'Café', `<rect width="400" height="240" fill="#f3e3cf"/><rect y="170" width="400" height="70" fill="#a9744f"/><rect x="30" y="30" width="110" height="80" fill="#bfe3f5" stroke="#7a5236" stroke-width="6"/><rect x="260" y="40" width="110" height="20" fill="#7a5236"/><rect x="260" y="80" width="110" height="20" fill="#7a5236"/><circle cx="200" cy="40" r="14" fill="#ffd36b"/>`),
  bg('bg_classroom', 'Classroom', `<rect width="400" height="240" fill="#e8eef2"/><rect y="180" width="400" height="60" fill="#c49a6c"/><rect x="90" y="25" width="220" height="100" fill="#2f4f3f" stroke="#8b6b4a" stroke-width="6"/><path d="M110 60h80M110 80h120" stroke="#e8f0e8" stroke-width="3"/>`),
  bg('bg_park', 'Park', `<rect width="400" height="240" fill="#bfe6ff"/><circle cx="340" cy="45" r="24" fill="#ffd84d"/><rect y="160" width="400" height="80" fill="#7cc46a"/><circle cx="70" cy="120" r="45" fill="#3f9b4b"/><rect x="64" y="140" width="12" height="40" fill="#6b4a2b"/><circle cx="300" cy="130" r="35" fill="#3f9b4b"/><rect x="295" y="150" width="10" height="30" fill="#6b4a2b"/>`),
  bg('bg_office', 'Meeting room', `<rect width="400" height="240" fill="#eef0f4"/><rect y="185" width="400" height="55" fill="#8a96a8"/><rect x="40" y="30" width="140" height="90" fill="#cfe2f3" stroke="#555" stroke-width="4"/><rect x="230" y="30" width="130" height="80" fill="#fff" stroke="#999" stroke-width="3"/><path d="M245 90l25-25 20 15 30-35" stroke="#4f7cff" stroke-width="4" fill="none"/>`),
  bg('bg_living_room', 'Living room', `<rect width="400" height="240" fill="#f7efe4"/><rect y="180" width="400" height="60" fill="#b78b62"/><rect x="150" y="30" width="100" height="70" fill="#9fc6e8" stroke="#fff" stroke-width="6"/><rect x="40" y="40" width="50" height="60" fill="#d65c5c"/><rect x="310" y="60" width="50" height="40" fill="#f0a43a"/>`),
  bg('bg_clinic', 'Clinic', `<rect width="400" height="240" fill="#eaf6f6"/><rect y="185" width="400" height="55" fill="#c9d6d6"/><rect x="170" y="35" width="60" height="60" fill="#fff" stroke="#4fb3b3" stroke-width="4"/><path d="M200 48v34M183 65h34" stroke="#e25d5d" stroke-width="8"/>`),
  prop('prop_round_table', 'Round table', `<ellipse cx="50" cy="45" rx="42" ry="14" fill="#8b5a2b"/><rect x="46" y="50" width="8" height="40" fill="#6b4422"/><ellipse cx="50" cy="92" rx="20" ry="5" fill="#6b4422"/>`),
  prop('prop_plant', 'Plant', `<path d="M50 60 Q20 40 30 15 Q45 35 50 60 Q55 30 72 18 Q78 45 50 60" fill="#3f9b4b"/><path d="M34 60h32l-5 32H39z" fill="#c8693c"/>`),
  prop('prop_whiteboard', 'Whiteboard', `<rect x="8" y="10" width="84" height="56" fill="#fff" stroke="#888" stroke-width="4"/><path d="M20 30h40M20 44h55" stroke="#4f7cff" stroke-width="3"/><path d="M30 66l-10 30M70 66l10 30" stroke="#888" stroke-width="4"/>`),
  prop('prop_laptop', 'Laptop', `<rect x="22" y="28" width="56" height="36" rx="3" fill="#333"/><rect x="26" y="32" width="48" height="28" fill="#7fb8ff"/><path d="M12 68h76l-6 8H18z" fill="#555"/>`),
  prop('prop_coffee', 'Coffee cup', `<path d="M28 40h40l-5 44H33z" fill="#fff" stroke="#777" stroke-width="3"/><path d="M68 50 q16 4 0 20" stroke="#777" stroke-width="4" fill="none"/><path d="M40 30 q4 -10 0 -18 M52 30 q4 -10 0 -18" stroke="#bbb" stroke-width="3" fill="none"/>`),
  prop('prop_sofa', 'Sofa', `<rect x="10" y="40" width="80" height="34" rx="8" fill="#5a6b9d"/><rect x="4" y="50" width="16" height="30" rx="6" fill="#4a5a8a"/><rect x="80" y="50" width="16" height="30" rx="6" fill="#4a5a8a"/><rect x="16" y="78" width="6" height="12" fill="#333"/><rect x="78" y="78" width="6" height="12" fill="#333"/>`),
  prop('prop_bookshelf', 'Bookshelf', `<rect x="20" y="6" width="60" height="88" fill="#8b5a2b"/><path d="M20 34h60M20 62h60" stroke="#6b4422" stroke-width="4"/>${[0, 1, 2]
    .map((r) => [0, 1, 2, 3, 4].map((c) => `<rect x="${25 + c * 10}" y="${12 + r * 28}" width="7" height="20" fill="${['#e25d5d', '#4f7cff', '#2fb67c', '#f0a43a', '#9b6bff'][(r + c) % 5]}"/>`).join(''))
    .join('')}`),
  prop('prop_lamp', 'Floor lamp', `<path d="M34 8h32l8 24H26z" fill="#ffd36b"/><rect x="48" y="32" width="4" height="56" fill="#444"/><ellipse cx="50" cy="92" rx="16" ry="4" fill="#444"/>`),
];

export const svgUrl = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
export const avatarById = (id: string) => AVAILABLE_AVATARS.find((a) => a.id === id);
export const contentById = (id: string) => AVAILABLE_CONTENT.find((c) => c.id === id);
