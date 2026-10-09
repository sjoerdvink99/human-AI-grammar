// Deterministic tokenization shared by backend and (mirrored) frontend.
// pieces: every chunk of the text in order; word pieces carry a word index `wi`.
const WORD = /[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g;

export function tokenize(text) {
  const pieces = [];
  const words = [];
  let last = 0;
  for (const m of text.matchAll(WORD)) {
    if (m.index > last) pieces.push({ t: text.slice(last, m.index) });
    pieces.push({ t: m[0], wi: words.length });
    words.push(m[0]);
    last = m.index + m[0].length;
  }
  if (last < text.length) pieces.push({ t: text.slice(last) });
  return { pieces, words };
}

/** Group sorted word indices into contiguous runs, e.g. [1,2,3,7,8] -> [[1,2,3],[7,8]] */
export function contiguousRuns(indices) {
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  const runs = [];
  for (const i of sorted) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === i - 1) run.push(i);
    else runs.push([i]);
  }
  return runs;
}

/** Keep only valid, unique, sorted word indices for a text with `n` words. */
export function cleanIndices(indices, n) {
  if (!Array.isArray(indices)) return [];
  return [...new Set(indices.filter((i) => Number.isInteger(i) && i >= 0 && i < n))].sort((a, b) => a - b);
}
