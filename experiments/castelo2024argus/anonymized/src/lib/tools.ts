// Deterministic tool steps that run in the browser.
import { quantile, bin, extent } from "d3-array";
import type {
  AttributeLabel,
  Concept,
  Dataset,
  FacetSelection,
  Row,
  SearchResult,
  TopicLabel,
} from "../../shared/types.ts";

// ---------------- Process 1: tool compose -> r6 concept map layout ----------------
export interface MapNode {
  id: string;
  label: string;
  kind: "topic" | "concept" | "attribute";
  sub?: string;
  x: number;
  y: number;
}
export interface MapLink {
  source: string;
  target: string;
}
export interface ConceptMapModel {
  nodes: MapNode[];
  links: MapLink[];
  width: number;
  height: number;
}

export function composeConceptMap(
  concepts: Concept[],
  attributes: AttributeLabel[],
  topic: TopicLabel,
  width = 640,
): ConceptMapModel {
  const rowH = 46;
  const height = Math.max(200, concepts.length * rowH + 40);
  const nodes: MapNode[] = [{ id: "topic", label: topic.topic, sub: `${Math.round(topic.confidence * 100)}%`, kind: "topic", x: 90, y: height / 2 }];
  const links: MapLink[] = [];
  const attrIds = new Map<string, string>();
  const uniqueAttrs = [...new Set(attributes.map((a) => a.attribute))];
  uniqueAttrs.forEach((a, i) => {
    const id = `attr-${i}`;
    attrIds.set(a, id);
    const step = height / (uniqueAttrs.length + 1);
    nodes.push({ id, label: a, kind: "attribute", x: width - 110, y: step * (i + 1) });
  });
  concepts.forEach((c, i) => {
    const id = `c-${i}`;
    nodes.push({ id, label: c.term, sub: c.kind, kind: "concept", x: width / 2, y: 20 + rowH / 2 + i * rowH });
    links.push({ source: "topic", target: id });
    const a = attributes.find((l) => l.term === c.term);
    if (a) links.push({ source: id, target: attrIds.get(a.attribute)! });
  });
  return { nodes, links, width, height };
}

// ---------------- Process 3: tool select r10* + r11 -> r12* ----------------
export function facetValues(r: SearchResult, facet: FacetSelection["facet"]): string[] {
  switch (facet) {
    case "collection":
      return [r.collection];
    case "district":
      return r.districts;
    case "publisher":
      return [r.publisher];
    case "tag":
      return r.tags;
    case "variable":
      return [r.variable];
  }
}
export function facetCounts(results: SearchResult[], facet: FacetSelection["facet"]) {
  const m = new Map<string, number>();
  for (const r of results) for (const v of facetValues(r, facet)) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
export function filterByFacet(results: SearchResult[], sel: FacetSelection | null): SearchResult[] {
  if (!sel) return results;
  return results.filter((r) => facetValues(r, sel.facet).includes(sel.value));
}

// ---------------- Process 4: tool translate r13 -> r14 + r15 ----------------
export interface Point {
  t: number;
  value: number;
}
export function dailyMean(rows: Row[]): Point[] {
  const m = new Map<number, { s: number; n: number }>();
  for (const r of rows) {
    const e = m.get(r.t) ?? { s: 0, n: 0 };
    e.s += r.value;
    e.n++;
    m.set(r.t, e);
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([t, e]) => ({ t, value: e.s / e.n }));
}
/** Weekly means for long series so overview charts stay readable. */
export function weekly(points: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length; i += 7) {
    const chunk = points.slice(i, i + 7);
    out.push({ t: chunk[0].t, value: chunk.reduce((s, p) => s + p.value, 0) / chunk.length });
  }
  return out;
}
export function yearlyMean(rows: Row[]): Point[] {
  const m = new Map<number, { s: number; n: number }>();
  for (const r of rows) {
    const y = Date.UTC(new Date(r.t).getUTCFullYear(), 6, 1);
    const e = m.get(y) ?? { s: 0, n: 0 };
    e.s += r.value;
    e.n++;
    m.set(y, e);
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([t, e]) => ({ t, value: e.s / e.n }));
}
export function toHistogram(rows: Row[], bins = 30) {
  const [lo, hi] = extent(rows, (r) => r.value) as [number, number];
  return bin<Row, number>()
    .value((r) => r.value)
    .domain([lo, hi])
    .thresholds(bins)(rows)
    .map((b) => ({ x0: b.x0!, x1: b.x1!, count: b.length }));
}

