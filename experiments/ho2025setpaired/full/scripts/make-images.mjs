// Generates the simple SVG illustrations for the sample storybook library.
// Run: node scripts/make-images.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'books');
mkdirSync(out, { recursive: true });

const W = 640, H = 420;
const svg = (body, title) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}">${body}</svg>\n`;

const sky = (c = '#bfe3ff') => `<rect width="${W}" height="${H}" fill="${c}"/>`;
const ground = (c = '#8fd16a', y = 300) => `<rect y="${y}" width="${W}" height="${H - y}" fill="${c}"/>`;
const sun = (x, y, r = 45) =>
  `<g><circle cx="${x}" cy="${y}" r="${r}" fill="#ffd93b"/>${Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4, x1 = x + Math.cos(a) * (r + 8), y1 = y + Math.sin(a) * (r + 8), x2 = x + Math.cos(a) * (r + 25), y2 = y + Math.sin(a) * (r + 25);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#ffc400" stroke-width="6" stroke-linecap="round"/>`;
  }).join('')}</g>`;
const cloud = (x, y, s = 1, c = '#ffffff') =>
  `<g transform="translate(${x} ${y}) scale(${s})" fill="${c}"><ellipse cx="0" cy="0" rx="60" ry="35"/><ellipse cx="45" cy="-15" rx="45" ry="35"/><ellipse cx="-45" cy="5" rx="40" ry="28"/><ellipse cx="80" cy="8" rx="35" ry="25"/></g>`;
const rain = (x0, x1, y0, y1) => {
  let s = '';
  for (let x = x0; x < x1; x += 38) for (let y = y0 + ((x / 38) % 2) * 20; y < y1; y += 55)
    s += `<path d="M${x} ${y} q-6 12 0 16 q6 -4 0 -16z" fill="#3d8fe0"/>`;
  return s;
};
const barn = (x, y) =>
  `<g transform="translate(${x} ${y})"><rect x="0" y="40" width="130" height="110" fill="#c8312e"/><polygon points="-10,45 65,-10 140,45" fill="#8a1f1d"/><rect x="40" y="80" width="50" height="70" fill="#fff"/><line x1="40" y1="80" x2="90" y2="150" stroke="#c8312e" stroke-width="5"/><line x1="90" y1="80" x2="40" y2="150" stroke="#c8312e" stroke-width="5"/></g>`;
const duck = (x, y, s = 1, smile = true) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="20" rx="40" ry="30" fill="#ffd400"/><circle cx="25" cy="-20" r="24" fill="#ffd400"/><polygon points="45,-22 70,-15 45,-10" fill="#ff8a00"/><circle cx="32" cy="-26" r="4" fill="#222"/>${smile ? '<path d="M22 -10 q8 6 16 0" stroke="#222" stroke-width="2" fill="none"/>' : ''}<path d="M-25 15 q15 -20 35 0" stroke="#e6b800" stroke-width="4" fill="none"/><line x1="-8" y1="48" x2="-8" y2="62" stroke="#ff8a00" stroke-width="5"/><line x1="10" y1="48" x2="10" y2="62" stroke="#ff8a00" stroke-width="5"/></g>`;
const goose = (x, y) =>
  `<g transform="translate(${x} ${y})"><ellipse cx="0" cy="30" rx="55" ry="40" fill="#fafafa" stroke="#ccc"/><rect x="18" y="-50" width="18" height="70" rx="9" fill="#fafafa" stroke="#ccc"/><circle cx="30" cy="-55" r="22" fill="#fafafa" stroke="#ccc"/><polygon points="50,-58 75,-50 50,-45" fill="#ff8a00"/><circle cx="36" cy="-60" r="8" fill="none" stroke="#333" stroke-width="2"/><circle cx="22" cy="-60" r="8" fill="none" stroke="#333" stroke-width="2"/><circle cx="36" cy="-60" r="3" fill="#222"/></g>`;
