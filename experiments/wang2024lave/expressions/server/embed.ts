// model_4 translate: text → embedding vector. One function so the provider can be swapped.
// Uses a local sentence-transformer via @huggingface/transformers; if it cannot load (offline),
// falls back to a deterministic hashed bag-of-words vector so retrieval keeps working.

type Extractor = (text: string, opts: object) => Promise<{ data: Float32Array }>;
let extractorPromise: Promise<Extractor | null> | null = null;
export let embeddingBackend = "pending";

async function getExtractor(): Promise<Extractor | null> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      try {
        const { pipeline } = await import("@huggingface/transformers");
        const ex = (await pipeline("feature-extraction", process.env.EMBED_MODEL ?? "Xenova/all-MiniLM-L6-v2")) as unknown as Extractor;
        embeddingBackend = "all-MiniLM-L6-v2";
        return ex;
      } catch (e) {
        console.warn("[embed] falling back to hashed bag-of-words:", (e as Error).message);
        embeddingBackend = "hashed-bow";
        return null;
      }
    })();
  }
  return extractorPromise;
}

export async function embed(text: string): Promise<number[]> {
  const ex = await getExtractor();
  if (ex) {
    const out = await ex(text, { pooling: "mean", normalize: true });
    return Array.from(out.data);
  }
  return hashedEmbedding(text);
}

export function hashedEmbedding(text: string, dim = 256): number[] {
  const v = new Array(dim).fill(0);
  for (const tok of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    let h = 2166136261;
    for (const c of tok) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    v[Math.abs(h) % dim] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

/** tool_2 match helper */
export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}
