// API walkthrough of processes 3, 5 and 6 against a running server (npm start).
import { extractTableContext } from '../shared/tableContext.ts';
import { SEED_TRIPLETS } from '../data/seed/nvbench_triplets.ts';
const B = 'http://localhost:3001';
const post = async (u: string, b: unknown) => (await fetch(B + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).text();
const tables = await (await fetch(B + '/api/tables')).json();
const ctx = extractTableContext(tables.find((t: any) => t.id === 'sales'));

// Process 3: change the filter of a candidate and regenerate steps 3–6
const answers = { ...SEED_TRIPLETS[0].answers, filters: [{ column: 'channel', op: '==', value: 'Retail' }] };
const sse = await post('/api/regenerate', { tableContext: ctx, utterance: 'which regions bring in the most money', answers, editedStep: 'filters' });
const done = sse.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6))).find((e) => e.type === 'done' || e.type === 'error');
console.log('P3', JSON.stringify(done).slice(0, 400));

// Process 5
const nv = JSON.parse(await (await fetch(B + '/api/nvbench')).text());
const sampled = nv.triplets.slice(0, 3);
const r1 = JSON.parse(await post('/api/dataset/abstract', { triplets: sampled, prompt: nv.defaultPrompt, round: 1 }));
console.log('P5 round1', r1.triplets?.map((t: any) => t.utterance) ?? r1);
const r2 = JSON.parse(await post('/api/dataset/abstract', { triplets: sampled, prompt: nv.defaultPrompt + '\nNever mention a chart type.', round: 2 }));
const comb = JSON.parse(await post('/api/dataset/combine', { first: r1.triplets, additional: r2.triplets }));
const ds = JSON.parse(await post('/api/dataset/compose', { verified: comb.combined, sampled }));
console.log('P5 dataset', ds.dataset.length);

// Process 6
const sa = JSON.parse(await post('/api/training/extract', {}));
const ex = JSON.parse(await post('/api/training/compose', sa));
const split = JSON.parse(await post('/api/training/select', ex));
const w = JSON.parse(await post('/api/training/train', split));
console.log('P6', sa.subtaskAnswers.length, ex.examples.length, split.training.length, w.exemplarCount);