const puddle = (x, y, rx, ry) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#4aa3f0" stroke="#2f7fc4" stroke-width="3"/>`;
const person = (x, y, { shirt = '#7b5cd6', skin = '#8d5a3b', hair = '#1d1d1d', mood = 'smile', curly = false } = {}) =>
  `<g transform="translate(${x} ${y})"><rect x="-28" y="0" width="56" height="75" rx="18" fill="${shirt}"/><circle cx="0" cy="-28" r="28" fill="${skin}"/>${curly
    ? `<g fill="${hair}">${[-24, -12, 0, 12, 24].map((dx) => `<circle cx="${dx}" cy="-52" r="12"/>`).join('')}</g>`
    : `<path d="M-28 -32 q28 -40 56 0 q-28 -18 -56 0z" fill="${hair}"/>`}<circle cx="-10" cy="-30" r="3.5" fill="#111"/><circle cx="10" cy="-30" r="3.5" fill="#111"/>${mood === 'smile'
    ? '<path d="M-10 -16 q10 10 20 0" stroke="#111" stroke-width="3" fill="none"/>'
    : '<path d="M-10 -12 q10 -8 20 0" stroke="#111" stroke-width="3" fill="none"/>'}<rect x="-22" y="72" width="14" height="30" fill="#334"/><rect x="8" y="72" width="14" height="30" fill="#334"/></g>`;
const sprout = (x, y) => `<g transform="translate(${x} ${y})"><line x1="0" y1="0" x2="0" y2="-40" stroke="#2e8b3a" stroke-width="5"/><ellipse cx="-14" cy="-40" rx="14" ry="7" fill="#3cb44b"/><ellipse cx="14" cy="-44" rx="14" ry="7" fill="#3cb44b"/></g>`;
const mound = (x, y, hole = false) => hole ? `<ellipse cx="${x}" cy="${y}" rx="22" ry="8" fill="#5b3a1e"/>` : `<ellipse cx="${x}" cy="${y}" rx="26" ry="10" fill="#7a4e2a"/>`;
const sunflower = (x, y, h = 180) =>
  `<g transform="translate(${x} ${y})"><line x1="0" y1="0" x2="0" y2="${-h}" stroke="#2e8b3a" stroke-width="8"/><ellipse cx="-20" cy="${-h / 2}" rx="22" ry="9" fill="#3cb44b"/><g transform="translate(0 ${-h})">${Array.from({ length: 12 }, (_, i) => `<ellipse cx="0" cy="-34" rx="10" ry="22" fill="#ffcc00" transform="rotate(${i * 30})"/>`).join('')}<circle r="22" fill="#6b3e1f"/></g></g>`;
const cat = (x, y, apron = true) =>
  `<g transform="translate(${x} ${y})"><ellipse cx="0" cy="40" rx="42" ry="55" fill="#9aa0a6"/>${apron ? '<rect x="-28" y="20" width="56" height="60" rx="8" fill="#fff"/>' : ''}<circle cx="0" cy="-30" r="38" fill="#9aa0a6"/><polygon points="-34,-50 -24,-88 -6,-62" fill="#9aa0a6"/><polygon points="34,-50 24,-88 6,-62" fill="#9aa0a6"/><circle cx="-13" cy="-34" r="5" fill="#1b3"/><circle cx="13" cy="-34" r="5" fill="#1b3"/><polygon points="-5,-20 5,-20 0,-14" fill="#f7a"/><path d="M0 -14 q-8 8 -14 2 M0 -14 q8 8 14 2" stroke="#333" stroke-width="2" fill="none"/><g stroke="#555" stroke-width="1.5"><line x1="-12" y1="-18" x2="-40" y2="-24"/><line x1="-12" y1="-14" x2="-40" y2="-12"/><line x1="12" y1="-18" x2="40" y2="-24"/><line x1="12" y1="-14" x2="40" y2="-12"/></g></g>`;
