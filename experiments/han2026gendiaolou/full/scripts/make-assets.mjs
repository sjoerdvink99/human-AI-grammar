// Generates the static SVG assets: diaolou_rendering (base rendering) and historical_scenes.
// Run: node scripts/make-assets.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');
fs.mkdirSync(out, { recursive: true });

// Placeholder palette tokens; server/imageModel.js recolours them.
export const TOWER_TOKENS = { wall: '#d9cfbf', shade: '#b5a993', crown: '#ece4d4', window: '#3a3a3a', door: '#4a3b2a' };

function tower({ x = 340, w = 120, top = 170, ground = 470, floors = 5, crown = 'dome', t = TOWER_TOKENS } = {}) {
  const cx = x + w / 2;
  const h = ground - top;
  const parts = [];
  parts.push(`<rect x="${x}" y="${top}" width="${w}" height="${h}" fill="${t.wall}"/>`);
  parts.push(`<rect x="${x + w * 0.66}" y="${top}" width="${w * 0.34}" height="${h}" fill="${t.shade}"/>`);
  const rowH = (h - 60) / floors;
  for (let i = 0; i < floors; i++) {
    const y = top + 22 + i * rowH;
    for (const fx of [x + w * 0.18, x + w * 0.66]) {
      const ww = w * 0.15, wh = Math.min(26, rowH * 0.55);
      parts.push(`<rect x="${fx}" y="${y}" width="${ww}" height="${wh}" fill="${t.window}"/>`);
      parts.push(`<line x1="${fx + ww / 2}" y1="${y}" x2="${fx + ww / 2}" y2="${y + wh}" stroke="#8a8170" stroke-width="1.5"/>`);
    }
  }
  parts.push(`<rect x="${cx - w * 0.125}" y="${ground - 50}" width="${w * 0.25}" height="50" fill="${t.door}"/>`);
  // cornice + crown storey
  parts.push(`<rect x="${x - 10}" y="${top - 10}" width="${w + 20}" height="12" fill="${t.crown}" stroke="${t.shade}" stroke-width="1"/>`);
  if (crown === 'gable') {
    parts.push(`<path d="M${x - 14} ${top - 10} L${cx} ${top - 60} L${x + w + 14} ${top - 10} Z" fill="#5d5a55"/>`);
    return `<g>${parts.join('')}</g>`;
  }
  const lt = top - 65;
  parts.push(`<rect x="${x}" y="${lt}" width="${w}" height="55" fill="${t.crown}"/>`);
  const n = 3, gap = w / n;
  for (let i = 0; i < n; i++) {
    const ax = x + i * gap + gap * 0.2, aw = gap * 0.6;
    parts.push(`<path d="M${ax} ${top - 10} L${ax} ${lt + 22} Q${ax + aw / 2} ${lt + 4} ${ax + aw} ${lt + 22} L${ax + aw} ${top - 10} Z" fill="${t.window}"/>`);
  }
  parts.push(`<rect x="${x - 4}" y="${lt - 8}" width="${w + 8}" height="8" fill="${t.crown}" stroke="${t.shade}" stroke-width="1"/>`);
  // swallow-nest corner turrets
  for (const tx of [x - 22, x + w - 2]) {
    parts.push(`<rect x="${tx}" y="${top - 22}" width="24" height="36" fill="${t.crown}" stroke="${t.shade}" stroke-width="1"/>`);
    parts.push(`<rect x="${tx + 9}" y="${top - 8}" width="6" height="8" fill="${t.window}"/>`);
    parts.push(`<path d="M${tx - 2} ${top - 22} Q${tx + 12} ${top - 38} ${tx + 26} ${top - 22} Z" fill="${t.shade}"/>`);
  }
  if (crown === 'dome') {
    parts.push(`<rect x="${cx - 28}" y="${lt - 28}" width="56" height="20" fill="${t.crown}" stroke="${t.shade}" stroke-width="1"/>`);
    parts.push(`<path d="M${cx - 28} ${lt - 28} Q${cx} ${lt - 78} ${cx + 28} ${lt - 28} Z" fill="${t.shade}"/>`);
    parts.push(`<line x1="${cx}" y1="${lt - 54}" x2="${cx}" y2="${lt - 70}" stroke="${t.window}" stroke-width="2"/>`);
  }
  return `<g>${parts.join('')}</g>`;
}

