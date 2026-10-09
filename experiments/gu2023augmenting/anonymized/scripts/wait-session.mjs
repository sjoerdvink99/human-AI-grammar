// Polls a session until process 1 finishes and prints a summary. Usage: node scripts/wait-session.mjs <port> <id>
const [port, id] = process.argv.slice(2);
for (;;) {
  const j = await (await fetch(`http://localhost:${port}/api/sessions/${id}`)).json();
  if (j.status !== 'running') {
    console.log(j.status, j.error ?? '');
    console.log(j.steps.map((x) => `${x.key}: ${x.status} ${x.detail ?? ''}`).join('\n'));
    if (j.result) {
      console.log(JSON.stringify(j.result.tileScores.slice(0, 3)));
      console.log(j.result.priorities.map((p) => p.priority).join(' '));
      console.log(j.result.regions.coarse.map((r) => `${r.id}:${r.score}`).join(' '));
    }
    break;
  }
  await new Promise((r) => setTimeout(r, 3000));
}
