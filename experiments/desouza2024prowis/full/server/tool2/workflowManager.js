// tool_2 — workflow management system.
// [tool_2 delegate] workflow → wrf_tasks: turns the task graph into scheduled tasks and runs them
// in dependency order; the wrf task calls tool_3.
// [tool_2 execute] run_action → run_status: abort / restart.
import { runForecast } from '../tool3/weatherModel.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class WorkflowManager {
  constructor(store, { msPerHour = 600, msPerPrepStep = 800, failProb = 0.15 } = {}) {
    this.store = store;
    this.msPerHour = msPerHour;
    this.msPerPrepStep = msPerPrepStep;
    this.failProb = failProb;
    this.abortFlags = new Set();
    this.active = new Set();
  }

  // Runs left "in progress" by a previous server process cannot continue: mark them failed so
  // they can be restarted (the wrf task resumes from its last output hour).
  recover() {
    for (const r of this.store.runs()) {
      if (['queued', 'preprocessing', 'running'].includes(r.status)) {
        r.status = 'failed';
        r.error = 'interrupted (server stopped)';
        for (const t of r.tasks) if (t.status === 'running' || t.status === 'queued') t.status = t.status === 'running' ? 'failed' : 'queued';
      }
    }
    this.store.save();
  }

  delegate(runId) {
    const r = this.store.run(runId);
    r.tasks = r.workflow.nodes.map((n) => ({
      id: n.id, label: n.label, deps: r.workflow.edges.filter((e) => e.to === n.id).map((e) => e.from),
      status: n.reuseFrom ? 'reused' : 'queued', reuseFrom: n.reuseFrom, startedAt: null, endedAt: null, message: n.reuseFrom ? `reusing output of ${n.reuseFrom}` : '',
    }));
    this.store.save();
    return r.tasks;
  }

  start(runId) {
    if (this.active.has(runId)) return;
    this.active.add(runId);
    this._execute(runId).finally(() => { this.active.delete(runId); this.abortFlags.delete(runId); this.store.save(); });
  }

  async _execute(runId) {
    const r = this.store.run(runId);
    r.attempts += 1;
    r.error = null;
    const firstAttempt = r.attempts === 1;
    try {
      for (const t of r.tasks) {
        if (t.status === 'completed' || t.status === 'reused') continue;
        if (this.abortFlags.has(runId)) throw Object.assign(new Error('aborted'), { aborted: true });
        t.status = 'running'; t.startedAt = new Date().toISOString(); t.message = '';
        r.status = t.id === 'wrf' ? 'running' : 'preprocessing';
        this.store.save();
        if (t.id === 'wrf') {
          const fromHour = r.progress.hour + 1;
          const failAtHour = firstAttempt && Math.random() < this.failProb ? Math.max(fromHour + 1, Math.floor(Math.random() * r.config.settings.duration)) : null;
          t.message = fromHour > 0 ? `restarted from forecast hour ${fromHour}` : '';
          await runForecast(r.config, {
            dataDir: this.store.dataDir, fromHour, failAtHour, msPerHour: this.msPerHour,
            shouldAbort: () => this.abortFlags.has(runId),
            onHour: (h) => { r.progress.hour = h; this.store.save(); },
          });
        } else {
          const steps = 4;
          for (let i = 0; i < steps; i++) {
            if (this.abortFlags.has(runId)) throw Object.assign(new Error('aborted'), { aborted: true });
            await sleep(this.msPerPrepStep / steps);
          }
        }
        t.status = 'completed'; t.endedAt = new Date().toISOString();
      }
      r.status = 'completed';
    } catch (e) {
      const t = r.tasks.find((x) => x.status === 'running');
      if (e.aborted) { r.status = 'aborted'; r.error = 'aborted by user'; if (t) { t.status = 'aborted'; t.endedAt = new Date().toISOString(); } }
      else { r.status = 'failed'; r.error = e.message; if (t) { t.status = 'failed'; t.message = e.message; t.endedAt = new Date().toISOString(); } }
    }
    this.store.save();
  }

  // [tool_2 execute] run_action → run_status
  execute(runId, action) {
    const r = this.store.run(runId);
    if (!r) throw new Error('unknown run');
    if (action === 'abort') {
      if (!['queued', 'preprocessing', 'running'].includes(r.status)) throw new Error(`cannot abort a ${r.status} run`);
      this.abortFlags.add(runId);
      if (!this.active.has(runId)) { r.status = 'aborted'; r.error = 'aborted by user'; }
    } else if (action === 'restart') {
      if (!['failed', 'aborted'].includes(r.status)) throw new Error(`only failed or aborted runs can be restarted (this run is ${r.status})`);
      for (const t of r.tasks) if (['failed', 'aborted', 'running'].includes(t.status)) t.status = 'queued';
      r.status = 'queued';
      this.abortFlags.delete(runId);
      this.start(runId);
    } else throw new Error('run_action must be abort or restart');
    this.store.save();
    return r.status;
  }
}
