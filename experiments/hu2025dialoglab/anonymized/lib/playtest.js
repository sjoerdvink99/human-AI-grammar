// Process 8: tool_2 execute (automated playtest trace r36), tool_4 evaluate (r37),
// tool_4 translate (r38: graph diagram SVG coloured by check status).

/** tool_2 execute: deterministic exploration of the package, as a readable trace. */
export function executePlaytest(pkg) {
  const lines = [];
  const scenes = new Map(pkg.scenes.map((s) => [s.id, s]));
  const start = pkg.startSceneId || pkg.scenes[0]?.id;
  if (!start) return { trace: 'No scenes to play.', reached: [], endingsReached: [] };
  const inventory = new Set();
  const reached = new Set([start]);
  const queue = [start];
  lines.push(`START at "${scenes.get(start)?.title}"`);
  // Iterate to a fixpoint so items taken later can unlock earlier rules.
  let changed = true;
  let pass = 0;
  while (changed && pass < 10) {
    changed = false;
    pass++;
    const order = [...reached];
    for (const id of order) {
      const s = scenes.get(id);
      if (!s) continue;
      for (const o of s.objects) {
        for (const i of o.interactions) {
          const blocked = i.requires && !inventory.has(i.requires);
          if (pass === 1 || !blocked) lines.push(`  [${s.title}] ${i.verb} ${o.name} → ${blocked ? `blocked (needs ${i.requires})` : i.outcome}${i.outcome === 'goto' && !blocked ? ` "${scenes.get(i.target)?.title || i.target}"` : ''}`);
          if (blocked) continue;
          if (i.outcome === 'take' && !inventory.has(o.name)) { inventory.add(o.name); changed = true; }
          if (i.outcome === 'goto' && scenes.has(i.target) && !reached.has(i.target)) { reached.add(i.target); queue.push(i.target); changed = true; }
        }
      }
      for (const e of s.exits) {
        if (!reached.has(e.to) && scenes.has(e.to)) {
          lines.push(`  [${s.title}] exit "${e.label}" → "${scenes.get(e.to).title}"`);
          reached.add(e.to);
          changed = true;
        }
      }
    }
  }
  lines.push(`Inventory collected: ${[...inventory].join(', ') || 'nothing'}`);
  const endingsReached = [...reached].filter((id) => scenes.get(id)?.isEnding);
  lines.push(`Reached ${reached.size}/${scenes.size} scenes; endings reached: ${endingsReached.map((id) => scenes.get(id).title).join(', ') || 'none'}`);
  return { trace: lines.join('\n'), reached: [...reached], endingsReached };
}

