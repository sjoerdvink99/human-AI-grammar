import { parseStoryScript } from '../src/shared/script.ts';
import { optimizeLayout } from '../src/shared/optimizer.ts';
import { SAMPLES } from '../src/samples.ts';
const script = parseStoryScript(SAMPLES[0].source);
const initial = optimizeLayout(script, []);
const user = optimizeLayout(script, [{ type: 'straighten', character: 'old_wick', t0: 0, t1: 8 }, { type: 'order', above: 'elsie', below: 'mara', t0: 0, t1: 0 }]);
const t = Date.now();
const res = await fetch('http://localhost:8787/api/agent/select-action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ script, reference: initial, user, step: 1, limit: 15 }) });
console.log(res.status, JSON.stringify(await res.json()), Date.now() - t, 'ms');
