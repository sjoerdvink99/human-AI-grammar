// Process 1: dblp_records -> ... -> paper_corpus + embeddings + projections, written to data/corpus.json.
// Model outputs are cached in data/cache so an interrupted run resumes.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { selectVenues, extractAugment, cleanCorpus, project } from './tools.js';
import { specterEmbed, gloveEmbed, SPECTER_AXES, GLOVE_TERMS } from '../server/embeddings.js';

const readJson = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);
mkdirSync('data/cache', { recursive: true });

if (!existsSync('data/raw/dblp_records.json')) {
  console.error('data/raw/dblp_records.json missing - run `npm run sample` first or add a DBLP export.');
  process.exit(1);
}
const dblp_records = readJson('data/raw/dblp_records.json');
const abstracts = readJson('data/raw/abstracts.json', {});
const limit = Number(process.env.LIMIT || Infinity);

const venue_records = selectVenues(dblp_records);                      // [tool_1 select]
console.log(`tool_1 select: ${dblp_records.length} -> ${venue_records.length} venue records`);
const augmented_records = extractAugment(venue_records, abstracts);   // [tool_2 extract]
console.log(`tool_2 extract: ${augmented_records.filter(r => r.abstract).length} with abstracts`);
const paper_corpus = cleanCorpus(augmented_records).slice(0, limit);  // [tool_3 modify]
console.log(`tool_3 modify: paper_corpus has ${paper_corpus.length} papers`);

// Cache keyed by title so ids may change between runs without re-embedding.
const keyed = cache => new Proxy(cache, {
  get: (t, id) => t[paper_corpus.find(p => p.id === id)?.title],
  set: (t, id, v) => { t[paper_corpus.find(p => p.id === id)?.title] = v; return true; },
});
const progress = (name, file, store) => (done, total) => {
  writeFileSync(file, JSON.stringify(store));
  console.log(`${name}: ${done}/${total}`);
};

const specterStore = readJson('data/cache/specter.json', {});
const specter_embeddings = await specterEmbed(paper_corpus, {              // [model_1 translate]
  cache: keyed(specterStore), onProgress: progress('model_1 translate', 'data/cache/specter.json', specterStore),
});
const gloveStore = readJson('data/cache/glove.json', {});
const glove_embeddings = await gloveEmbed(paper_corpus, {                  // [model_2 translate]
  cache: keyed(gloveStore), onProgress: progress('model_2 translate', 'data/cache/glove.json', gloveStore),
});
writeFileSync('data/cache/specter.json', JSON.stringify(specterStore));
writeFileSync('data/cache/glove.json', JSON.stringify(gloveStore));

const specter_projection = project(specter_embeddings);                    // [tool_4 translate]
const glove_projection = project(glove_embeddings);
console.log('tool_4 translate: projections done');

const out = {
  built: new Date().toISOString(),
  axes: { specter: SPECTER_AXES, glove: GLOVE_TERMS },
  papers: paper_corpus.map((p, i) => ({
    ...p,
    specter: specter_embeddings[i], glove: glove_embeddings[i],
    specterXY: specter_projection[i], gloveXY: glove_projection[i],
  })),
};
writeFileSync('data/corpus.json', JSON.stringify(out));
console.log(`wrote data/corpus.json (${out.papers.length} papers)`);
