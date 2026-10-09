// Writes a SYNTHETIC DBLP-style sample so the app runs offline.
// None of these records are real publications. Replace data/raw/*.json with real exports to use real data.
//   data/raw/dblp_records.json  - [{key, title, authors[], year, venue, doi}]  (DBLP carries no abstracts)
//   data/raw/abstracts.json     - {doi: abstract}  (stand-in for an abstract service)
import { writeFileSync, mkdirSync } from 'node:fs';

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = a => a[Math.floor(rand() * a.length)];

const TOPICS = [
  { name: 'graph', obj: ['large networks', 'dynamic graphs', 'multivariate networks', 'node-link diagrams'], verb: ['edge bundling', 'layout optimization', 'motif simplification'], detail: 'node-link layouts reduce edge crossings and clutter in the network' },
  { name: 'text', obj: ['document collections', 'topic models', 'word embeddings', 'news archives'], verb: ['topic summarization', 'keyword extraction views', 'semantic zooming'], detail: 'topics and words from the document corpus are arranged to reveal themes' },
  { name: 'time', obj: ['time series', 'event sequences', 'temporal patterns', 'streaming data'], verb: ['multiscale aggregation', 'pattern search', 'temporal alignment'], detail: 'temporal series are aggregated over time so trends remain visible' },
  { name: 'geo', obj: ['geographic data', 'mobility traces', 'urban sensor data', 'choropleth maps'], verb: ['spatial aggregation', 'map-based linking', 'flow mapping'], detail: 'spatial data are shown on maps with geographic flow and region encodings' },
  { name: 'uncert', obj: ['uncertain data', 'ensemble forecasts', 'probabilistic predictions', 'error estimates'], verb: ['uncertainty encodings', 'quantile dotplots', 'hypothetical outcome plots'], detail: 'probability distributions are encoded so readers judge uncertainty correctly' },
  { name: 'ml', obj: ['deep neural networks', 'classifier behaviour', 'training data', 'model predictions'], verb: ['model explanation', 'feature attribution views', 'error analysis'], detail: 'neural model internals and learning dynamics are explained to practitioners' },
  { name: 'dr', obj: ['high-dimensional data', 'embedding projections', 'cluster structures', 'point clouds'], verb: ['projection steering', 'cluster labeling', 'distortion visualization'], detail: 'dimensionality reduction projections expose clusters and their distortions' },
  { name: 'nl', obj: ['natural language queries', 'chart questions', 'conversational analysis', 'data questions'], verb: ['language-driven chart generation', 'query disambiguation', 'answer explanation'], detail: 'natural language queries are translated into charts and refined by dialogue' },
  { name: 'percep', obj: ['color perception', 'graphical perception', 'chart reading', 'visual attention'], verb: ['crowdsourced experiments', 'perceptual modeling', 'encoding ranking'], detail: 'participants compare chart encodings and color choices in controlled experiments' },
  { name: 'medical', obj: ['patient records', 'genomic data', 'clinical cohorts', 'medical images'], verb: ['cohort comparison', 'gene expression views', 'volume rendering'], detail: 'clinical experts explore patient cohorts and gene data with linked views' },
  { name: 'immersive', obj: ['virtual reality', 'augmented reality', 'large wall displays', 'immersive analytics'], verb: ['embodied interaction', 'spatial navigation', 'situated visualization'], detail: 'virtual and augmented reality environments place data in physical space' },
  { name: 'story', obj: ['data stories', 'news graphics', 'infographics', 'narrative visualization'], verb: ['storytelling templates', 'annotation design', 'sequencing'], detail: 'narrative structure and annotation help a general audience follow the story' },
  { name: 'access', obj: ['blind and low-vision users', 'screen reader access', 'charts for accessibility', 'tactile graphics'], verb: ['sonification', 'alt-text generation', 'keyboard navigation'], detail: 'accessible charts let screen reader users navigate data without vision' },
  { name: 'prov', obj: ['analytic provenance', 'collaborative analysis', 'interaction logs', 'shared dashboards'], verb: ['provenance tracking', 'session summarization', 'collaboration awareness'], detail: 'interaction provenance is recorded so collaborators can review and reuse analysis' },
];
const FORMS = [
  { t: (v, o) => `${cap(v)} for ${o}`, a: 'We present a technique' },
  { t: (v, o) => `A Design Study of ${cap(v)} with ${cap(o)}`, a: 'We report a design study with domain experts on' },
  { t: (v, o) => `Evaluating ${cap(v)} for ${cap(o)}: A Controlled Study`, a: 'We conducted a user study with participants evaluating' },
  { t: (v, o) => `A Survey of ${cap(v)} and ${cap(o)}`, a: 'We survey the literature on' },
  { t: (v, o) => `${pick(['Lens', 'Scope', 'Flow', 'Atlas', 'Trace', 'Prism', 'Weave'])}${pick(['Vis', 'View', 'Explorer', 'Board'])}: Interactive ${cap(v)} of ${cap(o)}`, a: 'We introduce an interactive visual analytics system for' },
];
const cap = s => s.replace(/\b\w/g, c => c.toUpperCase());
const FIRST = ['Ana', 'Ben', 'Chen', 'Dana', 'Elif', 'Felix', 'Grace', 'Hiro', 'Ines', 'Jon', 'Kaveh', 'Lena', 'Mei', 'Noah', 'Olga', 'Priya', 'Ravi', 'Sara', 'Tomas', 'Uma', 'Wei', 'Yara'];
const LAST = ['Arendt', 'Bauer', 'Costa', 'Dubois', 'Eriksen', 'Fischer', 'Gupta', 'Hansen', 'Ito', 'Jensen', 'Kim', 'Laurent', 'Moreau', 'Nakamura', 'Okafor', 'Park', 'Quinn', 'Rossi', 'Silva', 'Tanaka', 'Vogel', 'Wang', 'Zhou'];
const VENUES = ['IEEE Trans. Vis. Comput. Graph.', 'IEEE VIS (Short Papers)', 'Comput. Graph. Forum', 'CHI', 'IEEE PacificVis'];
const OTHER = ['SIGMOD Conference', 'NeurIPS', 'ICSE', 'Bioinformatics'];

