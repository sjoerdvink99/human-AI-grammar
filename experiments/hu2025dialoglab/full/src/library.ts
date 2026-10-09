import type { Avatar, ContentItem } from './types';

const toDataUrl = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

function face(skin: string, hair: string, shirt: string, style: number, accessory: number): string {
  const hairShapes = [
    `<path d="M26 40 Q26 16 50 16 Q74 16 74 40 Q68 28 50 28 Q32 28 26 40Z" fill="${hair}"/>`,
    `<path d="M24 46 Q22 14 50 14 Q78 14 76 46 L72 46 Q70 26 50 26 Q30 26 28 46Z" fill="${hair}"/><rect x="22" y="40" width="8" height="30" rx="4" fill="${hair}"/><rect x="70" y="40" width="8" height="30" rx="4" fill="${hair}"/>`,
    `<circle cx="50" cy="22" r="12" fill="${hair}"/><path d="M28 38 Q30 22 50 22 Q70 22 72 38Z" fill="${hair}"/>`,
    `<path d="M28 36 Q50 10 72 36 Q60 30 50 31 Q40 30 28 36Z" fill="${hair}"/>`,
    ``,
  ];
  const accessories = [
    '',
    `<g stroke="#222" stroke-width="2" fill="none"><circle cx="41" cy="45" r="6"/><circle cx="59" cy="45" r="6"/><line x1="47" y1="45" x2="53" y2="45"/></g>`,
    `<path d="M40 60 Q50 66 60 60" stroke="#6b3e26" stroke-width="5" fill="none" stroke-linecap="round"/>`,
  ];
  return toDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<circle cx="50" cy="50" r="50" fill="#eef1f6"/>
<path d="M18 100 Q18 72 50 72 Q82 72 82 100Z" fill="${shirt}"/>
<rect x="44" y="60" width="12" height="14" fill="${skin}"/>
<ellipse cx="50" cy="45" rx="22" ry="24" fill="${skin}"/>
${hairShapes[style]}
<circle cx="41" cy="45" r="2.5" fill="#222"/><circle cx="59" cy="45" r="2.5" fill="#222"/>
<path d="M43 56 Q50 61 57 56" stroke="#a0522d" stroke-width="2" fill="none" stroke-linecap="round"/>
${accessories[accessory]}
</svg>`);
}

const robot = (body: string) =>
  toDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<circle cx="50" cy="50" r="50" fill="#eef1f6"/>
<line x1="50" y1="14" x2="50" y2="24" stroke="#555" stroke-width="3"/><circle cx="50" cy="12" r="4" fill="${body}"/>
<rect x="26" y="24" width="48" height="40" rx="10" fill="${body}"/>
<rect x="33" y="34" width="34" height="16" rx="6" fill="#1d2533"/>
<circle cx="42" cy="42" r="4" fill="#7cf"/><circle cx="58" cy="42" r="4" fill="#7cf"/>
<path d="M22 100 Q22 70 50 70 Q78 70 78 100Z" fill="${body}" opacity="0.8"/>
</svg>`);

const defs: [string, string, string, string, string, number, number][] = [
  ['av-ada', 'Ada', '#f1c8a5', '#3b2a20', '#4f7cac', 0, 0],
  ['av-ben', 'Ben', '#c98d64', '#1b1b1b', '#c0504d', 3, 2],
  ['av-chen', 'Chen', '#f5d6b8', '#111111', '#3f9e74', 1, 1],
  ['av-dara', 'Dara', '#8d5a3b', '#2b1a10', '#d08c2c', 2, 0],
  ['av-eli', 'Eli', '#e8b892', '#a0522d', '#7a5ca8', 3, 1],
  ['av-fay', 'Fay', '#f7dcc4', '#d4a017', '#2f8f9d', 1, 0],
  ['av-gus', 'Gus', '#b7795a', '#555555', '#5d6d7e', 4, 2],
  ['av-hana', 'Hana', '#f0c9a8', '#4a2e1e', '#b8487a', 2, 1],
];