/** tool_4 evaluate: checks on the package given the trace. */
export function evaluatePackage(pkg, run) {
  const issues = [];
  const status = {};
  const reached = new Set(run.reached);
  for (const s of pkg.scenes) {
    const sceneIssues = [];
    if (!reached.has(s.id)) sceneIssues.push({ severity: 'error', text: 'unreachable from the start scene' });
    const gotos = s.objects.some((o) => o.interactions.some((i) => i.outcome === 'goto'));
    if (!s.isEnding && !s.exits.length && !gotos) sceneIssues.push({ severity: 'error', text: 'dead end: no exits and not an ending' });
    if (!s.background) sceneIssues.push({ severity: 'warning', text: 'no background image' });
    if (!s.setting && !s.goal) sceneIssues.push({ severity: 'warning', text: 'no setting or goal for the narrator' });
    for (const c of s.characters) if (!c.persona) sceneIssues.push({ severity: 'warning', text: `character "${c.name}" has no persona` });
    for (const o of s.objects) if (!o.interactions.length) sceneIssues.push({ severity: 'warning', text: `object "${o.name}" has no interactions` });
    for (const i of sceneIssues) issues.push({ sceneId: s.id, scene: s.title, ...i });
    status[s.id] = sceneIssues.some((i) => i.severity === 'error') ? 'error' : sceneIssues.length ? 'warning' : 'ok';
  }
  const hasEnding = pkg.scenes.some((s) => s.isEnding);
  if (!hasEnding) issues.push({ sceneId: null, scene: '(story)', severity: 'error', text: 'no scene is marked as an ending' });
  else if (!run.endingsReached.length) issues.push({ sceneId: null, scene: '(story)', severity: 'error', text: 'no ending is reachable' });
  return {
    scenes: pkg.scenes.length,
    reachable: run.reached.length,
    endingsReachable: run.endingsReached.length,
    errors: issues.filter((i) => i.severity === 'error').length,
    warnings: issues.filter((i) => i.severity === 'warning').length,
    status,
    issues,
  };
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

/** tool_4 translate: r37 onto the scene graph as an SVG diagram (r38). */
export function translateGraph(pkg, evaluation) {
  const n = pkg.scenes.length;
  const W = 560;
  const H = 360;
  const R = Math.min(W, H) / 2 - 60;
  const pos = {};
  pkg.scenes.forEach((s, i) => {
    const a = (i / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
    pos[s.id] = n === 1 ? [W / 2, H / 2] : [W / 2 + R * Math.cos(a), H / 2 + R * Math.sin(a)];
  });
  const colors = { ok: '#3c9a5f', warning: '#d9a21b', error: '#c4553b' };
  let edges = '';
  for (const s of pkg.scenes) {
    const targets = [
      ...s.exits.map((e) => ({ to: e.to, dash: '' })),
      ...s.objects.flatMap((o) => o.interactions.filter((i) => i.outcome === 'goto').map((i) => ({ to: i.target, dash: '5 4' }))),
    ];
    for (const t of targets) {
      if (!pos[t.to]) continue;
      const [x1, y1] = pos[s.id];
      const [x2, y2] = pos[t.to];
      const d = Math.hypot(x2 - x1, y2 - y1) || 1;
      const nx = (-(y2 - y1) / d) * 7;
      const ny = ((x2 - x1) / d) * 7;
      const ex = x2 - ((x2 - x1) / d) * 30 + nx;
      const ey = y2 - ((y2 - y1) / d) * 30 + ny;
      const sx = x1 + ((x2 - x1) / d) * 28 + nx;
      const sy = y1 + ((y2 - y1) / d) * 28 + ny;
      edges += `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="#777" stroke-width="2" ${t.dash ? `stroke-dasharray="${t.dash}"` : ''} marker-end="url(#arr)"/>`;
    }
  }
  let nodes = '';
  for (const s of pkg.scenes) {
    const [x, y] = pos[s.id];
    const st = evaluation.status[s.id] || 'ok';
    const start = s.id === pkg.startSceneId;
    nodes += `<g data-scene="${esc(s.id)}"><circle cx="${x}" cy="${y}" r="26" fill="${colors[st]}" stroke="${start ? '#111' : '#fff'}" stroke-width="${start ? 4 : 2}"${s.isEnding ? ' stroke-dasharray="4 3"' : ''}><title>${esc(s.title)}: ${st}</title></circle>
<text x="${x}" y="${y + 44}" text-anchor="middle" font-size="12" font-family="system-ui">${esc(s.title)}${start ? ' (start)' : ''}${s.isEnding ? ' (end)' : ''}</text></g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Scene graph with check status">
<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#777"/></marker></defs>
${edges}${nodes}
<g font-size="11" font-family="system-ui"><circle cx="14" cy="14" r="6" fill="${colors.ok}"/><text x="24" y="18">ok</text><circle cx="54" cy="14" r="6" fill="${colors.warning}"/><text x="64" y="18">warning</text><circle cx="124" cy="14" r="6" fill="${colors.error}"/><text x="134" y="18">error</text><text x="180" y="18">solid = exit, dashed = object leads there</text></g></svg>`;
}