const records = [], abstracts = {};
for (let i = 0; i < 170; i++) {
  const topic = pick(TOPICS), second = rand() < 0.35 ? pick(TOPICS) : null;
  const form = pick(FORMS), o = pick(topic.obj), v = pick(topic.verb);
  const year = 2010 + Math.floor(rand() * 13);
  const venue = i % 9 === 8 ? pick(OTHER) : pick(VENUES);
  const authors = Array.from({ length: 2 + Math.floor(rand() * 4) }, () => `${pick(FIRST)} ${pick(LAST)}`);
  const title = form.t(v, o);
  const doi = `10.9999/synthetic.${2000 + i}`;
  records.push({ key: `synthetic/${venue.split(' ')[0].toLowerCase()}/${i}`, title, authors: [...new Set(authors)], year, venue, doi });
  if (rand() < 0.94) {
    abstracts[doi] = `${form.a} ${o} based on ${v}. In our approach ${topic.detail}. ` +
      (second ? `We also connect this to ${second.obj[0]}, where ${second.detail}. ` : '') +
      `We demonstrate the approach with ${pick(['two case studies', 'a usage scenario', 'expert interviews', 'a benchmark comparison', 'a crowdsourced experiment'])} and discuss implications for ${pick(['visualization design', 'analysts', 'future research', 'tool builders'])}.`;
  }
  if (i % 37 === 5) records.push({ ...records.at(-1), key: records.at(-1).key + '-dup' }); // duplicate row for tool_3
}
mkdirSync('data/raw', { recursive: true });
writeFileSync('data/raw/dblp_records.json', JSON.stringify(records, null, 1));
writeFileSync('data/raw/abstracts.json', JSON.stringify(abstracts, null, 1));
console.log(`wrote ${records.length} synthetic dblp records and ${Object.keys(abstracts).length} abstracts`);
