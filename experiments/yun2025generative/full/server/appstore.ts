// tool_5: app store review retrieval (Apple App Store public endpoints, no key needed).
import type { AppTarget, Review } from './types.ts';

interface ResolvedApp { appId: string; appName: string }

/** Resolve an app_target (numeric id, App Store URL, or name) to an app id. */
export async function resolveApp(target: AppTarget): Promise<ResolvedApp> {
  const q = target.query.trim();
  const urlId = q.match(/id(\d{5,})/)?.[1];
  const numeric = /^\d{5,}$/.test(q) ? q : urlId;
  const url = numeric
    ? `https://itunes.apple.com/lookup?id=${numeric}&country=${encodeURIComponent(target.country)}`
    : `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=software&limit=1&country=${encodeURIComponent(target.country)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`App Store lookup failed (${res.status})`);
  const data = (await res.json()) as { results?: { trackId: number; trackName: string }[] };
  const app = data.results?.[0];
  if (!app) {
    if (numeric) return { appId: numeric, appName: `App ${numeric}` };
    throw new Error(`No app found for "${q}"`);
  }
  return { appId: String(app.trackId), appName: app.trackName };
}

type Label = { label: string };
interface RssEntry {
  id: Label;
  author?: { name: Label };
  title?: Label;
  content?: Label;
  updated?: Label;
  'im:rating'?: Label;
  'im:version'?: Label;
}

/** tool_5 execute: pull dated, rated reviews for the app. */
export async function fetchAppReviews(target: AppTarget): Promise<ResolvedApp & { reviews: Review[] }> {
  const app = await resolveApp(target);
  const reviews: Review[] = [];
  const seen = new Set<string>();
  const pages = Math.max(1, Math.min(10, target.pages));
  for (let p = 1; p <= pages; p++) {
    const url = `https://itunes.apple.com/${encodeURIComponent(target.country)}/rss/customerreviews/page=${p}/id=${app.appId}/sortby=mostrecent/json`;
    const res = await fetch(url);
    if (!res.ok) break;
    const data = (await res.json()) as { feed?: { entry?: RssEntry | RssEntry[] } };
    let entries = data.feed?.entry ?? [];
    if (!Array.isArray(entries)) entries = [entries];
    const before = reviews.length;
    for (const e of entries) {
      if (!e['im:rating'] || !e.content) continue; // first entry can be app metadata
      const id = e.id.label;
      if (seen.has(id)) continue;
      seen.add(id);
      reviews.push({
        id,
        title: e.title?.label ?? '',
        text: e.content.label,
        rating: Number(e['im:rating'].label),
        date: new Date(e.updated?.label ?? Date.now()).toISOString(),
        author: e.author?.name.label ?? '',
        version: e['im:version']?.label,
      });
    }
    if (reviews.length === before) break;
  }
  if (!reviews.length) throw new Error('The App Store returned no reviews for this app/country.');
  return { ...app, reviews };
}
