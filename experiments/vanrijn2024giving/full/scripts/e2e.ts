// End-to-end walkthrough of all nine processes against a fresh server (real model calls).
// Usage: npm run e2e
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3099;
const BASE = `http://localhost:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rvl-e2e-'));
const server = spawn('npx', ['tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir }, stdio: 'inherit' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (...a: unknown[]) => console.log('[e2e]', ...a);

async function api<T = any>(url: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetch(BASE + url, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${url}: ${data.error}`);
  return data;
}

async function main() {
  for (let i = 0; i < 50; i++) {
    try { await api('/api/state'); break; } catch { await sleep(300); }
  }
  await api('/api/settings', { responsesPerIteration: 1, iterations: 2, tagParticipantsTarget: 2, attributesPerRater: 4, factors: 3 }, 'PUT');
  const robots: any[] = (await api('/api/state')).robots;

  // Process 1: match voices
  const t0 = Date.now();
  for (;;) {
    let trial = await api('/api/match/next?participant=P1');
    if (!trial) break;
    while (!trial.ready) {
      if (trial.error) throw new Error(trial.error);
      await sleep(1000);
      trial = await api(`/api/match/trial/${trial.robot.id}`);
    }
    const pick = trial.options[Math.floor(Math.random() * trial.options.length)];
    const audio = await fetch(BASE + pick.audioUrl);
    if (!audio.ok || (await audio.arrayBuffer()).byteLength < 1000) throw new Error('voice audio missing');
    await api('/api/match/choice', { participant: 'P1', robotId: trial.robot.id, iteration: trial.iteration, value: pick.value });
    log(`P1 matched ${trial.robot.id} iter ${trial.iteration} (${trial.dimension.kind}) → ${pick.value}`);
  }
  for (;;) {
    const s = await api('/api/state');
    const pending = Object.values(s.matchChains as Record<string, any>).filter((c) => !c.finalVoiceUrl).length;
    if (!pending) break;
    log(`waiting for ${pending} final voices`);
    await sleep(3000);
  }
  log(`process 1 done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

  // Processes 2 & 3: tagging
  const words = ['friendly', 'boxy', 'cute', 'metallic', 'tall', 'scary', 'warm', 'deep', 'squeaky', 'calm'];
  for (const m of ['image', 'voice']) {
    for (const p of ['T1', 'T2']) {
      for (;;) {
        const task = await api(`/api/tags/${m}/next?participant=${p}`);
        if (!task) break;
        const feedback = task.tags.map((t: any, i: number) => ({ tagId: t.id, rating: (i % 5) + 1, flag: i === 0 }));
        const newTags = [words[Math.floor(Math.random() * words.length)], words[Math.floor(Math.random() * words.length)]];
        await api(`/api/tags/${m}/submit`, { participant: p, itemId: task.robot.id, feedback, newTags });
      }
    }
    log(`process ${m === 'image' ? 2 : 3} done`);
  }

  // Process 4: select attributes
  const src = await api('/api/attributes/sources');
  const attrs = [...new Set([...src.imageTags.map((t: any) => t.text), ...src.voiceTags.map((t: any) => t.text), ...src.literatureLabels.slice(0, 4)])];
  await api('/api/attributes', { attributes: attrs }, 'PUT');
  log(`process 4 selected ${attrs.length} attributes`);

  // Processes 5 & 6: ratings
  for (const m of ['image', 'voice']) {
    for (let p = 0; p < 12; p++) {
      for (;;) {
        const task = await api(`/api/ratings/${m}/next?participant=R${p}`);
        if (!task || task.error) break;
        const ri = robots.findIndex((r) => r.id === task.robot.id);
        const values = Object.fromEntries(task.attributes.map((a: string, j: number) => [a, 1 + ((ri * 3 + a.length + j * p) % 5)]));
        await api(`/api/ratings/${m}/submit`, { participant: `R${p}`, itemId: task.robot.id, values });
      }
    }
    const table = await api(`/api/ratings/${m}/table`);
    log(`process ${m === 'image' ? 5 : 6}: ${table.items.length} items × ${table.attributes.length} attributes`);
  }

  // Process 7: factors
  const f = await api('/api/factors', {});
  log(`process 7: factors ${f.names.join(' | ')}`);

  // Process 8: by robot
  const c8 = await api(`/api/predict/robot/${robots[0].id}`);
  log(`process 8: top ${c8.map((c: any) => `${c.robot.name}:${c.similarity.toFixed(2)}`).join(', ')}`);
  if (!c8.length || c8[0].robot.id !== robots[0].id) throw new Error('process 8 should rank the selected robot first');

  // Process 9: by profile
  const c9 = await api('/api/predict/profile', { profile: f.names.map(() => 0.5) });
  log(`process 9: top ${c9.map((c: any) => `${c.robot.name}:${c.similarity.toFixed(2)}`).join(', ')}`);
  if (!c9.length) throw new Error('process 9 returned no candidates');
  log('ALL PROCESSES OK');
}

main()
  .catch((e) => {
    console.error('[e2e] FAILED', e);
    process.exitCode = 1;
  })
  .finally(() => server.kill());
