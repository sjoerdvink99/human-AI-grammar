// Synthetic source data: game_logs_1 (tabular) and attire_images_1 (visual)*.
// Generated deterministically from a seed so every run sees the same world.
import { CATEGORIES, type Attire, type Category, type Dataset, type GameLog } from "../shared/types.ts";

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Hidden archetypes that drive both the drawings and player tastes. The model never sees these labels.
const ARCHETYPES = [
  { key: "pastel", palette: ["#f9c6d3", "#fde2e4", "#cdeac0", "#bde0fe"], motif: "heart", words: ["Bunny", "Candy", "Petal", "Cloud"] },
  { key: "street", palette: ["#1f1f1f", "#4a4e69", "#e63946", "#8d99ae"], motif: "spike", words: ["Rivet", "Shadow", "Chrome", "Neon"] },
  { key: "royal", palette: ["#6a040f", "#d4af37", "#f8f1e5", "#3c096c"], motif: "lace", words: ["Velvet", "Regal", "Crown", "Silk"] },
  { key: "athletic", palette: ["#0077b6", "#ffffff", "#ffb703", "#06d6a0"], motif: "stripe", words: ["Sprint", "Dash", "Court", "Track"] },
  { key: "mystic", palette: ["#5a189a", "#9d4edd", "#48cae4", "#e0aaff"], motif: "star", words: ["Astral", "Rune", "Moon", "Spirit"] },
  { key: "earthy", palette: ["#606c38", "#dda15e", "#bc6c25", "#fefae0"], motif: "leaf", words: ["Moss", "Fern", "Clay", "Grove"] },
];

const NOUNS: Record<Category, string[]> = {
  hat: ["Cap", "Hood", "Tiara", "Beanie"],
  top: ["Jacket", "Tunic", "Tee", "Robe"],
  bottom: ["Skirt", "Pants", "Shorts", "Kilt"],
  shoes: ["Boots", "Sneakers", "Slippers", "Heels"],
  accessory: ["Charm", "Cape", "Wings", "Bag"],
};

function shape(cat: Category, fill: string, stroke: string): string {
  switch (cat) {
    case "hat":
      return `<path d="M20 70 Q50 10 80 70 Z" fill="${fill}" stroke="${stroke}" stroke-width="3"/><rect x="12" y="66" width="76" height="10" rx="5" fill="${stroke}"/>`;
    case "top":
      return `<path d="M30 20 L15 35 L25 45 L30 40 L30 85 L70 85 L70 40 L75 45 L85 35 L70 20 L58 20 Q50 30 42 20 Z" fill="${fill}" stroke="${stroke}" stroke-width="3"/>`;
    case "bottom":
      return `<path d="M30 20 L70 20 L80 85 L57 85 L50 45 L43 85 L20 85 Z" fill="${fill}" stroke="${stroke}" stroke-width="3"/>`;
    case "shoes":
      return `<path d="M15 60 L15 40 L40 40 L45 55 L85 62 L85 75 L15 75 Z" fill="${fill}" stroke="${stroke}" stroke-width="3"/>`;
    case "accessory":
      return `<circle cx="50" cy="50" r="30" fill="${fill}" stroke="${stroke}" stroke-width="3"/>`;
  }
}

