// Dev helper: drives processes 9–14 through the HTTP API against a running server, picking option 0 at each human step.
const B = 'http://localhost:8787';
const post = (p, b) => fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
const get = (p) => fetch(B + p).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pose = { position: [6, 1.5, 8], yaw: 0.6, pitch: -0.1 };

async function run(request, mode) {
  const t = Date.now();
  let j = await post('/api/command', { request, mode, pose });
  if (j.error) return console.log('ERR', j.error);
  for (;;) {
    await sleep(1500);
    j = await get(`/api/jobs/${j.id}`);
    if (j.status === 'awaiting') {
      console.log(`  awaiting ${j.awaiting.kind}: ${j.awaiting.options.length} options`, JSON.stringify(j.awaiting.options.map((o) => o.name ?? o.target_ids ?? o.position)).slice(0, 200));
      await post(`/api/jobs/${j.id}/choose`, { index: 0 });
      continue;
    }
    if (j.status !== 'running') break;
  }
  console.log(`[${mode}] "${request}" → ${j.kind} ${j.status} ${j.error ?? ''} (${((Date.now() - t) / 1000).toFixed(0)}s)`);
  console.log('  ' + j.steps.map((s) => `${s.key}:${s.status}`).join(' → '));
}

const which = process.argv[2] ?? 'all';
if (which === 'all' || which === 'p9') await run('add a small wooden rowing boat near the lawn', 'assisted');
if (which === 'all' || which === 'p10') await run('place the market umbrella from the library next to the east bench', 'assisted');
if (which === 'all' || which === 'p11') await run('turn the pumpkin to face north and make it twice as big', 'decided');
if (which === 'all' || which === 'p12') await run('move the boat closer to the fountain', 'assisted');
if (which === 'all' || which === 'p14') await run('remove one of the park benches', 'assisted');
if (which === 'all' || which === 'p13') await run('delete the umbrella', 'decided');
const st = await get('/api/state');
console.log('virtual nodes:', st.sceneGraph.nodes.filter((n) => n.kind === 'virtual').map((n) => n.id).join(', '), '| version', st.sceneGraph.version);
