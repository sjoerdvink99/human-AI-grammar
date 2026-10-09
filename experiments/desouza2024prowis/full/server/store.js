// Persistent application state: runs (config, workflow, tasks, status) and ensembles.
// runs_graph is derived from it: nodes = runs, edges = parent → child derivations.
import fs from 'node:fs';
import path from 'node:path';

export class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'state.json');
    this.state = { runs: {}, ensembles: {}, counter: 0 };
    fs.mkdirSync(dataDir, { recursive: true });
    if (fs.existsSync(this.file)) this.state = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    this._timer = null;
  }
  save() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.saveNow(), 200);
  }
  saveNow() {
    clearTimeout(this._timer);
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.state, null, 1));
    fs.renameSync(this.file + '.tmp', this.file);
  }
  nextRunId() { this.state.counter += 1; return `run${String(this.state.counter).padStart(3, '0')}`; }
  // [tool_1 compose] add a run to runs_graph (process 1); with parentId this records the
  // parent→child edge ([tool_1 modify] runs_graph_1 → runs_graph_2, process 4).
  addRun(config, workflow) {
    this.state.runs[config.id] = { config, workflow, tasks: [], status: 'queued', progress: { hour: -1, of: config.settings.duration }, error: null, attempts: 0 };
    this.save();
    return this.state.runs[config.id];
  }
  run(id) { return this.state.runs[id]; }
  runs() { return Object.values(this.state.runs); }
  runsGraph() {
    const nodes = this.runs().map((r) => ({
      id: r.config.id, name: r.config.name, parentId: r.config.parentId, status: r.status,
      progress: r.progress, created: r.config.created, settings: r.config.settings, error: r.error,
      domains: r.config.domains.map((d) => d.id),
    }));
    const edges = nodes.filter((n) => n.parentId).map((n) => ({ from: n.parentId, to: n.id }));
    return { nodes, edges };
  }
}