function motif(kind: string, color: string): string {
  switch (kind) {
    case "heart":
      return `<path d="M50 62 C35 50 38 38 50 45 C62 38 65 50 50 62 Z" fill="${color}"/>`;
    case "spike":
      return `<path d="M30 30 L35 18 L40 30 L45 18 L50 30 L55 18 L60 30 L65 18 L70 30" fill="none" stroke="${color}" stroke-width="3"/><circle cx="40" cy="55" r="3" fill="${color}"/><circle cx="60" cy="55" r="3" fill="${color}"/>`;
    case "lace":
      return `<path d="M30 50 q5 -8 10 0 q5 -8 10 0 q5 -8 10 0 q5 -8 10 0" fill="none" stroke="${color}" stroke-width="2"/><circle cx="50" cy="40" r="4" fill="${color}"/>`;
    case "stripe":
      return `<rect x="30" y="45" width="40" height="5" fill="${color}"/><rect x="30" y="56" width="40" height="5" fill="${color}"/>`;
    case "star":
      return `<path d="M50 35 L54 46 L66 46 L56 53 L60 65 L50 58 L40 65 L44 53 L34 46 L46 46 Z" fill="${color}"/>`;
    case "leaf":
      return `<path d="M40 60 Q50 30 62 42 Q58 60 40 60 Z" fill="${color}"/>`;
    default:
      return "";
  }
}

export interface HiddenTruth {
  attireArchetype: Record<string, number>;
  playerCommunity: Record<string, number>;
}

export function generateDataset(seed = 7, nPlayers = 60): Dataset & { truth: HiddenTruth } {
  const r = rng(seed);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];

  // attire_images_1
  const attire_images: Attire[] = [];
  const attireArchetype: Record<string, number> = {};
  let idx = 0;
  ARCHETYPES.forEach((a, ai) => {
    CATEGORIES.forEach((cat) => {
      const variants = cat === "top" || cat === "accessory" ? 2 : 1;
      for (let v = 0; v < variants; v++) {
        const id = `A${String(++idx).padStart(2, "0")}`;
        const fill = a.palette[(v + ai) % a.palette.length];
        const stroke = a.palette[(v + 1) % a.palette.length];
        const accent = a.palette[(v + 2) % a.palette.length];
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fafafa"/>${shape(cat, fill, stroke)}${motif(a.motif, accent)}</svg>`;
        attire_images.push({
          id,
          name: `${pick(a.words)} ${pick(NOUNS[cat])}`,
          category: cat,
          price: Math.round(50 + r() * 450),
          svg,
        });
        attireArchetype[id] = ai;
      }
    });
  });

  // players in 4 social communities with archetype tastes (two main archetypes each, plus noise)
  const communities = [
    [0, 4],
    [1, 3],
    [2, 0],
    [5, 1],
  ];
  const players = Array.from({ length: nPlayers }, (_, i) => `P${String(i + 1).padStart(2, "0")}`);
  const playerCommunity: Record<string, number> = {};
  players.forEach((p, i) => (playerCommunity[p] = i % communities.length));

  const game_logs: GameLog[] = [];
  let ts = Date.UTC(2026, 9, 1);
  const tick = () => (ts += Math.floor(r() * 3_600_000));
  for (const p of players) {
    const c = playerCommunity[p];
    const activity = 0.3 + r() * 1.2;
    const [a1, a2] = communities[c];
    const mates = players.filter((q) => q !== p && playerCommunity[q] === c);
    const outsiders = players.filter((q) => playerCommunity[q] !== c);
    const nSocial = Math.round(8 + activity * 20);
    for (let k = 0; k < nSocial; k++) {
      const other = r() < 0.85 ? pick(mates) : pick(outsiders);
      const e = r();
      game_logs.push({ ts: tick(), player_id: p, event: e < 0.5 ? "team_up" : e < 0.85 ? "chat" : "gift", target_id: other });
    }
    const nShop = Math.round(4 + activity * 14);
    for (let k = 0; k < nShop; k++) {
      const u = r();
      const arch = u < 0.5 ? a1 : u < 0.8 ? a2 : Math.floor(r() * ARCHETYPES.length);
      const items = attire_images.filter((x) => attireArchetype[x.id] === arch);
      const item = pick(items);
      game_logs.push({ ts: tick(), player_id: p, event: r() < 0.45 ? "purchase" : "try_on", target_id: item.id });
    }
  }
  game_logs.sort((a, b) => a.ts - b.ts);
  return { game_logs, attire_images, truth: { attireArchetype, playerCommunity } };
}
