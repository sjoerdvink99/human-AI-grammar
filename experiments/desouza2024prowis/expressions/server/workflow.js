// tool_1 translate: simulation_config -> workflow (a DAG of WRF processing steps)

export const SHARED_STEPS = ['geogrid', 'ungrib', 'metgrid'];
export const MEMBER_STEPS = ['real', 'wrf', 'post'];

let wfCounter = 0;

/**
 * @param {object} config    experiment or branch config
 * @param {string[]} runIds  runs that this workflow produces
 */
export function translateWorkflow(config, runIds) {
  const id = `wf${++wfCounter}`;
  const nodes = [], edges = [];
  let prev = null;
  for (const step of SHARED_STEPS) {
    const nid = `${id}:${step}`;
    nodes.push({ id: nid, step, run: null });
    if (prev) edges.push({ source: prev, target: nid });
    prev = nid;
  }
  const lastShared = prev;
  for (const run of runIds) {
    let p = lastShared;
    for (const step of MEMBER_STEPS) {
      const nid = `${id}:${run}:${step}`;
      nodes.push({ id: nid, step, run });
      edges.push({ source: p, target: nid });
      p = nid;
    }
  }
  return { id, config_id: config.id, nodes, edges };
}
