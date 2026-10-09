import type { Project } from "../shared/types.js";

const now = new Date().toISOString();

const svgForest = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
<rect width="400" height="300" fill="#1d2b4a"/>
<circle cx="320" cy="60" r="28" fill="#f4e3b2"/>
<path d="M0 230 Q100 200 200 225 T400 215 V300 H0Z" fill="#2f4a3a"/>
<polygon points="60,230 85,140 110,230" fill="#244033"/>
<polygon points="250,225 280,120 310,225" fill="#244033"/>
<polygon points="330,220 350,160 370,220" fill="#244033"/>
<ellipse cx="180" cy="240" rx="34" ry="16" fill="#d9772b"/>
<circle cx="208" cy="226" r="12" fill="#d9772b"/>
<polygon points="200,216 204,204 210,216" fill="#d9772b"/>
<polygon points="210,216 216,204 220,218" fill="#d9772b"/>
<path d="M146 238 Q126 228 132 214" stroke="#d9772b" stroke-width="8" fill="none" stroke-linecap="round"/>
</svg>`;

const svgLantern = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
<rect width="400" height="300" fill="#22304f"/>
<path d="M0 240 H400 V300 H0Z" fill="#33503f"/>
<rect x="250" y="170" width="24" height="34" rx="4" fill="#f7c95c"/>
<circle cx="262" cy="187" r="40" fill="#f7c95c" opacity="0.18"/>
<line x1="262" y1="170" x2="262" y2="155" stroke="#8a6a3a" stroke-width="3"/>
<ellipse cx="190" cy="240" rx="34" ry="16" fill="#d9772b"/>
<circle cx="218" cy="226" r="12" fill="#d9772b"/>
<polygon points="210,216 214,204 220,216" fill="#d9772b"/>
<polygon points="220,216 226,204 230,218" fill="#d9772b"/>
</svg>`;

const svgVillage = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
<rect width="400" height="300" fill="#f0c987"/>
<path d="M0 230 H400 V300 H0Z" fill="#7f9b5a"/>
<rect x="60" y="160" width="70" height="70" fill="#c9734a"/><polygon points="55,160 95,120 135,160" fill="#7a3b2a"/>
<rect x="260" y="150" width="80" height="80" fill="#c9734a"/><polygon points="255,150 300,110 345,150" fill="#7a3b2a"/>
<circle cx="200" cy="215" r="14" fill="#e8d2b0"/><rect x="190" y="228" width="20" height="30" fill="#5b7fb5"/>
<ellipse cx="160" cy="250" rx="26" ry="12" fill="#d9772b"/><circle cx="180" cy="240" r="9" fill="#d9772b"/>
</svg>`;

export const SEED_PROJECT: Project = {
  story: `On the edge of Hollow Wood lived a small fox named Ember, whose fur was the colour of autumn leaves and whose tail ended in a single white tip.

Every night Ember watched the village lights from the hill and wondered what it would be like to carry a light of her own.

One evening she found an old brass lantern half-buried under the roots of the great oak. Its glass was cracked, but when she breathed on the wick, it glowed a warm honey-gold.

With the lantern held carefully in her mouth, Ember padded down the winding path, past the sleeping beehives and the stream that whispered over grey stones.

At the village gate she met Pip, a freckled girl in a blue raincoat, who had lost her way home in the fog.

Ember lifted the lantern high, and together they followed its glow until Pip's red front door appeared out of the mist. From then on, the villagers left a candle in every window for the fox who carries the light.`,
  storyGraph: {
    nodes: [
      { id: "s1", title: "Ember on the hill", paragraphs: [0, 1], illustrationId: "ill-1" },
      { id: "s2", title: "The brass lantern", paragraphs: [2, 3], illustrationId: "ill-2" },
      { id: "s3", title: "Meeting Pip", paragraphs: [4, 5], illustrationId: "ill-3" },
    ],
    links: [
      { source: "s1", target: "s2", label: "then" },
      { source: "s2", target: "s3", label: "then" },
    ],
  },
  illustrations: [
    { id: "ill-1", svg: svgForest, sceneId: "s1", createdAt: now },
    { id: "ill-2", svg: svgLantern, sceneId: "s2", createdAt: now },
    { id: "ill-3", svg: svgVillage, sceneId: "s3", createdAt: now },
  ],
  artDirection: {
    style: "flat storybook vector art, soft shapes",
    palette: ["#22304f", "#d9772b", "#f7c95c", "#33503f", "#f0e6d2"],
    mood: "cosy, gentle, nocturnal",
    characters: [
      { name: "Ember", appearance: "small fox, autumn-orange fur, white tip on the tail, bright dark eyes" },
      { name: "Pip", appearance: "freckled girl, about seven, blue raincoat, red rain boots, brown bob haircut" },
    ],
  },
  rounds: [],
};
