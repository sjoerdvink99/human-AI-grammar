// Renders a highlight clip's broadcast poster frame (PNG) with a scorebug.
// The frame deliberately carries no machine-readable time: tool_3 must read it by OCR.
import { Resvg } from '@resvg/resvg-js';
import type { GameEvent, GameMetadata } from '../../shared/types.ts';

export const FRAME_W = 640;
export const FRAME_H = 360;
/** Region of the frame that holds the scorebug; tool_3 restricts OCR to it. */
export const SCOREBUG = { left: 0, top: 300, width: 640, height: 60 };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function renderClipFrame(e: GameEvent, meta: GameMetadata, title: string): Buffer {
  const ownColor = e.team === meta.home.tricode ? meta.home.color : meta.away.color;
  const period = e.period <= 4 ? `Q${e.period}` : `OT${e.period - 4}`;
  // simple stylised court + player silhouette
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${FRAME_W}" height="${FRAME_H}" viewBox="0 0 ${FRAME_W} ${FRAME_H}">
  <defs>
    <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2a1a"/><stop offset="0.45" stop-color="#b98a55"/><stop offset="1" stop-color="#d9a86c"/></linearGradient>
  </defs>
  <rect width="640" height="300" fill="url(#floor)"/>
  <rect width="640" height="110" fill="#1b1f2a"/>
  <g fill="#2c3344">${Array.from({ length: 40 }, (_, i) => `<circle cx="${8 + i * 16}" cy="${60 + (i % 3) * 14}" r="6"/>`).join('')}</g>
  <ellipse cx="320" cy="250" rx="250" ry="38" fill="none" stroke="#f5e6cf" stroke-width="3" opacity="0.6"/>
  <rect x="470" y="70" width="70" height="46" fill="none" stroke="#fff" stroke-width="3"/>
  <circle cx="505" cy="128" r="13" fill="none" stroke="#e8642c" stroke-width="4"/>
  <g fill="${ownColor}" stroke="#111" stroke-width="2">
    <circle cx="300" cy="120" r="20"/>
    <path d="M282 142 h36 l10 70 h-18 l-6 60 h-16 l-6 -60 h-18 z"/>
    <path d="M316 150 l60 -50 l8 10 l-56 52 z"/>
  </g>
  <circle cx="392" cy="96" r="11" fill="#e8642c" stroke="#5a2a0c" stroke-width="2"/>
  <rect x="16" y="16" width="${Math.min(608, 14 + title.length * 10)}" height="34" rx="4" fill="rgba(0,0,0,0.55)"/>
  <text x="26" y="40" font-family="Helvetica, Arial, sans-serif" font-size="18" fill="#fff">${esc(title)}</text>
  <rect x="0" y="300" width="640" height="60" fill="#ffffff"/>
  <text x="20" y="342" font-family="Menlo, Courier New, monospace" font-weight="bold" font-size="30" fill="#000000">${meta.away.tricode} ${e.scoreAway}  ${meta.home.tricode} ${e.scoreHome}  ${period} ${e.clock}</text>
</svg>`;
  return new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng();
}
