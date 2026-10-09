// Synthetic, seeded source data: game_logs_1 (tabular) and attire_images_1 (visual)*.
// Real deployments would read these from the game's log warehouse and avatar renderer.
import fs from 'node:fs';
import path from 'node:path';
import { mulberry32, pick, weightedPick } from '../util.js';

export const MODES = ['ranked', 'casual', 'coop', 'creative', 'battle_royale'];
export const REGIONS = ['NA', 'EU', 'ASIA', 'SA'];
export const AGE_BANDS = ['13-17', '18-24', '25-34', '35+'];
export const SOCIAL_EVENTS = ['team_up', 'chat', 'gift'];

// Latent play styles used only to make the synthetic data structured.
const STYLES = [
  { name: 'competitor', modes: [6, 1, 1, 0.3, 4], social: 0.5, palette: ['#c0392b', '#2c3e50'], hats: ['cap', 'none'] },
  { name: 'socializer', modes: [0.5, 4, 3, 1, 1], social: 1.6, palette: ['#f39c12', '#e84393'], hats: ['hood', 'none'] },
  { name: 'builder', modes: [0.3, 1, 1, 6, 0.5], social: 0.7, palette: ['#27ae60', '#8e6e53'], hats: ['helmet', 'cap'] },
  { name: 'fashionista', modes: [0.5, 3, 1, 2, 1], social: 1.2, palette: ['#9b59b6', '#fd79a8'], hats: ['crown', 'bow'] },
  { name: 'squad', modes: [2, 1, 5, 0.5, 3], social: 1.3, palette: ['#2980b9', '#16a085'], hats: ['helmet', 'hood'] },
];
const PATTERNS = ['plain', 'stripes', 'dots', 'zigzag'];
const ACCESSORIES = ['none', 'scarf', 'backpack', 'wings', 'cape'];

export function generateData({ nPlayers = 120, seed = 7 } = {}) {
  const rng = mulberry32(seed);
  const players = [];
  for (let i = 0; i < nPlayers; i++) {
    const styleIdx = weightedPick(rng, [1, 1, 1, 1, 1]);
    const id = `P${String(i + 1).padStart(3, '0')}`;
    players.push({
      id,
      styleIdx,
      region: REGIONS[weightedPick(rng, [3, 3, 2, 1])],
      ageBand: AGE_BANDS[weightedPick(rng, [2, 4, 3, 1.5])],
      level: Math.round(5 + rng() * 95),
      spendTier: weightedPick(rng, [5, 3, 1.5, 0.5]),
      peakHour: (18 + Math.round((rng() - 0.5) * 10) + 24) % 24,
    });
  }

  const logs = [];
  let ts = Date.UTC(2026, 9, 1);
  for (const p of players) {
    const st = STYLES[p.styleIdx];
    const nSessions = 15 + Math.floor(rng() * 40);
    for (let s = 0; s < nSessions; s++) {
      const mode = MODES[weightedPick(rng, st.modes)];
      ts += Math.floor(rng() * 600000);
      logs.push({
        ts: new Date(ts).toISOString(),
        player: p.id,
        partner: '',
        event: 'match',
        mode,
        duration: Math.round(5 + rng() * (mode === 'creative' ? 60 : 25)),
        won: mode === 'creative' ? 0 : rng() < 0.35 + p.level / 400 ? 1 : 0,
      });
    }
    const nSocial = Math.floor(st.social * (4 + rng() * 10));
    for (let s = 0; s < nSocial; s++) {
      // Partners are biased towards same style and same region (communities).
      let partner;
      for (let tries = 0; tries < 20; tries++) {
        const cand = pick(rng, players);
        if (cand.id === p.id) continue;
        const affinity = (cand.styleIdx === p.styleIdx ? 0.6 : 0.08) + (cand.region === p.region ? 0.3 : 0);
        if (rng() < affinity) {
          partner = cand;
          break;
        }
      }
      if (!partner) continue;
      ts += Math.floor(rng() * 600000);
      logs.push({
        ts: new Date(ts).toISOString(),
        player: p.id,
        partner: partner.id,
        event: SOCIAL_EVENTS[weightedPick(rng, [4, 3, 1])],
        mode: MODES[weightedPick(rng, st.modes)],
        duration: 0,
        won: 0,
      });
    }
  }

  const attire = players.map((p) => {
    const st = STYLES[p.styleIdx];
    const primary = rng() < 0.75 ? st.palette[0] : pick(rng, STYLES).palette[0];
    const secondary = rng() < 0.7 ? st.palette[1] : pick(rng, STYLES).palette[1];
    return {
      id: p.id,
      svg: avatarSvg({
        primary,
        secondary,
        hat: rng() < 0.8 ? pick(rng, st.hats) : 'none',
        pattern: pick(rng, PATTERNS),
        accessory: p.styleIdx === 3 ? pick(rng, ['wings', 'cape', 'scarf']) : pick(rng, ACCESSORIES),
        skin: pick(rng, ['#f5d0b0', '#d9a066', '#a0663d', '#6b4226']),
      }),
    };
  });

  // Baseline profile rows (registration data) are also part of the logs export.
  const profiles = players.map(({ id, region, ageBand, level, spendTier, peakHour }) => ({ id, region, ageBand, level, spendTier, peakHour }));
  return { logs, profiles, attire };
}