const cafe = (x, y) =>
  `<g transform="translate(${x} ${y})"><rect x="0" y="0" width="300" height="220" fill="#f3e2c7"/>${Array.from({ length: 6 }, (_, i) => `<rect x="${i * 50}" y="-10" width="50" height="40" fill="${i % 2 ? '#fff' : '#e8505b'}"/>`).join('')}<rect x="90" y="40" width="120" height="34" rx="6" fill="#6b3e1f"/><text x="150" y="65" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#fff" font-weight="bold">CAFÉ</text><rect x="200" y="100" width="70" height="120" fill="#8b5a2b"/><rect x="205" y="105" width="60" height="110" fill="#3a2a1a"/><rect x="25" y="100" width="140" height="70" fill="#a9d8f5" stroke="#6b3e1f" stroke-width="5"/></g>`;
const table = (x, y, c) => `<g transform="translate(${x} ${y})"><rect x="-70" y="0" width="140" height="16" rx="4" fill="${c}"/><rect x="-60" y="16" width="10" height="70" fill="${c}"/><rect x="50" y="16" width="10" height="70" fill="${c}"/></g>`;
const cup = (x, y) => `<g transform="translate(${x} ${y})"><rect x="-14" y="-28" width="28" height="28" rx="4" fill="#fff" stroke="#555" stroke-width="2"/><path d="M14 -22 q12 0 12 9 q0 9 -12 9" fill="none" stroke="#555" stroke-width="3"/></g>`;
const mouse = (x, y) => `<g transform="translate(${x} ${y})"><ellipse cx="0" cy="0" rx="22" ry="16" fill="#8b5a3c"/><circle cx="18" cy="-10" r="12" fill="#8b5a3c"/><circle cx="14" cy="-24" r="8" fill="#c48a6a"/><circle cx="22" cy="-12" r="2.5" fill="#111"/><path d="M-22 4 q-20 4 -26 -10" stroke="#8b5a3c" stroke-width="3" fill="none"/></g>`;
const rabbit = (x, y) => `<g transform="translate(${x} ${y})"><ellipse cx="0" cy="10" rx="28" ry="32" fill="#fff" stroke="#bbb"/><circle cx="0" cy="-30" r="20" fill="#fff" stroke="#bbb"/><ellipse cx="-8" cy="-70" rx="7" ry="24" fill="#fff" stroke="#bbb"/><ellipse cx="8" cy="-70" rx="7" ry="24" fill="#fff" stroke="#bbb"/><circle cx="-7" cy="-32" r="3" fill="#111"/><circle cx="7" cy="-32" r="3" fill="#111"/><circle cx="0" cy="-24" r="3" fill="#f7a"/></g>`;
const bird = (x, y) => `<g transform="translate(${x} ${y})"><ellipse cx="0" cy="0" rx="20" ry="15" fill="#e53935"/><circle cx="16" cy="-12" r="10" fill="#e53935"/><polygon points="25,-13 36,-10 25,-7" fill="#ffb300"/><circle cx="19" cy="-14" r="2.5" fill="#111"/><path d="M-6 -4 q-10 -14 -22 -4" fill="#b71c1c"/></g>`;
const cookie = (x, y, cut = false) => `<g transform="translate(${x} ${y})"><circle r="26" fill="#d9a35b" stroke="#a8742f" stroke-width="3"/><circle cx="-8" cy="-6" r="3.5" fill="#5a3410"/><circle cx="9" cy="4" r="3.5" fill="#5a3410"/><circle cx="-2" cy="12" r="3" fill="#5a3410"/>${cut ? '<line x1="0" y1="-28" x2="0" y2="28" stroke="#fff6e5" stroke-width="4"/>' : ''}</g>`;
const heart = (x, y) => `<path transform="translate(${x} ${y})" d="M0 10 C -25 -10, -12 -30, 0 -15 C 12 -30, 25 -10, 0 10z" fill="#e8505b"/>`;
const bubbles = (x, y) => [0, 1, 2, 3, 4].map((i) => `<circle cx="${x + i * 22 - 40}" cy="${y - (i % 2) * 18}" r="${8 + (i % 3) * 3}" fill="#e8f6ff" stroke="#9cd" />`).join('');
const label = (t) => `<rect x="0" y="${H - 54}" width="${W}" height="54" fill="rgba(0,0,0,0.45)"/><text x="${W / 2}" y="${H - 18}" text-anchor="middle" font-family="Georgia, serif" font-size="30" fill="#fff">${t}</text>`;

