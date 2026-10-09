/**
 * diaolou_rendering_1 — the base drawing of a Kaiping-style diaolou.
 * Local coordinates: 160 wide × 480 tall, ground line at y = 480.
 * The tower is inserted verbatim into every generated image (see composeImageSvg),
 * so its form cannot be altered by the image model.
 */
export const DIAOLOU_ID = 'diaolou-residential-1';
export const DIAOLOU_W = 160;
export const DIAOLOU_H = 480;

function windows(): string {
  const out: string[] = [];
  // five storeys on the plain shaft, two small steel-shuttered windows each
  for (let f = 0; f < 5; f++) {
    const y = 180 + f * 58;
    for (const x of [44, 100]) {
      out.push(
        `<rect x="${x}" y="${y}" width="16" height="24" fill="#2f3338"/>`,
        `<rect x="${x - 2}" y="${y - 3}" width="20" height="3" fill="#bdb4a3"/>`,
        `<line x1="${x + 8}" y1="${y}" x2="${x + 8}" y2="${y + 24}" stroke="#555b62" stroke-width="1"/>`,
      );
    }
    // gun slit between the windows
    out.push(`<rect x="78" y="${y + 6}" width="4" height="12" fill="#2f3338"/>`);
  }
  return out.join('');
}

function arches(): string {
  const out: string[] = [];
  const w = 30;
  for (let i = 0; i < 4; i++) {
    const x = 20 + i * w;
    out.push(
      `<path d="M${x + 5} 146 V100 A10 10 0 0 1 ${x + 25} 100 V146 Z" fill="#3a3f45"/>`,
    );
  }
  return out.join('');
}

export const DIAOLOU_GROUP = `<g id="diaolou">
  <!-- shaft -->
  <rect x="20" y="150" width="120" height="330" fill="#d8d0bf"/>
  <rect x="20" y="150" width="10" height="330" fill="#c4bba8"/>
  <path d="M30 300 q10 40 2 90 M120 200 q6 50 -2 120" stroke="#b9ae98" stroke-width="3" fill="none" opacity="0.6"/>
  ${windows()}
  <!-- steel door -->
  <rect x="64" y="428" width="32" height="52" fill="#2f3338"/>
  <rect x="60" y="424" width="40" height="5" fill="#bdb4a3"/>
  <!-- cornice -->
  <rect x="14" y="144" width="132" height="8" fill="#ece5d6"/>
  <!-- loggia storey with arches -->
  <rect x="20" y="88" width="120" height="58" fill="#e6dfcf"/>
  ${arches()}
  <!-- corner turrets (swallow nests) with corbels and gun slits -->
  <g fill="#e2dac9">
    <rect x="2" y="96" width="30" height="44"/>
    <rect x="128" y="96" width="30" height="44"/>
    <path d="M2 140 L32 140 L26 160 L20 160 Z"/>
    <path d="M128 140 L158 140 L140 160 L134 160 Z"/>
  </g>
  <rect x="14" y="110" width="4" height="14" fill="#2f3338"/>
  <rect x="142" y="110" width="4" height="14" fill="#2f3338"/>
  <rect x="0" y="92" width="34" height="5" fill="#f2ecdf"/>
  <rect x="126" y="92" width="34" height="5" fill="#f2ecdf"/>
  <!-- balustrade -->
  <rect x="14" y="78" width="132" height="10" fill="#f2ecdf"/>
  <g fill="#cfc6b3">${Array.from({ length: 11 }, (_, i) => `<rect x="${20 + i * 12}" y="70" width="4" height="8"/>`).join('')}</g>
  <rect x="14" y="66" width="132" height="5" fill="#f2ecdf"/>
  <!-- rooftop pavilion and dome -->
  <rect x="52" y="30" width="56" height="36" fill="#e6dfcf"/>
  <path d="M68 66 V46 A12 12 0 0 1 92 46 V66 Z" fill="#3a3f45"/>
  <rect x="48" y="26" width="64" height="5" fill="#f2ecdf"/>
  <path d="M60 26 Q80 -4 100 26 Z" fill="#c9a66b"/>
  <rect x="78" y="0" width="4" height="10" fill="#8c7a55"/>
</g>`;

export function diaolouRenderingSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -10 200 500" width="200" height="500">
<rect x="-20" y="-10" width="200" height="500" fill="#eef1f4"/>
<rect x="-20" y="478" width="200" height="12" fill="#8a9a6a"/>
${DIAOLOU_GROUP}
</svg>`;
}
