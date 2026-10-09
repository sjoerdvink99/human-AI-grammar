// Types named after the design identifiers (see PLAN.md / README.md).

/** r3: label record* — concepts extracted from question + material by model_1 */
export interface Concept {
  term: string;
  kind: "place" | "time" | "measure" | "subject";
  evidence: string;
}

/** r4: label record* — catalog attribute assigned to a concept by model_2 */
export interface AttributeLabel {
  term: string;
  attribute: string; // "variable:pm25", "place:harbour", "year:2025", "collection:Energy" or "none"
  why: string;
}

/** r5: label record — overall topic assigned by model_3 */
export interface TopicLabel {
  topic: Topic;
  confidence: number;
  rationale: string;
}

export const TOPICS = [
  "air quality",
  "climate & weather",
  "water",
  "mobility",
  "energy",
  "noise",
  "other",
] as const;
export type Topic = (typeof TOPICS)[number];

/** r7: instruction categorical */
export const COLLECTIONS = ["All", "Environment", "Mobility", "Energy", "Water"] as const;
export type Collection = (typeof COLLECTIONS)[number];

/** r9: instruction categorical */
export const RANKINGS = ["relevance", "recency", "coverage"] as const;
export type Ranking = (typeof RANKINGS)[number];

/** r8: artifact record — the executable search query */
export interface Query {
  collection: Collection;
  topic: Topic | null;
  variables: string[];
  places: string[];
  years: number[];
  keywords: string[];
}

export interface Station {
  id: string;
  name: string;
  district: string;
  siteType: string;
  x: number; // km east
  y: number; // km north
}

export interface DatasetMeta {
  id: string;
  title: string;
  description: string;
  collection: Exclude<Collection, "All">;
  topic: Topic;
  variable: string;
  unit: string;
  publisher: string;
  start: string; // ISO date
  end: string;
  lastUpdated: string;
  tags: string[];
  districts: string[];
  stations: Station[];
}

/** r10: artifact record* — a search result */
export interface SearchResult extends DatasetMeta {
  score: number;
  reasons: string[];
}

/** r11: selection record */
export interface FacetSelection {
  facet: "collection" | "district" | "publisher" | "tag" | "variable";
  value: string;
}

export interface Row {
  date: string; // YYYY-MM-DD
  t: number; // epoch ms
  station: string;
  value: number;
}

/** r13: artifact record — selected dataset with its rows */
export interface Dataset extends DatasetMeta {
  rows: Row[];
}

export interface InterpretResponse {
  concepts: Concept[]; // r3
  attributes: AttributeLabel[]; // r4
  topic: TopicLabel; // r5
}

export interface Catalog {
  vocabulary: string[];
  districts: string[];
}
