// Fallback vectorizer used only when the local embedding model cannot load.
const STOP = new Set('a an the and or but of to in on for with is are was were be been it this that i we they you he she my our their at as by from not no so if do does did have has had just very more most can will would should could about into than then them there here what which who'.split(' '));

export function tfidfVectors(texts: string[]): number[][] {
  const tokens = texts.map((t) => t.toLowerCase().match(/[a-z']+/g)?.filter((w) => w.length > 2 && !STOP.has(w)) ?? []);
  const df = new Map<string, number>();
  tokens.forEach((ts) => new Set(ts).forEach((w) => df.set(w, (df.get(w) ?? 0) + 1)));
  const vocab = [...df.keys()];
  const index = new Map(vocab.map((w, i) => [w, i]));
  return tokens.map((ts) => {
    const v = new Array(vocab.length).fill(0);
    ts.forEach((w) => (v[index.get(w)!] += 1));
    for (let i = 0; i < v.length; i++) if (v[i]) v[i] *= Math.log((1 + texts.length) / (1 + df.get(vocab[i])!)) + 1;
    const n = Math.hypot(...v) || 1;
    return v.map((x) => x / n);
  });
}
