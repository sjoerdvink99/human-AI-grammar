// Library of composed plans: (r13_1: artifact record)* persisted as JSON.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

export function createStore(file) {
  async function all() {
    try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  }
  async function save(plan) {
    const plans = await all();
    const i = plans.findIndex(p => p.id === plan.id);
    if (i >= 0) plans[i] = plan; else plans.unshift(plan);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(plans, null, 2));
    return plan;
  }
  async function get(id) { return (await all()).find(p => p.id === id) ?? null; }
  async function remove(id) {
    const plans = (await all()).filter(p => p.id !== id);
    await writeFile(file, JSON.stringify(plans, null, 2));
  }
  return { all, save, get, remove };
}
