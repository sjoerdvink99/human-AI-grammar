// Walk processes 4–16 through the HTTP API (the UI calls the same endpoints).
const B = 'http://localhost:8787';
const post = async (u, b) => { const r = await fetch(B + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b ?? {}) }); const j = await r.json(); if (!r.ok) throw new Error(u + ': ' + j.error); return j; };
const get = async (u) => (await fetch(B + u)).json();
const wait = async (f) => { while (true) { const x = await get('/api/flows/' + f.id); if (x.status !== 'running') return x; await new Promise((r) => setTimeout(r, 1500)); } };
const show = (f) => console.log(`${f.process} ${f.status}${f.awaiting ? ' awaiting ' + f.awaiting : ''} | ${f.steps.map((s) => s.id).join(' → ')}${f.error ? ' | ERROR ' + f.error : ''}${f.graphVersion ? ' | v' + f.graphVersion : ''}`);
const which = process.argv.slice(2);
const on = (k) => !which.length || which.includes(k);

if (on('p4')) console.log('P4', (await post('/api/ask', { transcript: 'How far is the sofa from the TV?' })).answer);
if (on('p5')) { const r = await post('/api/ideas', { transcript: 'Make the room cozier for reading' }); console.log('P5', r.ideas); await post('/api/ideas/select', { idea: r.ideas[0] }); console.log('P6 pinned'); }
if (on('p7')) { const { candidates } = await post('/api/reachable'); console.log('P7 r19', candidates); if (candidates[0]) { const { graph } = await post('/api/execute', { kind: 'move', objectId: candidates[0], placement: { position: [0.5, 0.5], yawDeg: 30 } }); console.log('P7 executed v' + graph.version); } }
if (on('p8')) { const f = await wait(await post('/api/command', { transcript: 'add a tall green floor lamp next to the sofa', chooseOptions: false })); show(f); console.log(f.assets?.[0]?.name, f.placements?.[0]); }
if (on('p9')) { let f = await wait(await post('/api/command', { transcript: 'put a small round side table next to the armchair', chooseOptions: true })); show(f); if (f.awaiting === 'asset') { await post(`/api/flows/${f.id}/choose`, { index: 1 }); f = await wait(f); show(f); if (f.awaiting === 'placement') { f = await post(`/api/flows/${f.id}/choose`, { index: 0 }); show(f); } } }
if (on('p10')) { let f = await wait(await post('/api/command', { transcript: 'move the armchair next to the window', chooseOptions: false })); show(f); if (f.awaiting) { f = await post(`/api/flows/${f.id}/choose`, { index: 0 }); show(f); } }
if (on('p11')) show(await wait(await post('/api/command', { transcript: 'make the coffee table twenty percent bigger', chooseOptions: false })));
if (on('p12')) { let f = await wait(await post('/api/command', { transcript: 'turn the sofa a bit', chooseOptions: true })); show(f); if (f.awaiting) show(await post(`/api/flows/${f.id}/choose`, { index: 1 })); }
if (on('p13')) show(await wait(await post('/api/command', { transcript: 'rotate every cabinet by ninety degrees', chooseOptions: false })));
if (on('p14')) { let f = await wait(await post('/api/command', { transcript: 'remove that cabinet', chooseOptions: true })); show(f); if (f.awaiting) show(await post(`/api/flows/${f.id}/choose`, { index: 0 })); }
if (on('p15')) { const g = (await get('/api/state')).graph; const o = g.objects[0]; const { graph } = await post('/api/execute', { kind: 'properties', objectId: o.id, props: { position: [o.position[0], o.position[2] + 0.2], elevation: 0, yawDeg: 15, scale: 1, color: '#336699' } }); console.log('P15 v' + graph.version); }
if (on('p16')) { const g = (await get('/api/state')).graph; const { graph } = await post('/api/execute', { kind: 'action', objectId: g.objects[0].id, action: 'duplicate' }); console.log('P16 v' + graph.version, graph.objects.length, 'objects'); }