/** available_avatars */
export const AVAILABLE_AVATARS: Avatar[] = [
  ...defs.map(([id, label, skin, hair, shirt, s, a]) => ({
    id,
    label,
    color: shirt,
    svg: face(skin, hair, shirt, s, a),
  })),
  { id: 'av-bot-blue', label: 'Bot (blue)', color: '#3a7bd5', svg: robot('#3a7bd5') },
  { id: 'av-bot-orange', label: 'Bot (orange)', color: '#e2711d', svg: robot('#e2711d') },
];

const slide = (title: string, body: string, accent: string) =>
  toDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100">
<rect width="160" height="100" rx="6" fill="#fff" stroke="#ccd" />
<rect width="160" height="18" rx="6" fill="${accent}"/>
<text x="8" y="13" font-family="sans-serif" font-size="9" fill="#fff" font-weight="bold">${title}</text>
${body}
</svg>`);

/** available_content */
export const AVAILABLE_CONTENT: ContentItem[] = [
  {
    id: 'ct-roadmap',
    label: 'Product roadmap slide',
    description: 'a slide showing a product roadmap with Q1 beta launch, Q2 mobile app, Q3 enterprise tier',
    src: slide(
      'Roadmap 2027',
      `<g font-family="sans-serif" font-size="8" fill="#333"><rect x="10" y="30" width="40" height="14" fill="#cde"/><text x="13" y="40">Q1 Beta</text><rect x="58" y="50" width="44" height="14" fill="#cdb"/><text x="61" y="60">Q2 Mobile</text><rect x="108" y="70" width="44" height="14" fill="#edc"/><text x="110" y="80">Q3 Enterprise</text></g>`,
      '#4f7cac',
    ),
  },
  {
    id: 'ct-sales',
    label: 'Sales chart',
    description: 'a bar chart of quarterly sales that dips in Q3 and recovers in Q4',
    src: slide(
      'Quarterly sales',
      `<g fill="#3f9e74"><rect x="20" y="40" width="22" height="50"/><rect x="55" y="32" width="22" height="58"/><rect x="90" y="60" width="22" height="30"/><rect x="125" y="28" width="22" height="62"/></g>`,
      '#3f9e74',
    ),
  },
  {
    id: 'ct-menu',
    label: 'Restaurant menu',
    description: 'a restaurant menu with pasta, salads, a vegan curry and desserts',
    src: slide(
      'Menu',
      `<g font-family="sans-serif" font-size="8" fill="#333"><text x="10" y="34">Pasta al pomodoro .... 14</text><text x="10" y="48">Garden salad ......... 9</text><text x="10" y="62">Vegan curry ......... 13</text><text x="10" y="76">Tiramisu ............... 7</text></g>`,
      '#c0504d',
    ),
  },
  {
    id: 'ct-map',
    label: 'City map',
    description: 'a city map with a museum, a park, the train station and a market square',
    src: toDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" rx="6" fill="#e9f0e1"/><path d="M0 60 L160 40" stroke="#bbb" stroke-width="8"/><path d="M70 0 L90 100" stroke="#bbb" stroke-width="6"/><circle cx="35" cy="25" r="14" fill="#9c6"/><rect x="110" y="62" width="26" height="18" fill="#c99"/><rect x="100" y="12" width="22" height="16" fill="#99c"/><g font-family="sans-serif" font-size="7" fill="#333"><text x="26" y="28">Park</text><text x="110" y="74">Station</text><text x="100" y="23">Museum</text></g></svg>`),
  },
  {
    id: 'ct-poem',
    label: 'Poem handout',
    description: 'a handout with a short poem about the sea, used for a literature discussion',
    src: slide(
      'The Sea',
      `<g font-family="serif" font-size="8" fill="#333" font-style="italic"><text x="14" y="36">The tide returns as tides will do,</text><text x="14" y="50">it carries old things back as new,</text><text x="14" y="64">and leaves upon the patient shore</text><text x="14" y="78">a little less, a little more.</text></g>`,
      '#7a5ca8',
    ),
  },
];
