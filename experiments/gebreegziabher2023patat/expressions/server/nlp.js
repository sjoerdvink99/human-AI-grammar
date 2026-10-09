// tool_2 extract: reviews_1 -> linguistic_features_1*
// Deterministic linguistic features per review using wink-nlp.
const winkNLP = require('wink-nlp');
const model = require('wink-eng-lite-web-model');

const nlp = winkNLP(model);
const its = nlp.its;

const cache = new Map(); // text -> features

/**
 * @param {{id:string,text:string}} review
 * @returns {{reviewId:string, tokens:Array<{i:number,text:string,lower:string,lemma:string,pos:string,ent:string|null,stop:boolean,start:number,end:number}>}}
 */
function extractFeatures(review) {
  const text = review.text || '';
  if (cache.has(text)) return { reviewId: review.id, tokens: cache.get(text) };
  const doc = nlp.readDoc(text);
  const values = doc.tokens().out(its.value);
  const pos = doc.tokens().out(its.pos);
  const lemma = doc.tokens().out(its.lemma);
  const stop = doc.tokens().out(its.stopWordFlag);
  const ents = new Array(values.length).fill(null);
  doc.entities().each((e) => {
    const [a, b] = e.out(its.span);
    const type = e.out(its.type);
    for (let k = a; k <= b; k++) ents[k] = type;
  });
  // character offsets: locate each token sequentially in the original text
  const tokens = [];
  let cursor = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    let start = text.indexOf(v, cursor);
    if (start < 0) start = cursor; // wink may normalise some characters
    const end = Math.min(text.length, start + v.length);
    cursor = end;
    tokens.push({
      i, text: v, lower: v.toLowerCase(), lemma: (lemma[i] || v).toLowerCase(),
      pos: pos[i], ent: ents[i], stop: !!stop[i], start, end,
    });
  }
  cache.set(text, tokens);
  return { reviewId: review.id, tokens };
}

function extractAll(reviews) {
  const out = new Map();
  for (const r of reviews) out.set(r.id, extractFeatures(r));
  return out;
}

module.exports = { extractFeatures, extractAll };
