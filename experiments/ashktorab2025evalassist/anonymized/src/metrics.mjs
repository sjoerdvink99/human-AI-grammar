// [tool evaluate]  r14*+r8*+r10* (+ r1, r4) -> r15 (evaluation tabular)
// Compares judge labels with human labels (r4 categorical / r19 numeric).

function kappa(pairs, labels) {
  const n = pairs.length;
  if (!n) return null;
  const po = pairs.filter(([h, j]) => h === j).length / n;
  let pe = 0;
  for (const l of labels) {
    pe += (pairs.filter(([h]) => h === l).length / n) * (pairs.filter(([, j]) => j === l).length / n);
  }
  return pe === 1 ? (po === 1 ? 1 : 0) : (po - pe) / (1 - pe);
}

function pearson(xs, ys) {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

const round = (v) => (v == null ? null : +v.toFixed(3));

export function evaluateAgreement({ mode, items, humanLabels, prelim, final, rationales, labels }) {
  const pre = new Map(prelim.map((l) => [l.itemId, l]));
  const fin = new Map(final.map((l) => [l.itemId, l]));
  const rat = new Map(rationales.map((r) => [r.itemId, r.text]));
  const rows = items.map((it) => {
    const h = humanLabels?.[it.id];
    const human = h === undefined || h === null || h === '' ? null : mode === 'numeric' ? Number(h) : String(h);
    const f = fin.get(it.id), p = pre.get(it.id);
    const judge = mode === 'numeric' ? Number(f.label) : f.label;
    return {
      id: it.id, text: it.text, human,
      first_pass: mode === 'numeric' ? Number(p.label) : p.label,
      judge, confidence: round(f.confidence),
      agree: human === null ? null : human === judge,
      error: mode === 'numeric' && human !== null ? judge - human : null,
      changed: p.label !== f.label,
      rationale: rat.get(it.id) ?? '',
    };
  });
  const labelled = rows.filter((r) => r.human !== null);
  const metrics = { n_items: rows.length, n_labelled: labelled.length, changed_by_verification: rows.filter((r) => r.changed).length };
  if (labelled.length) {
    metrics.accuracy = round(labelled.filter((r) => r.agree).length / labelled.length);
    metrics.first_pass_accuracy = round(labelled.filter((r) => r.human === r.first_pass).length / labelled.length);
    if (mode === 'categorical') {
      metrics.cohen_kappa = round(kappa(labelled.map((r) => [r.human, r.judge]), labels));
      metrics.confusion = { labels, matrix: labels.map((h) => labels.map((j) => labelled.filter((r) => r.human === h && r.judge === j).length)) };
    } else {
      metrics.mae = round(labelled.reduce((a, r) => a + Math.abs(r.error), 0) / labelled.length);
      metrics.within_one = round(labelled.filter((r) => Math.abs(r.error) <= 1).length / labelled.length);
      metrics.pearson_r = round(pearson(labelled.map((r) => r.human), labelled.map((r) => r.judge)));
    }
  }
  return { columns: ['id', 'text', 'human', 'first_pass', 'judge', 'confidence', 'agree', 'rationale'], rows, metrics };
}
