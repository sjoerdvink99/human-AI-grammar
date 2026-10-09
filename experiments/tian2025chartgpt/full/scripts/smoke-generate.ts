import { extractTableContext } from '../shared/tableContext.ts';
const tables = await (await fetch('http://localhost:3001/api/tables')).json();
const ctx = extractTableContext(tables.find((t: any) => t.id === 'sales'));
const t0 = Date.now();
const res = await fetch('http://localhost:3001/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tableContext: ctx, utterance: 'how are the products doing' }) });
const text = await res.text();
for (const line of text.split('\n\n')) { if (!line) continue; const e = JSON.parse(line.slice(6)); if (e.type==='done') console.log('DONE', JSON.stringify(e.retained.map((r:any)=>[r.logProb.toFixed(2), r.answers]))); else console.log(e.type, e.message ?? e.label, e.paths?.map((p:any)=>p.summary+' '+p.logProb.toFixed(2)).join(' | ') ?? ''); }
console.log((Date.now()-t0)/1000, 's');
