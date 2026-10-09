// Builds the bundled sample library: r1 (records) + r2 (SVG poster images).
// Run with `npm run seed`. Images are drawn procedurally so the repo needs no binary assets.
import fs from 'node:fs';
import path from 'node:path';
import type { LibraryItem } from '../../shared/types.ts';

type Style = 'circles' | 'stripes' | 'grid' | 'waves' | 'type' | 'mountains' | 'blob' | 'sun' | 'diagonal' | 'dots';

interface Spec {
  title: string;
  description: string;
  creator: string;
  year: number;
  medium: string;
  style: Style;
  palette: [string, string, string, string]; // background, primary, secondary, accent
  word?: string;
}

const SPECS: Spec[] = [
  { title: 'Summer Jazz Nights', description: 'Festival poster with large overlapping warm circles evoking brass instruments and stage lights, bold sans-serif headline, playful rhythm.', creator: 'Studio Lumen', year: 2019, medium: 'screen print', style: 'circles', palette: ['#fff3e0', '#ff7043', '#ffb300', '#3e2723'], word: 'JAZZ' },
  { title: 'Northern Silence', description: 'Minimal landscape of layered cold blue mountains under a pale sky, calm and meditative, lots of negative space.', creator: 'Aino K.', year: 2021, medium: 'digital illustration', style: 'mountains', palette: ['#e3f2fd', '#1565c0', '#64b5f6', '#0d47a1'] },
  { title: 'Bauhaus Revisited', description: 'Strict modular grid of primary-colored squares and circles, geometric abstraction, homage to modernist design education.', creator: 'M. Weber', year: 2018, medium: 'offset print', style: 'grid', palette: ['#fafafa', '#d32f2f', '#1976d2', '#fbc02d'] },
  { title: 'Ocean Plastic', description: 'Environmental campaign poster with flowing teal waves and scattered fragments, urgent message about pollution, layered depth.', creator: 'Blue Commons', year: 2022, medium: 'digital', style: 'waves', palette: ['#e0f7fa', '#00838f', '#4dd0e1', '#ff5252'], word: 'SAVE' },
  { title: 'Type Is Image', description: 'Typographic poster where oversized black letters fill the frame and become abstract shapes, high contrast, editorial.', creator: 'Ferro Type', year: 2017, medium: 'letterpress', style: 'type', palette: ['#f5f5f5', '#111111', '#e53935', '#9e9e9e'], word: 'AaBb' },
  { title: 'Night Market', description: 'Vibrant neon dots and glowing lights on a dark background, bustling street food market, energetic nightlife atmosphere.', creator: 'Lin Q.', year: 2023, medium: 'digital illustration', style: 'dots', palette: ['#12002b', '#ff4081', '#00e5ff', '#ffea00'] },
  { title: 'Desert Sunrise', description: 'Retro travel poster with a large setting sun, horizontal bands of orange and pink, nostalgic seventies warmth.', creator: 'Atlas Prints', year: 2016, medium: 'screen print', style: 'sun', palette: ['#ffe0b2', '#ff6f00', '#f06292', '#5d4037'] },
  { title: 'Forest Lab', description: 'Organic green blob shapes like leaves and cells, biology meets design, soft natural texture, calm curiosity.', creator: 'Moss & Co', year: 2020, medium: 'risograph', style: 'blob', palette: ['#f1f8e9', '#2e7d32', '#9ccc65', '#33691e'] },
  { title: 'Speed Week', description: 'Dynamic diagonal stripes in red and black suggesting motion and racing, aggressive energy, sport event poster.', creator: 'Velo Graphics', year: 2015, medium: 'offset print', style: 'diagonal', palette: ['#ffffff', '#c62828', '#212121', '#ffca28'], word: 'GO' },
  { title: 'Quiet Library', description: 'Muted beige and brown vertical stripes like book spines, serif typography, warm scholarly and nostalgic mood.', creator: 'Paper House', year: 2014, medium: 'letterpress', style: 'stripes', palette: ['#efebe9', '#795548', '#bcaaa4', '#3e2723'] },
  { title: 'Synth Wave', description: 'Retro-futuristic sun with purple and magenta gradient bands, eighties nostalgia, electronic music event.', creator: 'Neon Arcade', year: 2021, medium: 'digital', style: 'sun', palette: ['#1a0033', '#e040fb', '#ff4081', '#00e5ff'] },
  { title: 'Children Science Fair', description: 'Playful bright circles and bubbles in candy colors, friendly rounded forms, cheerful educational event for kids.', creator: 'Kite Studio', year: 2022, medium: 'digital illustration', style: 'circles', palette: ['#fffde7', '#29b6f6', '#ef5350', '#66bb6a'], word: 'FUN' },
  { title: 'Alpine Ski Club', description: 'Vintage winter sports poster, white snowy peaks and red accents, crisp cold air, heritage travel style.', creator: 'Atlas Prints', year: 2013, medium: 'lithograph', style: 'mountains', palette: ['#fafafa', '#b71c1c', '#90a4ae', '#263238'] },
  { title: 'Data Rhythm', description: 'Systematic grid of small colored squares visualizing data, rational and precise, technology conference identity.', creator: 'Index Lab', year: 2024, medium: 'generative', style: 'grid', palette: ['#0b1d2a', '#26c6da', '#7e57c2', '#ffee58'] },
  { title: 'Tidal Dance', description: 'Contemporary dance festival poster with sweeping layered waves in coral and navy, fluid movement and grace.', creator: 'Studio Lumen', year: 2020, medium: 'screen print', style: 'waves', palette: ['#fff8f5', '#ff8a65', '#1a237e', '#ffd54f'], word: 'MOVE' },
  { title: 'Protest Voices', description: 'Bold black and red typographic poster with stacked heavy letters, political activism, loud urgent message.', creator: 'Ferro Type', year: 2019, medium: 'screen print', style: 'type', palette: ['#ffeb3b', '#000000', '#d50000', '#ffffff'], word: 'NOW' },
  { title: 'Coffee Ritual', description: 'Warm brown organic blob forms like steam and beans, cozy morning cafe branding, handmade feeling.', creator: 'Moss & Co', year: 2018, medium: 'risograph', style: 'blob', palette: ['#fbe9e7', '#6d4c41', '#d7ccc8', '#ff7043'] },
  { title: 'Polka Pop', description: 'Pop-art halftone dots in pink and yellow, comic book energy, humorous retro advertising feel.', creator: 'Kite Studio', year: 2017, medium: 'offset print', style: 'dots', palette: ['#fff59d', '#ec407a', '#1e88e5', '#212121'] },
  { title: 'Architecture Biennale', description: 'Strong diagonal planes and shadows in grey and orange, structural geometry, modern architecture exhibition.', creator: 'M. Weber', year: 2023, medium: 'digital', style: 'diagonal', palette: ['#eceff1', '#546e7a', '#ff6d00', '#263238'] },
  { title: 'Textile Archive', description: 'Rhythmic vertical stripes in indigo and ochre like woven fabric, craft heritage, museum exhibition poster.', creator: 'Paper House', year: 2022, medium: 'screen print', style: 'stripes', palette: ['#fff8e1', '#283593', '#ffa000', '#8d6e63'] },
  { title: 'Moon Phases', description: 'Minimal sequence of circles on deep navy representing the lunar cycle, quiet cosmic wonder, astronomy talk.', creator: 'Aino K.', year: 2024, medium: 'digital illustration', style: 'circles', palette: ['#0a1931', '#fafafa', '#90caf9', '#ffd54f'] },
  { title: 'Spring Garden', description: 'Soft pastel blobs like petals and leaves, gentle blooming nature, floral market announcement.', creator: 'Lin Q.', year: 2021, medium: 'watercolor scan', style: 'blob', palette: ['#fce4ec', '#f48fb1', '#a5d6a7', '#ce93d8'] },
  { title: 'Signal Noise', description: 'Glitchy dense dots and scanlines in acid green on black, cyber aesthetic, experimental electronic sound art.', creator: 'Index Lab', year: 2022, medium: 'generative', style: 'dots', palette: ['#000000', '#76ff03', '#00e676', '#ffffff'] },
  { title: 'Harvest Fest', description: 'Rural autumn festival poster with a big golden sun over rolling fields, warm earthy tones, community celebration.', creator: 'Velo Graphics', year: 2018, medium: 'lithograph', style: 'sun', palette: ['#fff3e0', '#ef6c00', '#8d6e63', '#558b2f'], word: 'FEST' },
];

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export function drawPoster(spec: Spec, seed: number): string {
  const W = 300;
  const H = 400;
  const [bg, p, s, a] = spec.palette;
  const r = rng(seed + 7);
  const els: string[] = [];
  switch (spec.style) {
    case 'circles':
      for (let i = 0; i < 7; i++) els.push(`<circle cx="${40 + r() * 220}" cy="${50 + r() * 260}" r="${25 + r() * 70}" fill="${[p, s, a][i % 3]}" opacity="0.8"/>`);
      break;
    case 'stripes':
      for (let i = 0; i < 12; i++) els.push(`<rect x="${i * 25}" y="${40 + r() * 60}" width="${14 + r() * 8}" height="${240 + r() * 60}" fill="${[p, s, a][i % 3]}"/>`);
      break;
    case 'grid':
      for (let gx = 0; gx < 5; gx++)
        for (let gy = 0; gy < 6; gy++) {
          const c = [p, s, a, bg][Math.floor(r() * 4)];
          els.push(r() > 0.5 ? `<rect x="${20 + gx * 52}" y="${20 + gy * 52}" width="46" height="46" fill="${c}"/>` : `<circle cx="${43 + gx * 52}" cy="${43 + gy * 52}" r="23" fill="${c}"/>`);
        }
      break;
    case 'waves':
      for (let i = 0; i < 6; i++) {
        const y = 120 + i * 40;
        els.push(`<path d="M0 ${y} C 75 ${y - 50 - r() * 30}, 150 ${y + 50}, 300 ${y - 20} L300 400 L0 400 Z" fill="${[p, s, a][i % 3]}" opacity="0.75"/>`);
      }
      break;
    case 'type':
      els.push(`<text x="10" y="230" font-family="Helvetica, Arial, sans-serif" font-weight="900" font-size="150" fill="${p}">${(spec.word ?? 'Aa').slice(0, 2)}</text>`);
      els.push(`<text x="10" y="360" font-family="Helvetica, Arial, sans-serif" font-weight="900" font-size="130" fill="${s}">${(spec.word ?? 'Aa').slice(2) || '!'}</text>`);
      els.push(`<rect x="0" y="250" width="300" height="12" fill="${a}"/>`);
      break;
    case 'mountains':
      for (let i = 0; i < 4; i++) {
        const base = 220 + i * 45;
        els.push(`<path d="M0 ${base} L${60 + r() * 40} ${base - 120 + i * 10} L${150 + r() * 30} ${base - 40} L${220 + r() * 30} ${base - 140 + i * 15} L300 ${base - 30} L300 400 L0 400 Z" fill="${[s, p, a, p][i]}" opacity="${0.6 + i * 0.1}"/>`);
      }
      break;
    case 'blob':
      for (let i = 0; i < 6; i++) {
        const cx = 50 + r() * 200;
        const cy = 60 + r() * 260;
        const k = 30 + r() * 50;
        els.push(`<path d="M${cx} ${cy - k} C ${cx + k * 1.4} ${cy - k}, ${cx + k} ${cy + k * 1.2}, ${cx} ${cy + k} C ${cx - k * 1.3} ${cy + k}, ${cx - k * 1.1} ${cy - k * 0.8}, ${cx} ${cy - k} Z" fill="${[p, s, a][i % 3]}" opacity="0.85"/>`);
      }
      break;
    case 'sun':
      els.push(`<circle cx="150" cy="200" r="100" fill="${p}"/>`);
      for (let i = 0; i < 5; i++) els.push(`<rect x="0" y="${215 + i * 22}" width="300" height="${6 + i * 3}" fill="${bg}"/>`);
      els.push(`<rect x="0" y="300" width="300" height="100" fill="${a}"/>`);
      els.push(`<rect x="0" y="300" width="300" height="10" fill="${s}"/>`);
      break;
    case 'diagonal':
      for (let i = -4; i < 10; i++) els.push(`<polygon points="${i * 45},0 ${i * 45 + 25},0 ${i * 45 - 175},400 ${i * 45 - 200},400" fill="${[p, s][((i % 2) + 2) % 2]}"/>`);
      els.push(`<rect x="30" y="140" width="${120 + r() * 100}" height="90" fill="${a}"/>`);
      break;
    case 'dots':
      for (let i = 0; i < 70; i++) els.push(`<circle cx="${r() * 300}" cy="${r() * 360}" r="${3 + r() * 16}" fill="${[p, s, a][i % 3]}" opacity="${0.5 + r() * 0.5}"/>`);
      break;
  }
  const caption = spec.style === 'type' ? '' : `<text x="16" y="385" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="20" fill="${a === bg ? p : a}">${spec.word ?? spec.title.toUpperCase().slice(0, 18)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${bg}"/>${els.join('')}${caption}</svg>`;
}

export function seedLibrary(dataDir: string): LibraryItem[] {
  const imgDir = path.join(dataDir, 'images');
  fs.mkdirSync(imgDir, { recursive: true });
  const items: LibraryItem[] = SPECS.map((spec, i) => {
    const id = `lib-${String(i + 1).padStart(2, '0')}`;
    fs.writeFileSync(path.join(imgDir, `${id}.svg`), drawPoster(spec, i * 31));
    return { id, title: spec.title, description: spec.description, creator: spec.creator, year: spec.year, medium: spec.medium, image: `/images/${id}.svg` };
  });
  fs.writeFileSync(path.join(dataDir, 'library.json'), JSON.stringify(items, null, 2));
  return items;
}

if (process.argv[1]?.endsWith('seed.ts')) {
  const items = seedLibrary(path.resolve('data'));
  console.log(`seeded ${items.length} library items into data/`);
}
