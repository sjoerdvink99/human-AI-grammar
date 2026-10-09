// [tool select] -> recommended_images (selection record): which unlabeled pool images
// would teach the rule learner the most. Scores combine three signals:
//   uncovered      no rule fires on the image
//   weak rule      the rule that fires has low holdout precision or thin training support
//   novelty        the image's features are far from every manually labeled image

function featureVector(f, predicates) {
  return predicates.map((p) => {
    const v = f?.[p.name];
    if (v === null || v === undefined) return null;
    if (p.type === 'boolean') return v ? 1 : 0;
    if (p.type === 'count') return Number(v);
    return String(v);
  });
}

function distance(a, b, scales) {
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === null || b[i] === null) { d += 1; continue; }
    if (typeof a[i] === 'string') d += a[i] === b[i] ? 0 : 1;
    else d += Math.min(1, Math.abs(a[i] - b[i]) / (scales[i] || 1));
  }
  return a.length ? d / a.length : 0;
}

/**
 * @returns {{imageId: string, score: number, reasons: string[]}[]}
 */
export function recommendImages({ images, features, manualLabels, rules, autoLabels, ruleAccuracy, predicates, k = 8 }) {
  const vecs = Object.fromEntries(images.map((im) => [im.id, featureVector(features[im.id], predicates)]));
  const scales = predicates.map((p, i) => {
    if (p.type !== 'count') return 1;
    const xs = Object.values(vecs).map((v) => v[i]).filter((x) => typeof x === 'number');
    return xs.length ? Math.max(1, Math.max(...xs) - Math.min(...xs)) : 1;
  });
  const labeled = Object.keys(manualLabels).filter((id) => vecs[id]);
  const out = [];
  for (const im of images) {
    if (manualLabels[im.id] || !features[im.id]) continue;
    const reasons = [];
    let score = 0;
    const a = autoLabels[im.id];
    if (!a || a.rule < 0) { score += 1; reasons.push('no rule covers it'); }
    else {
      const stats = ruleAccuracy?.perRule?.[a.rule];
      const r = rules[a.rule];
      if (stats && stats.precision !== null && stats.precision < 0.9) {
        score += 1 - stats.precision;
        reasons.push(`rule ${a.rule + 1} is ${Math.round(stats.precision * 100)}% precise on holdout`);
      }
      if (stats && stats.holdoutFired === 0) { score += 0.3; reasons.push(`rule ${a.rule + 1} untested on holdout`); }
      if (r?.support !== undefined && r.support <= 1) { score += 0.3; reasons.push(`rule ${a.rule + 1} learned from ${r.support} example`); }
    }
    const nov = labeled.length ? Math.min(...labeled.map((id) => distance(vecs[im.id], vecs[id], scales))) : 1;
    if (nov > 0.25) reasons.push(`unlike labeled images (${nov.toFixed(2)})`);
    score += 0.5 * nov;
    out.push({ imageId: im.id, score: Number(score.toFixed(3)), reasons });
  }
  return out.sort((x, y) => y.score - x.score).slice(0, k);
}
