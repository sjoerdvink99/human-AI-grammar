// Deterministic conversion of text + model-produced concepts into fixed-size vectors.
// Used by the model_1 / model_2 encoders to materialize their output as embeddings.

export const DIM = 1024;

export const STOPWORDS = new Set(
  `a about above after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its itself just me more most my no nor not now of off on once only or other our out over own same she should so some such than that the their them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours however among using used use study studies patients patient results result showed show shows found finding findings associated association compared versus vs per may might within whether including include includes based significant significantly increased increase decreased decrease higher lower high low among two one three new also via et al data analysis analyses effect effects`.split(/\s+/),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\- ]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t) && !/^\d+$/.test(t))
    .map(stem);
}

function stem(t: string): string {
  if (t.length > 5 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 4 && t.endsWith('es') && !t.endsWith('ses')) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us') && !t.endsWith('is')) return t.slice(0, -1);
  return t;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function addFeature(v: Float32Array, feature: string, w: number) {
  const h = hash(feature);
  v[h % DIM] += (h & 0x80000000 ? -1 : 1) * w;
}

export type Concepts = [string, number][];

/** Vectorize text tokens (weight textWeight) + concept terms (weight conceptWeight). */
export function vectorize(text: string, concepts: Concepts, textWeight = 0.4, conceptWeight = 1): Float32Array {
  const v = new Float32Array(DIM);
  const toks = tokenize(text);
  const tf = new Map<string, number>();
  toks.forEach((t) => tf.set(t, (tf.get(t) ?? 0) + 1));
  for (const [t, c] of tf) addFeature(v, 'w:' + t, textWeight * (1 + Math.log(c)));
  for (const [term, w] of concepts) {
    const ct = tokenize(term);
    // whole concept as a phrase feature plus its words, so "mrna vaccine" also matches "vaccine"
    addFeature(v, 'c:' + ct.join(' '), conceptWeight * w);
    for (const t of ct) addFeature(v, 'w:' + t, conceptWeight * w * 0.6);
  }
  return normalize(v);
}

export function normalize(v: Float32Array): Float32Array {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

export function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Validate a concept list returned by the model. */
export function asConcepts(x: unknown): Concepts {
  if (!Array.isArray(x)) throw new Error('concepts must be an array');
  return x
    .map((c): [string, number] | null => {
      if (Array.isArray(c) && typeof c[0] === 'string') return [c[0], clamp(Number(c[1] ?? 0.5))];
      if (c && typeof c === 'object' && typeof (c as any).term === 'string') return [(c as any).term, clamp(Number((c as any).weight ?? 0.5))];
      if (typeof c === 'string') return [c, 0.5];
      return null;
    })
    .filter((c): c is [string, number] => c !== null);
}

export const clamp = (n: number, lo = 0, hi = 1) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo);
