export const NUMERIC_FEATURES = ['hour_of_day', 'is_weekend', 'session_minutes', 'launches_last_hour', 'app_minutes_today', 'unlocks_today'];
export const CATEGORICAL_FEATURES = ['app_category', 'location'];
export const FEATURES = [...CATEGORICAL_FEATURES, ...NUMERIC_FEATURES];
export const LABELS = ['overuse', 'not_overuse'];

export const FEATURE_NAMES = {
  app_category: 'App type',
  location: 'Where you are',
  hour_of_day: 'Time of day',
  is_weekend: 'Weekend',
  session_minutes: 'Minutes in this session',
  launches_last_hour: 'Times opened in the last hour',
  app_minutes_today: 'Minutes in this app today',
  unlocks_today: 'Phone sessions today',
};

/** Column statistics of a set of training rows: mean/std per numeric feature, overall and per label. */
export function columnStats(rows) {
  const stats = {};
  for (const f of NUMERIC_FEATURES) {
    const vals = rows.map((r) => Number(r[f]));
    const mean = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, vals.length));
    const byLabel = {};
    for (const l of LABELS) {
      const v = rows.filter((r) => r.label === l).map((r) => Number(r[f]));
      byLabel[l] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    }
    stats[f] = { mean, std: sd || 1, mean_by_label: byLabel };
  }
  return stats;
}

/** Share of rows labelled overuse for each value of a categorical feature. */
export function categoricalRates(rows) {
  const out = {};
  for (const c of CATEGORICAL_FEATURES) {
    out[c] = {};
    for (const r of rows) {
      const e = (out[c][r[c]] ??= { n: 0, overuse: 0 });
      e.n++; if (r.label === 'overuse') e.overuse++;
    }
  }
  return out;
}
