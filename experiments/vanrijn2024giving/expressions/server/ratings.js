// Processes 5 and 6, [tool_2 compose]: ratings_raw (long table) -> ratings (item x attribute means).
export const RATING_MIN = 1, RATING_MAX = 7;

export function validateRatingRow(row, attributes) {
  const v = Number(row.value);
  if (!row.item_id || !attributes.includes(row.attribute)) throw new Error(`invalid attribute "${row.attribute}"`);
  if (!Number.isInteger(v) || v < RATING_MIN || v > RATING_MAX) throw new Error('rating must be an integer 1-7');
  return { participant: String(row.participant || 'anonymous'), item_id: String(row.item_id), attribute: row.attribute, value: v };
}

/** Each participant's latest rating per (item, attribute) counts once. */
export function aggregateRatings(raw, attributes, itemIds) {
  const latest = new Map();
  for (const r of raw) latest.set(`${r.participant}|${r.item_id}|${r.attribute}`, r);
  const cells = new Map();
  for (const r of latest.values()) {
    if (!attributes.includes(r.attribute)) continue;
    const k = `${r.item_id}|${r.attribute}`;
    const c = cells.get(k) || [];
    c.push(r.value);
    cells.set(k, c);
  }
  const rows = itemIds.map((item_id) => {
    const means = {}, sd = {}, n = {};
    for (const a of attributes) {
      const v = cells.get(`${item_id}|${a}`) || [];
      n[a] = v.length;
      means[a] = v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
      sd[a] = v.length > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - means[a]) ** 2, 0) / (v.length - 1)) : null;
    }
    return { item_id, means, sd, n };
  });
  return { attributes: [...attributes], rows };
}

export function toCsv(table) {
  const head = ['item_id', ...table.attributes.flatMap((a) => [a, `${a}_n`])];
  const lines = table.rows.map((r) => [r.item_id, ...table.attributes.flatMap((a) => [r.means[a] ?? '', r.n[a]])].join(','));
  return [head.join(','), ...lines].join('\n');
}
