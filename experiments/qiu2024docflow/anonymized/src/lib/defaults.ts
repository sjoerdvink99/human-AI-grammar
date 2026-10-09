import type { EmbedConfig, SearchConfig, ThemeConfig } from "./types";

/** Default semantic axes for the CLI-based embedding (r3). Users edit these in the embedding form. */
export const DEFAULT_AXES = [
  "positive sentiment",
  "negative sentiment",
  "frustration or anger",
  "praise or gratitude",
  "question or request for help",
  "suggestion or feature request",
  "price, cost or value for money",
  "product quality or durability",
  "hardware or physical device",
  "software, app or firmware",
  "connectivity, network or pairing",
  "battery or power",
  "installation or setup",
  "ease of use or interface design",
  "performance or speed",
  "reliability, bugs or crashes",
  "customer service or support",
  "delivery, shipping or packaging",
  "refund, return or warranty",
  "privacy, security or data",
  "energy use or savings",
  "comfort, temperature or climate",
  "schedules, automation or routines",
  "voice assistants or integrations",
  "noise or sound",
  "appearance or aesthetics",
  "comparison with competitors",
  "long-term use or experience over time",
  "family, home or household",
  "time, timing or delays",
  "documentation or instructions",
  "safety or health",
];

export const DEFAULT_EMBED_CONFIG: EmbedConfig = { model: "haiku", axes: DEFAULT_AXES, batchSize: 20 };
export const DEFAULT_SEARCH_CONFIG: SearchConfig = { topK: 30, minScore: 0 };
export const DEFAULT_THEME_CONFIG: ThemeConfig = { k: 4, maxWords: 6, model: "sonnet" };
