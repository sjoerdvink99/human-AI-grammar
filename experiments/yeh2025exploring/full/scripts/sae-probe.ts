import { readFileSync } from 'node:fs';
import { embed } from '../server/embed.js';
import { trainGatedSAE, encode } from '../server/sae.js';
const lines = [...readFileSync('server/data/reference.txt','utf8').split('\n'), ...readFileSync('server/data/sample.txt','utf8').split('\n')].filter(Boolean);
const X = await embed(lines);
const lambda = Number(process.argv[2] ?? 0.6);
const t = Date.now();
const m = trainGatedSAE(X, { lambda, onProgress: (p, i) => { if (Math.round(p*60)%15===0) console.log(i); } });
console.log('ms', Date.now()-t, 'latents', m.latents);
const acts = X.map(x => encode(m, x).f);
let alive = 0;
for (let j=0;j<m.latents;j++){ const r = acts.map((f,i)=>({i,a:f[j]})).filter(x=>x.a>0).sort((a,b)=>b.a-a.a); if (r.length>=2) alive++; if (j<6) console.log(j, r.length, r.slice(0,3).map(x=>lines[x.i]).join(' | ')); }
console.log('alive', alive);
