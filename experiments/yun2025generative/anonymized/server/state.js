// In-memory application state (single workspace). Named after design identifiers.
export const state = {
  documents: [], // r1*  {id, title, text}
  summaries: {}, // r2*  id -> summary
  maps: [], // r12/r13/r14 versions: [{version, kind, topics, overview, map}]
  query: '', // r20
  records: [], // r21*
  analyses: [], // P7/P8 outputs: r28/r29/r30 and r33/r34/r35 versions
};

export function setDocuments(docs) {
  const seen = new Set();
  state.documents = docs
    .filter((d) => d && String(d.text || '').trim())
    .map((d, i) => {
      let id = String(d.id || `d${i + 1}`).replace(/[^\w-]/g, '_');
      while (seen.has(id)) id += '_';
      seen.add(id);
      return { id, title: String(d.title || `Document ${i + 1}`).trim(), text: String(d.text).trim() };
    });
  state.summaries = {};
  state.maps = [];
  return state.documents;
}
