// Process 6: (app_target_1: instruction language) -> [tool_5 execute] -> (dated_reviews_1: artifact record)*
import type { AppTarget, Review, ReviewDataset } from '../../shared/types.ts';
import { newId, readJson, writeJson } from '../lib/db.ts';

const FILE = 'review_datasets.json';
export const listDatasets = () => readJson<ReviewDataset[]>(FILE, []);
export const getDataset = (id: string) => listDatasets().find((d) => d.id === id);
export function saveDataset(d: ReviewDataset) {
  writeJson(FILE, [d, ...listDatasets().filter((x) => x.id !== d.id)]);
}
export function deleteDataset(id: string) {
  writeJson(FILE, listDatasets().filter((d) => d.id !== id));
}

/** Validation for dated_reviews: every review needs a parseable date and non-empty text. */
export function cleanReviews(raw: Partial<Review>[]): Review[] {
  const out: Review[] = [];
  for (const r of raw) {
    const text = String(r.text ?? '').trim();
    const d = new Date(String(r.date ?? ''));
    if (!text || isNaN(d.getTime())) continue;
    const rating = r.rating === null || r.rating === undefined || (r.rating as unknown) === '' ? null : Number(r.rating);
    out.push({
      id: String(r.id ?? newId()),
      date: d.toISOString(),
      rating: rating !== null && rating >= 1 && rating <= 5 ? rating : null,
      title: String(r.title ?? '').trim(),
      text,
      author: r.author ? String(r.author) : undefined,
      version: r.version ? String(r.version) : undefined,
    });
  }
  return out;
}

async function resolveAppId(query: string, country: string): Promise<{ id: string; name: string }> {
  const q = query.trim();
  const fromUrl = q.match(/id(\d{6,})/);
  if (fromUrl) return { id: fromUrl[1], name: `App ${fromUrl[1]}` };
  if (/^\d{6,}$/.test(q)) return { id: q, name: `App ${q}` };
  const res = await fetch(`https://itunes.apple.com/search?entity=software&limit=1&country=${encodeURIComponent(country)}&term=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`App search failed (${res.status})`);
  const data = (await res.json()) as { results?: { trackId: number; trackName: string }[] };
  const hit = data.results?.[0];
  if (!hit) throw new Error(`No App Store app found for "${q}"`);
  return { id: String(hit.trackId), name: hit.trackName };
}

type Label = { label?: string };
interface RssEntry {
  id?: Label;
  author?: { name?: Label };
  updated?: Label;
  title?: Label;
  content?: Label;
  'im:rating'?: Label;
  'im:version'?: Label;
}

/** tool_5 execute: fetch dated reviews from the public App Store customer-reviews RSS feed. */
export async function fetchReviews(target: AppTarget, log: (m: string) => void): Promise<ReviewDataset> {
  const country = (target.country || 'us').toLowerCase();
  const { id, name } = await resolveAppId(target.query, country);
  log(`Fetching reviews for ${name} (id ${id}, store ${country})…`);
  const pages = Math.max(1, Math.min(10, target.pages || 5));
  const raw: Partial<Review>[] = [];
  for (let p = 1; p <= pages; p++) {
    const res = await fetch(`https://itunes.apple.com/${country}/rss/customerreviews/page=${p}/id=${id}/sortby=mostrecent/json`);
    if (!res.ok) {
      log(`Page ${p}: HTTP ${res.status}, stopping`);
      break;
    }
    const data = (await res.json()) as { feed?: { entry?: RssEntry | RssEntry[]; title?: Label } };
    let entries = data.feed?.entry ?? [];
    if (!Array.isArray(entries)) entries = [entries];
    const reviews = entries.filter((e) => e['im:rating']);
    if (!reviews.length) break;
    for (const e of reviews)
      raw.push({
        id: e.id?.label,
        author: e.author?.name?.label,
        date: e.updated?.label,
        title: e.title?.label,
        text: e.content?.label,
        rating: Number(e['im:rating']?.label),
        version: e['im:version']?.label,
      });
    log(`Page ${p}: ${reviews.length} reviews`);
  }
  const reviews = cleanReviews(raw);
  if (!reviews.length) throw new Error('No reviews were returned for this app');
  const ds: ReviewDataset = { id: newId(), name, source: 'app-store', appId: id, createdAt: new Date().toISOString(), reviews };
  saveDataset(ds);
  return ds;
}

// ---------- uploads (CSV / JSON) ----------

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') row.push(cell), (cell = '');
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

const pick = (obj: Record<string, unknown>, names: string[]) => {
  for (const k of Object.keys(obj)) if (names.includes(k.toLowerCase().trim())) return obj[k];
  return undefined;
};

export function importReviews(name: string, filename: string, content: string, source: 'upload' | 'sample' = 'upload'): ReviewDataset {
  let objs: Record<string, unknown>[];
  if (filename.toLowerCase().endsWith('.json')) {
    const parsed = JSON.parse(content);
    objs = Array.isArray(parsed) ? parsed : parsed.reviews;
  } else {
    const [header, ...rows] = parseCsv(content);
    objs = rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
  }
  const reviews = cleanReviews(
    objs.map((o) => ({
      id: pick(o, ['id', 'review_id']) as string,
      date: pick(o, ['date', 'updated', 'created_at', 'at', 'timestamp']) as string,
      rating: pick(o, ['rating', 'score', 'stars']) as number,
      title: pick(o, ['title', 'summary']) as string,
      text: pick(o, ['text', 'review', 'content', 'body', 'comment']) as string,
      author: pick(o, ['author', 'user', 'username']) as string,
      version: pick(o, ['version', 'app_version']) as string,
    })),
  );
  if (!reviews.length) throw new Error('No valid reviews found. Expected columns: date, text (and optionally rating, title).');
  const ds: ReviewDataset = { id: newId(), name, source, createdAt: new Date().toISOString(), reviews };
  saveDataset(ds);
  return ds;
}
