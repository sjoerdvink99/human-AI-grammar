import { readFileSync, writeFileSync } from 'node:fs';
import { parseCsv } from '../shared/csv.js';
import { trainModel } from '../server/model.js';
const t = Date.now();
const p = await trainModel(parseCsv(readFileSync('data/training.csv','utf8')));
writeFileSync('data/model.json', JSON.stringify(p,null,2));
console.log((Date.now()-t)/1000, JSON.stringify(p.means));