// ---------------- Process 4: tool select r16 -> r17 + r18 ----------------
export type TimeRange = [number, number];
export interface RangeStats {
  from: string;
  to: string;
  days: number;
  stations: number;
  n: number;
  mean: number;
  min: number;
  max: number;
  p90: number;
}
export function rowsInRange(rows: Row[], range: TimeRange | null, stations?: Set<string> | null) {
  return rows.filter(
    (r) => (!range || (r.t >= range[0] && r.t <= range[1])) && (!stations || stations.has(r.station)),
  );
}
export function seriesByStation(rows: Row[]): Map<string, Point[]> {
  const m = new Map<string, Point[]>();
  for (const r of rows) {
    if (!m.has(r.station)) m.set(r.station, []);
    m.get(r.station)!.push({ t: r.t, value: r.value });
  }
  return m;
}
export function computeStats(rows: Row[]): RangeStats | null {
  if (!rows.length) return null;
  const vals = rows.map((r) => r.value).sort((a, b) => a - b);
  const ts = rows.map((r) => r.t);
  const t0 = Math.min(...ts);
  const t1 = Math.max(...ts);
  return {
    from: new Date(t0).toISOString().slice(0, 10),
    to: new Date(t1).toISOString().slice(0, 10),
    days: Math.round((t1 - t0) / 86400000) + 1,
    stations: new Set(rows.map((r) => r.station)).size,
    n: rows.length,
    mean: vals.reduce((s, v) => s + v, 0) / vals.length,
    min: vals[0],
    max: vals[vals.length - 1],
    p90: quantile(vals, 0.9)!,
  };
}

// ---------------- Process 4: tool select r17 + r18 + r19 -> r20 ----------------
export interface Exceedances {
  threshold: number;
  total: number;
  share: number;
  byStation: { station: string; name: string; count: number; maxValue: number }[];
}
export function selectExceedances(rows: Row[], threshold: number, ds: Dataset): Exceedances {
  const over = rows.filter((r) => r.value > threshold);
  const by = new Map<string, { count: number; maxValue: number }>();
  for (const r of over) {
    const e = by.get(r.station) ?? { count: 0, maxValue: -Infinity };
    e.count++;
    e.maxValue = Math.max(e.maxValue, r.value);
    by.set(r.station, e);
  }
  const stationsInRows = [...new Set(rows.map((r) => r.station))];
  return {
    threshold,
    total: over.length,
    share: rows.length ? over.length / rows.length : 0,
    byStation: stationsInRows
      .map((s) => ({
        station: s,
        name: ds.stations.find((st) => st.id === s)?.name ?? s,
        count: by.get(s)?.count ?? 0,
        maxValue: by.get(s)?.maxValue ?? NaN,
      }))
      .sort((a, b) => b.count - a.count),
  };
}

// ---------------- Process 5: tool compose r13 + r22 -> r23* ----------------
export const GROUP_BYS = ["station", "site type", "district", "month", "weekday"] as const;
export type GroupBy = (typeof GROUP_BYS)[number];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface SmallMultiple {
  group: string;
  points: Point[]; // x: time (or index for cyclic groupings)
  mean: number;
  n: number;
  xKind: "time" | "dayOfYear";
}
export function composeSmallMultiples(ds: Dataset, groupBy: GroupBy): SmallMultiple[] {
  const stationOf = new Map(ds.stations.map((s) => [s.id, s]));
  const key = (r: Row) => {
    const d = new Date(r.t);
    switch (groupBy) {
      case "station":
        return stationOf.get(r.station)?.name ?? r.station;
      case "site type":
        return stationOf.get(r.station)?.siteType ?? "?";
      case "district":
        return stationOf.get(r.station)?.district ?? "?";
      case "month":
        return MONTHS[d.getUTCMonth()];
      case "weekday":
        return WEEKDAYS[d.getUTCDay()];
    }
  };
  const groups = new Map<string, Row[]>();
  for (const r of ds.rows) {
    const k = key(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  const order =
    groupBy === "month" ? MONTHS : groupBy === "weekday" ? WEEKDAYS : [...groups.keys()].sort();
  return order
    .filter((g) => groups.has(g))
    .map((g) => {
      const rows = groups.get(g)!;
      // Cyclic groupings are sparse in time, so they are summarised per year instead of per week.
      const pts = groupBy === "month" || groupBy === "weekday" ? yearlyMean(rows) : weekly(dailyMean(rows));
      return {
        group: g,
        points: pts,
        mean: rows.reduce((s, r) => s + r.value, 0) / rows.length,
        n: rows.length,
        xKind: "time" as const,
      };
    });
}
