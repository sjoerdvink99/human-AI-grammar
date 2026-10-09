// Generates the seed r1 training table (data/training.csv) by drawing synthetic examples and
// running the same translate -> modify -> extract -> compose steps the app uses.
import { mkdirSync, writeFileSync } from 'node:fs';
import { binarize, composeElements, elementFeatures, extractComponents } from '../shared/pipeline.js';
import { drawExample, Paper, rng } from '../shared/synth.js';
import { CLASSES, HEIGHT, TrainingRow, WIDTH } from '../shared/types.js';
import { toCsv } from '../shared/csv.js';

const PER_CLASS = Number(process.argv[2] ?? 16);
const rand = rng(42);
const rows: TrainingRow[] = [];
for (const cls of CLASSES) {
  let made = 0;
  while (made < PER_CLASS) {
    const p = new Paper(rng(Math.floor(rand() * 1e9)));
    drawExample(p, cls, 20 + rand() * 200, 20 + rand() * 200);
    const mask = binarize(p.raster);
    const { components } = extractComponents(mask);
    const elements = composeElements(components, WIDTH);
    if (elements.length !== 1) continue; // only clean single-element examples
    rows.push({ features: elementFeatures(elements[0], components, WIDTH, HEIGHT), label: cls });
    made++;
  }
}
mkdirSync('data', { recursive: true });
writeFileSync('data/training.csv', toCsv(rows) + '\n');
console.log(`wrote ${rows.length} rows to data/training.csv`);