export function avatarSvg({ primary, secondary, hat, pattern, accessory, skin }) {
  const pat = {
    plain: '',
    stripes: `<g stroke="${secondary}" stroke-width="4">${[52, 62, 72, 82].map((y) => `<line x1="30" y1="${y}" x2="70" y2="${y}"/>`).join('')}</g>`,
    dots: `<g fill="${secondary}">${[[40, 55], [60, 55], [50, 68], [40, 80], [60, 80]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3"/>`).join('')}</g>`,
    zigzag: `<polyline points="30,60 38,52 46,60 54,52 62,60 70,52" fill="none" stroke="${secondary}" stroke-width="3"/>`,
  }[pattern];
  const hats = {
    none: '',
    cap: `<path d="M34 26 Q50 10 66 26 Z" fill="${secondary}"/><rect x="58" y="24" width="16" height="4" fill="${secondary}"/>`,
    hood: `<path d="M30 34 Q50 4 70 34 L66 40 Q50 18 34 40 Z" fill="${primary}"/>`,
    crown: `<polygon points="36,22 40,10 46,18 50,8 54,18 60,10 64,22" fill="#f1c40f"/>`,
    helmet: `<path d="M32 30 Q50 6 68 30 Z" fill="#7f8c8d"/><rect x="32" y="28" width="36" height="4" fill="#95a5a6"/>`,
    bow: `<polygon points="50,20 40,14 40,26" fill="${secondary}"/><polygon points="50,20 60,14 60,26" fill="${secondary}"/>`,
  }[hat];
  const acc = {
    none: '',
    scarf: `<rect x="34" y="44" width="32" height="6" fill="${secondary}"/>`,
    backpack: `<rect x="22" y="50" width="9" height="26" rx="2" fill="#6d4c41"/>`,
    wings: `<path d="M30 55 Q8 40 14 70 Z" fill="#ecf0f1" stroke="#bdc3c7"/><path d="M70 55 Q92 40 86 70 Z" fill="#ecf0f1" stroke="#bdc3c7"/>`,
    cape: `<path d="M30 48 L22 96 L78 96 L70 48 Z" fill="${secondary}" opacity="0.8"/>`,
  }[accessory];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100" data-hat="${hat}" data-pattern="${pattern}" data-accessory="${accessory}">
<rect width="100" height="100" fill="#f4f6f8"/>${accessory === 'cape' ? acc : ''}
<rect x="30" y="46" width="40" height="42" rx="6" fill="${primary}"/>${pat}
<rect x="36" y="88" width="10" height="10" fill="#34495e"/><rect x="54" y="88" width="10" height="10" fill="#34495e"/>
<circle cx="50" cy="32" r="14" fill="${skin}"/>${hats}${accessory !== 'cape' ? acc : ''}
</svg>`;
}

/** Writes game_logs.csv, profiles.csv and attire/*.svg to dir if absent. */
export function ensureData(dir) {
  const logsPath = path.join(dir, 'game_logs.csv');
  if (fs.existsSync(logsPath)) return;
  const { logs, profiles, attire } = generateData();
  fs.mkdirSync(path.join(dir, 'attire'), { recursive: true });
  const toCsv = (rows) => [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).join(','))].join('\n');
  fs.writeFileSync(logsPath, toCsv(logs));
  fs.writeFileSync(path.join(dir, 'profiles.csv'), toCsv(profiles));
  for (const a of attire) fs.writeFileSync(path.join(dir, 'attire', `${a.id}.svg`), a.svg);
}

export function readCsv(file) {
  const [head, ...lines] = fs.readFileSync(file, 'utf8').trim().split('\n');
  const keys = head.split(',');
  return lines.map((l) => {
    const vals = l.split(',');
    const o = {};
    keys.forEach((k, i) => {
      const v = vals[i];
      o[k] = v !== '' && !Number.isNaN(Number(v)) && k !== 'ts' ? Number(v) : v;
    });
    return o;
  });
}