const images = {
  'pip-puddle-cover': svg(sky('#a6d4ff') + cloud(470, 90) + sun(120, 90) + ground() + puddle(320, 345, 140, 30) + duck(320, 300, 1.4) + label('Pip and the Big Puddle'), 'Pip and the Big Puddle cover'),
  'pip-puddle-1': svg(sky('#9fb3c4') + cloud(260, 90, 1.4, '#7d8a96') + rain(40, 600, 140, 300) + barn(450, 150) + ground() + duck(220, 290, 1.2, false), 'Duckling in the rain'),
  'pip-puddle-2': svg(sky('#aac4d8') + rain(40, 600, 30, 200) + barn(460, 150) + ground() + puddle(260, 340, 150, 34) + duck(260, 300, 1.2) + bubbles(260, 270) + bubbles(330, 285), 'Duckling splashing'),
  'pip-puddle-3': svg(sky('#8fd0ff') + sun(500, 90, 55) + ground() + `<ellipse cx="250" cy="345" rx="110" ry="26" fill="#6aa84f"/>` + puddle(250, 345, 70, 16) + duck(420, 300, 1.1), 'Sun shrinking the puddle'),
  'pip-puddle-4': svg(sky('#9fd8ff') + cloud(330, 70, 0.8) + ground() + `<ellipse cx="320" cy="345" rx="90" ry="18" fill="#a27b4f"/>` + [280, 320, 360].map((x) => `<path d="M${x} 320 q10 -20 0 -40 q-10 -20 0 -40 q10 -20 0 -40" stroke="#ffffff" stroke-width="4" fill="none" stroke-dasharray="6 6"/>`).join('') + goose(150, 260) + duck(500, 300, 1.0), 'Grandma Goose explains'),
  'pip-puddle-5': svg(sky('#b8dcff') + cloud(320, 90, 1.3, '#8c98a4') + barn(460, 150) + ground() + duck(220, 300, 1.2), 'A new cloud'),
  'mila-garden-cover': svg(sky('#cdefff') + sun(540, 80) + ground('#9fd77a') + sunflower(200, 340, 200) + sunflower(300, 340, 230) + sunflower(400, 340, 190) + label('Mila Grows a Garden'), 'Mila Grows a Garden cover'),
  'mila-garden-1': svg(sky('#cdefff') + ground('#9fd77a', 280) + `<rect x="120" y="300" width="420" height="60" fill="#8b5a2b"/>` + mound(200, 325, true) + mound(330, 325, true) + mound(460, 325, true) + person(110, 210, { curly: true, shirt: '#e8505b' }) + `<g transform="translate(560 330) rotate(-30)"><rect x="-4" y="-50" width="8" height="50" fill="#8b5a2b"/><path d="M-14 0 h28 l-14 26z" fill="#999"/></g>`, 'Mila plants seeds'),
  'mila-garden-2': svg(sky('#cdefff') + sun(540, 80) + ground('#9fd77a', 280) + `<rect x="120" y="300" width="420" height="60" fill="#8b5a2b"/>` + mound(200, 325) + mound(330, 325) + mound(460, 325) + person(100, 210, { curly: true, shirt: '#e8505b' }) + `<g transform="translate(170 230)"><rect x="0" y="0" width="60" height="45" rx="8" fill="#2e8b3a"/><polygon points="60,10 110,-10 112,0 60,25" fill="#2e8b3a"/></g>` + rain(250, 320, 250, 300), 'Watering the seeds'),
  'mila-garden-3': svg(sky('#cdefff') + ground('#9fd77a', 280) + `<rect x="120" y="300" width="420" height="60" fill="#8b5a2b"/>` + sprout(200, 325) + sprout(330, 325) + mound(460, 325, true) + person(90, 210, { curly: true, shirt: '#e8505b', mood: 'sad' }), 'Two sprouts and an empty spot'),
  'mila-garden-4': svg(sky('#cdefff') + ground('#9fd77a', 280) + `<rect x="120" y="300" width="420" height="60" fill="#8b5a2b"/>` + sprout(200, 325) + sprout(330, 325) + mound(460, 325, true) + person(410, 200, { curly: true, shirt: '#e8505b' }) + person(520, 200, { shirt: '#ff8c1a', skin: '#c98b5e' }), 'Mila and Omar plant together'),
  'mila-garden-5': svg(sky('#cdefff') + sun(560, 70) + ground('#bdbdbd', 330) + sunflower(90, 330, 220) + sunflower(170, 330, 250) + sunflower(250, 330, 210) + person(380, 230, { curly: true, shirt: '#e8505b' }) + person(460, 230, { shirt: '#ff8c1a', skin: '#c98b5e' }) + person(560, 230, { shirt: '#3a7bd5', skin: '#f1c7a5', hair: '#a0522d' }) + `<rect x="485" y="250" width="22" height="28" fill="#f5deb3" stroke="#8b5a2b"/>`, 'Sharing seeds'),
  'cat-cafe-cover': svg(sky('#ffe9d6') + cafe(170, 90) + ground('#c9b79c', 310) + cat(110, 240) + label('The Counting Cat Café'), 'The Counting Cat Café cover'),
  'cat-cafe-1': svg(sky('#d6ecff') + cafe(230, 80) + ground('#c9b79c', 300) + cat(130, 250), 'Miss Whiskers at her café'),
  'cat-cafe-2': svg(`<rect width="${W}" height="${H}" fill="#fff4e0"/>` + `<rect y="320" width="${W}" height="100" fill="#d7b98e"/>` + table(200, 250, '#3a7bd5') + cup(170, 250) + cup(230, 250) + table(450, 250, '#f2c200') + cup(420, 250) + cup(480, 250) + cat(560, 200, true), 'Cups on two tables'),
  'cat-cafe-3': svg(`<rect width="${W}" height="${H}" fill="#fff4e0"/>` + `<rect y="320" width="${W}" height="100" fill="#d7b98e"/>` + `<rect x="60" y="60" width="160" height="260" fill="#8b5a2b"/>` + `<path d="M140 30 q-20 0 -20 25 h40 q0 -25 -20 -25z" fill="#f2c200"/><path d="M110 25 l-10 -10 M170 25 l10 -10 M140 15 v-12" stroke="#f2c200" stroke-width="3"/>` + mouse(280, 320) + mouse(340, 330) + mouse(400, 320) + rabbit(480, 300) + bird(570, 280), 'Friends arrive'),
  'cat-cafe-4': svg(`<rect width="${W}" height="${H}" fill="#fff4e0"/>` + `<rect x="80" y="170" width="380" height="180" rx="10" fill="#555"/>` + [0, 1, 2, 3, 4, 5].map((i) => cookie(140 + (i % 3) * 130, 220 + Math.floor(i / 3) * 80, true)).join('') + cat(550, 220), 'Six cookies cut in half'),
  'cat-cafe-5': svg(`<rect width="${W}" height="${H}" fill="#e8f5ff"/>` + `<rect x="60" y="250" width="360" height="100" fill="#cfd8dc"/><rect x="90" y="260" width="300" height="40" rx="10" fill="#90caf9"/>` + bubbles(180, 250) + bubbles(300, 240) + mouse(120, 230) + mouse(200, 225) + rabbit(290, 220) + bird(370, 220) + cat(540, 220) + heart(540, 110), 'Washing cups together'),
};

for (const [name, content] of Object.entries(images)) writeFileSync(join(out, `${name}.svg`), content);
console.log(`wrote ${Object.keys(images).length} images to ${out}`);
