// Illustration handling inside process 2.
// [tool_3 extract]: r5* -> r13* (metadata records)
// [tool_4 match]:   r5* + r13* + r12 + r7 -> r14* (illustrations relevant to the report)

/** tool_3 extract: read <title>/<desc> from each SVG asset. */
export function tool3ExtractAssetMeta(r5) {
  return r5.map((img) => {
    const title = (img.svg.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || img.id;
    const desc = (img.svg.match(/<desc>([\s\S]*?)<\/desc>/) || [])[1] || '';
    const tags = desc.replace(/^tags:\s*/i, '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
    return { id: img.id, title, tags };
  });
}

const words = (s) => String(s).toLowerCase().split(/[^a-z0-9_]+/).filter((w) => w.length > 2);

/** tool_4 match: score each asset by tag overlap with relevant columns, their top values and intent text. */
export function tool4MatchAssets(r5, r13, r12, r7, max = 3) {
  const vocab = new Map();
  const add = (w, weight) => vocab.set(w, Math.max(vocab.get(w) || 0, weight));
  for (const p of r12.rows) {
    add(p.column.toLowerCase(), 3);
    words(p.column).forEach((w) => add(w, 3));
    (p.top || []).forEach((t) => words(t.value).forEach((w) => add(w, 1)));
    if (p.type === 'temporal') { add('time', 1); add('trend', 1); add('month', 1); }
  }
  words(`${r7.title} ${r7.focus} ${(r7.subquestions || []).map((s) => s.question).join(' ')}`).forEach((w) => add(w, 2));
  const scored = r13.map((m) => ({ ...m, score: m.tags.reduce((s, t) => s + (vocab.get(t) || 0), 0) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max);
  return scored.map((m) => ({ id: m.id, title: m.title, tags: m.tags, score: m.score, svg: r5.find((i) => i.id === m.id).svg }));
}
