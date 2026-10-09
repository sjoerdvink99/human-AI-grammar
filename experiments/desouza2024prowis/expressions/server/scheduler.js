// tool_2: the workflow manager.
//   delegate: workflow -> wrf_tasks (job records in a queue)
//   execute:  run_action -> run_status (pause / resume / cancel / restart)
// It drives tool_3 (WrfSim) task by task.

const STEP_MS = { geogrid: 900, ungrib: 700, metgrid: 800, real: 600, post: 400 };
export const RUN_ACTIONS = ['pause', 'resume', 'cancel', 'restart'];

export class Scheduler {
  constructor({ maxConcurrent = 3, tickMs = 100, speed = 1, onRunComplete = () => {} } = {}) {
    this.tasks = new Map();
    this.runs = new Map(); // run id -> { id, sim, paused, cancelled, tasks: [] }
    this.maxConcurrent = maxConcurrent;
    this.speed = speed;
    this.onRunComplete = onRunComplete;
    this.timer = setInterval(() => this.tick(tickMs), tickMs);
    this.timer.unref?.();
  }

  stop() { clearInterval(this.timer); }

  registerRun(run) {
    this.runs.set(run.id, { ...run, paused: false, cancelled: false, tasks: [] });
  }

  /** tool_2 delegate: one task record per workflow node, dependencies from edges. */
  delegate(workflow) {
    const created = [];
    for (const n of workflow.nodes) {
      const deps = workflow.edges.filter((e) => e.target === n.id).map((e) => e.source);
      const t = {
        id: n.id, workflow: workflow.id, run: n.run, step: n.step, depends_on: deps,
        status: 'queued', progress: 0, started: null, finished: null, elapsed: 0,
      };
      this.tasks.set(t.id, t);
      if (n.run) this.runs.get(n.run)?.tasks.push(t.id);
      created.push(t);
    }
    return created;
  }

  ready(t) {
    return t.status === 'queued' && t.depends_on.every((d) => this.tasks.get(d)?.status === 'done');
  }

  tick(dt) {
    const active = [...this.tasks.values()].filter((t) => t.status === 'running' && t.run);
    let slots = this.maxConcurrent - active.length;
    for (const t of this.tasks.values()) {
      if (!this.ready(t)) continue;
      const run = t.run ? this.runs.get(t.run) : null;
      if (run && (run.paused || run.cancelled)) continue;
      if (run) { if (slots <= 0) continue; slots--; }
      t.status = 'running'; t.started = Date.now(); t.elapsed = 0;
    }
    for (const t of this.tasks.values()) {
      if (t.status !== 'running') continue;
      const run = t.run ? this.runs.get(t.run) : null;
      if (run?.paused) continue;
      t.elapsed += dt * this.speed;
      try { this.advance(t, run); } catch (err) {
        t.status = 'failed'; t.error = String(err.message || err);
      }
    }
  }

  advance(t, run) {
    if (t.step === 'wrf') {
      const sim = run.sim;
      const msPerHour = 60 + sim.cells() / 40;
      const target = Math.min(sim.config.duration_h + 1, Math.floor(t.elapsed / msPerHour) + 1);
      while (sim.outputs.domains[sim.config.domains[0].id].times.length < target) {
        sim.step(sim.outputs.domains[sim.config.domains[0].id].times.length);
      }
      t.progress = target / (sim.config.duration_h + 1);
      if (target >= sim.config.duration_h + 1) this.finish(t);
      return;
    }
    t.progress = Math.min(1, t.elapsed / STEP_MS[t.step]);
    if (t.progress < 1) return;
    if (t.step === 'real') { run.sim.geogrid(); run.sim.real(); }
    this.finish(t);
    if (t.step === 'post') this.onRunComplete(run.id);
  }

  finish(t) { t.status = 'done'; t.progress = 1; t.finished = Date.now(); }

  /** run_status (categorical) derived from the run's controls and task states. */
  status(runId) {
    const run = this.runs.get(runId);
    if (!run) return 'unknown';
    const own = run.tasks.map((id) => this.tasks.get(id));
    if (own.some((t) => t.status === 'failed')) return 'failed';
    if (run.cancelled) return 'cancelled';
    if (own.every((t) => t.status === 'done')) return 'completed';
    if (run.paused) return 'paused';
    const wrf = own.find((t) => t.step === 'wrf');
    if (wrf.status === 'running' || wrf.status === 'done') return 'running';
    const upstream = [...this.tasks.values()].filter((t) => t.workflow === wrf.workflow && !t.run);
    if (own.some((t) => t.status === 'running') || upstream.some((t) => t.status === 'running')) return 'preprocessing';
    return 'queued';
  }

  progress(runId) {
    const run = this.runs.get(runId);
    const own = run.tasks.map((id) => this.tasks.get(id));
    const w = { real: 0.1, wrf: 0.8, post: 0.1 };
    return own.reduce((s, t) => s + (w[t.step] || 0) * t.progress, 0);
  }

  /** tool_2 execute: selected_run + run_action -> run_status */
  control(runId, action) {
    const run = this.runs.get(runId);
    if (!run) throw new Error(`unknown run ${runId}`);
    if (!RUN_ACTIONS.includes(action)) throw new Error(`action must be one of ${RUN_ACTIONS.join(', ')}`);
    const st = this.status(runId);
    const own = run.tasks.map((id) => this.tasks.get(id));
    if (action === 'pause') {
      if (!['queued', 'preprocessing', 'running'].includes(st)) throw new Error(`cannot pause a ${st} run`);
      run.paused = true;
    } else if (action === 'resume') {
      if (st !== 'paused') throw new Error(`cannot resume a ${st} run`);
      run.paused = false;
    } else if (action === 'cancel') {
      if (['completed', 'cancelled'].includes(st)) throw new Error(`cannot cancel a ${st} run`);
      run.cancelled = true; run.paused = false;
      for (const t of own) if (t.status !== 'done') t.status = 'cancelled';
    } else if (action === 'restart') {
      if (['queued', 'preprocessing'].includes(st)) throw new Error(`cannot restart a ${st} run`);
      run.cancelled = false; run.paused = false;
      run.sim.reset();
      for (const t of own) Object.assign(t, { status: 'queued', progress: 0, started: null, finished: null, elapsed: 0, error: undefined });
    }
    return this.status(runId);
  }
}
