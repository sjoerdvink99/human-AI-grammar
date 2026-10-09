// Process 6 — Import App Reviews
// (app_target_1) -> [tool_5 execute] -> (dated_reviews_1)*
import { fetchAppReviews } from '../appstore.ts';
import { newId, now, save } from '../store.ts';
import type { AppTarget, ReviewSet, Space } from '../types.ts';

export function startImport(space: Space, target: AppTarget): ReviewSet {
  if (!target.query?.trim()) throw Object.assign(new Error('Enter an app name, App Store URL, or id.'), { status: 400 });
  const rs: ReviewSet = {
    id: newId('rs_'),
    appTarget: { query: target.query.trim(), country: (target.country || 'us').toLowerCase(), pages: Number(target.pages) || 10 },
    importedAt: now(),
    status: 'running',
    reviews: [],
  };
  space.reviewSets.push(rs);
  save();
  void (async () => {
    try {
      const out = await fetchAppReviews(rs.appTarget);
      rs.appId = out.appId;
      rs.appName = out.appName;
      rs.reviews = out.reviews;
      rs.status = 'done';
    } catch (e) {
      rs.status = 'error';
      rs.error = (e as Error).message;
    }
    save();
  })();
  return rs;
}