function house(x, y, w = 70) {
  return `<g><rect x="${x}" y="${y}" width="${w}" height="34" fill="#9aa0a0"/><path d="M${x - 6} ${y} L${x + w / 2} ${y - 18} L${x + w + 6} ${y} Z" fill="#4f5552"/><rect x="${x + w / 2 - 6}" y="${y + 14}" width="12" height="20" fill="#3b3b3b"/></g>`;
}
function banana(x, y, s = 1) {
  return `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-3" y="-60" width="6" height="60" fill="#6b5a3a"/><path d="M0 -60 Q-40 -70 -55 -40 Q-30 -55 0 -55 Z M0 -60 Q40 -75 55 -45 Q30 -58 0 -55 Z M0 -62 Q-10 -100 -30 -105 Q-12 -85 -2 -58 Z M0 -62 Q15 -98 35 -100 Q15 -82 2 -58 Z" fill="#4e7d3a"/></g>`;
}
function bamboo(x, y) {
  let s = '';
  for (let i = 0; i < 4; i++) s += `<path d="M${x + i * 7} ${y} Q${x + i * 7 + 6} ${y - 70} ${x + i * 9 - 4} ${y - 130}" stroke="#5f8a45" stroke-width="3" fill="none"/>`;
  return `<g>${s}</g>`;
}

function landscape({ sky = ['#cfe3ee', '#f3ead6'], dusk = false } = {}) {
  return `<defs><linearGradient id="skyg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
<g id="sky"><rect x="0" y="0" width="800" height="600" fill="url(#skyg)"/>
<path d="M0 360 Q120 300 240 340 Q380 290 520 335 Q660 300 800 340 L800 470 L0 470 Z" fill="${dusk ? '#8a8fa8' : '#a9bfa6'}" opacity="0.8"/></g>
<g id="land"><rect x="0" y="440" width="800" height="160" fill="#8fb36b"/>
<path d="M0 500 L800 480 M0 530 L800 515 M0 565 L800 550 M150 440 L60 600 M450 440 L480 600 M700 440 L780 600" stroke="#7a9e58" stroke-width="2"/>
<ellipse cx="620" cy="540" rx="150" ry="32" fill="#7fa7b5"/>
${house(90, 430)}${house(180, 436, 60)}${house(560, 432)}${house(650, 438, 60)}
${banana(270, 470, 0.9)}${banana(520, 472, 1)}${bamboo(20, 470)}${bamboo(740, 465)}</g>`;
}

const base = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600">
${landscape()}
<!--TOWER-START--><g id="diaolou">${tower()}</g><!--TOWER-END-->
</svg>`;
fs.writeFileSync(path.join(out, 'diaolou-base.svg'), base);

const sceneBackground = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" preserveAspectRatio="xMidYMid slice">
${landscape({ sky: ['#e9b98a', '#f6e2c4'], dusk: true })}
<g transform="translate(-230 60) scale(0.8)">${tower({ crown: 'gable' })}</g>
<g transform="translate(240 40) scale(0.85)">${tower({ crown: 'castle' })}</g>
${tower()}
</svg>`;
fs.writeFileSync(path.join(out, 'scene-background.svg'), sceneBackground);

const people = [120, 210, 640].map((x, i) => `<g transform="translate(${x} ${505 + i * 6})"><path d="M-14 -40 L0 -52 L14 -40 Z" fill="#c9a55a"/><rect x="-6" y="-40" width="12" height="26" fill="#2f3440"/><rect x="-5" y="-14" width="4" height="14" fill="#2f3440"/><rect x="1" y="-14" width="4" height="14" fill="#2f3440"/></g>`).join('');
const sceneReconstruction = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" preserveAspectRatio="xMidYMid slice">
${landscape({ sky: ['#dfe6e2', '#efe8d8'] })}
${tower({ crown: 'dome' })}
${people}
<rect x="0" y="0" width="800" height="600" fill="#b08a4a" opacity="0.18"/>
</svg>`;
fs.writeFileSync(path.join(out, 'scene-reconstruction.svg'), sceneReconstruction);

let scaffold = '';
for (let y = 150; y <= 470; y += 40) scaffold += `<line x1="320" y1="${y}" x2="480" y2="${y}" stroke="#a5793f" stroke-width="3"/>`;
for (const x of [322, 400, 478]) scaffold += `<line x1="${x}" y1="140" x2="${x}" y2="470" stroke="#a5793f" stroke-width="3"/>`;
const vines = `<path d="M342 470 Q330 400 352 360 Q340 320 360 280" stroke="#3f6e2f" stroke-width="6" fill="none"/><path d="M456 470 Q470 420 450 380" stroke="#3f6e2f" stroke-width="6" fill="none"/>`;
const sceneFutures = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" preserveAspectRatio="xMidYMid slice">
${landscape({ sky: ['#9fc6dc', '#e5f0ef'] })}
${tower({ crown: 'dome' })}${vines}<g opacity="0.85">${scaffold}</g>
</svg>`;
fs.writeFileSync(path.join(out, 'scene-futures.svg'), sceneFutures);
console.log('assets written to', out);
