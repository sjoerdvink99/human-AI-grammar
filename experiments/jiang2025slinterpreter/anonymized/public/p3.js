// Process 3 — edit the graph, retrain, compare, loop.
//   (r5_1) + (r8_1)* + (r10_1) + (r11_1)* + (r12_1)
//   -> [tool_2 translate] -> (r21_1: artifact visual)          the whole graph beside its metrics
//   -> [human select]     -> (r22_1: selection graph)          a set of nodes
//   -> [tool_2 translate] -> (r23_1: artifact visual)          focused view of that sub-graph
//   -> [human specify]    -> (r24_1: instruction record) + (r25_1: evaluation language)
//   -> [tool_1 modify]    -> (r5_2)
//   -> [model_2 train]    -> (r9_2) -> [model_2 predict] -> (r10_2) + (r11_2)*
//   -> [tool_1 evaluate]  -> (r12_2)
//   -> [tool_2 translate] -> (r26_1: artifact visual)          r12_1 against r12_2
//   -> [human select]     -> back to the state of r5_1         "start another round"

import d3 from '/d3.js';
import { clear, drawGraph, el, fmt, legend, NODE_COLOR, postJSON } from '/shared.js';
import { evaluationTable } from '/p1.js';

const RELATIONS = ['provides', 'requires', 'related_to', 'written_in', 'runs_on'];

export function renderProcess3(root, app) {
  clear(root);
  const base = app.round1;
  if (!base) {
    root.append(el('div', { class: 'card' }, [el('div', { class: 'empty', text: 'Run process 1 first.' })]));
    return;
  }

  const state = {
    r22_1: new Set(), // selected nodes
    r24_1: { edits: [] }, // edit record
    r25_1: '', // rationale
    result: app.latestScenario, // the round produced by this process, if any
  };

  const fullHolder = el('div');
  const metricsHolder = el('div');
  const focusHolder = el('div');
  const editHolder = el('div');
  const resultHolder = el('div');
  const messageBox = el('div', { class: 'hint' });

  function renderR21() {
    // [tool_2 translate] r5_1 + r12_1 -> r21_1
    drawGraph(fullHolder, base.graph, {
      height: 520,
      width: 760,
      labels: false,
      charge: -90,
      distance: 34,
      highlight: state.r22_1,
      linkWidth: () => 0.6,
      onNodeClick: (node) => {
        if (state.r22_1.has(node.id)) state.r22_1.delete(node.id);
        else state.r22_1.add(node.id);
        renderR21();
        renderR23();
        renderEditor();
      },
    });
    clear(metricsHolder).append(evaluationTable(base.evaluation));
  }

  function renderR23() {
    // [tool_2 translate] r22_1 -> r23_1
    clear(focusHolder);
    if (state.r22_1.size === 0) {
      focusHolder.append(el('div', { class: 'empty', text: 'Click nodes in the graph to select them. The selection becomes the focused sub-graph and fills the edit form.' }));
      return;
    }
    const selected = new Set(state.r22_1);
    const neighbours = new Set(selected);
    for (const link of base.graph.links) {
      if (selected.has(link.source)) neighbours.add(link.target);
      if (selected.has(link.target)) neighbours.add(link.source);
    }
    const subgraph = {
      nodes: base.graph.nodes.filter((node) => neighbours.has(node.id)),
      links: base.graph.links.filter((link) => neighbours.has(link.source) && neighbours.has(link.target)),
    };
    focusHolder.append(
      el('p', {
        class: 'hint',
        text: `r22_1 — ${[...selected].join(', ')} · r23_1 shows them with their immediate neighbourhood (${subgraph.nodes.length} nodes, ${subgraph.links.length} links).`,
      }),
    );
    const holder = el('div');
    focusHolder.append(holder);
    drawGraph(holder, subgraph, {
      width: 860,
      height: 420,
      distance: 95,
      charge: -520,
      highlight: selected,
    });
  }

  function renderEditor() {
    // [human specify] -> r24_1 + r25_1
    clear(editHolder);
    const ids = base.graph.nodes.map((node) => node.id).sort();
    const preferred = [...state.r22_1];

    const source = selectFrom(ids, preferred[0]);
    const relation = selectFrom(RELATIONS, 'provides');
    const target = selectFrom(ids, preferred[1]);
    const op = selectFrom(['add_edge', 'remove_edge'], 'add_edge');

    const list = el('div');
    const redrawList = () => {
      clear(list);
      if (state.r24_1.edits.length === 0) {
        list.append(el('div', { class: 'empty', text: 'No edits yet.' }));
        return;
      }
      state.r24_1.edits.forEach((edit, index) => {
        list.append(
          el('div', { class: 'edit-row' }, [
            el('div', { text: `${edit.op}: ${edit.source} —${edit.relation}→ ${edit.target}` }),
            el('button', {
              class: 'chip',
              text: 'remove',
              onclick: () => {
                state.r24_1.edits.splice(index, 1);
                redrawList();
              },
            }),
          ]),
        );
      });
    };

    const rationale = el('textarea', {
      placeholder: 'Why should this edge change, and what do you expect it to do to the predictions?',
      oninput: (event) => {
        state.r25_1 = event.target.value;
      },
    });
    rationale.value = state.r25_1;

    const runButton = el('button', {
      class: 'action',
      text: 'Apply edits and retrain',
      onclick: async () => {
        if (state.r24_1.edits.length === 0) {
          clear(messageBox).append(el('span', { class: 'error', text: 'r24_1 needs at least one edit.' }));
          return;
        }
        if (state.r25_1.trim().length < 3) {
          clear(messageBox).append(el('span', { class: 'error', text: 'r25_1: write down the reason for the edit before retraining.' }));
          return;
        }
        runButton.disabled = true;
        clear(messageBox).append(el('span', { class: 'spinner', text: '[tool_1 modify] → [model_2 train] → [model_2 predict] → [tool_1 evaluate] …' }));
        try {
          const body = await postJSON('/api/process3/scenario', { r24_1: state.r24_1, r25_1: state.r25_1 });
          state.result = body.round;
          app.registerScenario(body.round, body.log);
          clear(messageBox).append(el('span', { class: 'ok', text: `round ${body.round.round} computed.` }));
          renderResult();
        } catch (error) {
          clear(messageBox).append(el('span', { class: 'error', text: error.message }));
        } finally {
          runButton.disabled = false;
        }
      },
    });

    editHolder.append(
      el('div', { class: 'edit-row' }, [
        el('div', {}, [el('label', { text: 'operation' }), op]),
        el('div', {}, [el('label', { text: 'source' }), source]),
        el('div', {}, [el('label', { text: 'relation' }), relation]),
        el('div', {}, [el('label', { text: 'target' }), target]),
        el('button', {
          class: 'action secondary',
          text: 'Add to r24_1',
          onclick: () => {
            state.r24_1.edits.push({
              op: op.value,
              source: source.value,
              relation: relation.value,
              target: target.value,
            });
            redrawList();
            clear(messageBox);
          },
        }),
      ]),
      el('p', { class: 'hint', text: "serves edges are the model's prediction target and cannot be edited." }),
      el('label', { text: 'r24_1 — edit record' }),
      list,
      el('label', { text: 'r25_1 — your reasoning (required)' }),
      rationale,
      el('div', { class: 'row', style: 'margin-top:10px;align-items:center' }, [runButton, messageBox]),
    );
    redrawList();
  }

  function renderResult() {
    clear(resultHolder);
    const result = state.result;
    if (!result) {
      resultHolder.append(el('div', { class: 'empty', text: 'Apply an edit to produce r5_2 and the metrics that follow from it.' }));
      return;
    }
    const comparison = el('div');
    resultHolder.append(
      el('p', {
        class: 'hint',
        text: `r5_2 (round ${result.round}): ${result.edits.map((edit) => `${edit.op} ${edit.source} —${edit.relation}→ ${edit.target} (${edit.effect})`).join('; ')} · rationale: ${result.rationale}`,
      }),
      el('div', { class: 'row' }, [
        el('div', { class: 'col' }, [el('label', { text: 'r12_2 — evaluation after the edit' }), evaluationTable(result.evaluation)]),
        el('div', { class: 'col' }, [el('label', { text: 'r26_1 — r12_1 against r12_2' }), comparison]),
      ]),
      el('div', { class: 'row', style: 'margin-top:12px;align-items:center;gap:10px' }, [
        el('button', {
          class: 'action secondary',
          text: 'Start another round from r5_1',
          onclick: async () => {
            await postJSON('/api/process3/revert');
            state.r22_1 = new Set();
            state.r24_1 = { edits: [] };
            state.r25_1 = '';
            state.result = null;
            renderR21();
            renderR23();
            renderEditor();
            renderResult();
          },
        }),
        el('span', { class: 'hint', text: 'Earlier rounds stay available in process 4 and in the round picker.' }),
      ]),
    );
    renderR26(comparison, base.evaluation, result.evaluation);
  }

  root.append(
    el('div', { class: 'steps' }, [
      el('div', { class: 'card' }, [
        el('h2', {}, [
          el('span', { text: 'Graph and current metrics' }),
          el('span', { class: 'grammar', text: '[tool_2 translate] -> (r21_1: artifact visual) -> [human select] -> (r22_1: selection graph)' }),
        ]),
        el('p', { class: 'hint', text: 'r5_1 with r12_1 beside it. Click nodes to build the selection r22_1.' }),
        legend(NODE_COLOR.domain(), NODE_COLOR),
        el('div', { class: 'row' }, [
          el('div', { class: 'col-wide' }, [fullHolder]),
          el('div', { class: 'col' }, [el('label', { text: 'r12_1' }), metricsHolder]),
        ]),
      ]),
      el('div', { class: 'card' }, [
        el('h3', {}, [
          el('span', { text: 'Focused sub-graph' }),
          el('span', { class: 'grammar', text: '[tool_2 translate] -> (r23_1: artifact visual)' }),
        ]),
        focusHolder,
      ]),
      el('div', { class: 'card' }, [
        el('h3', {}, [
          el('span', { text: 'Specify the change' }),
          el('span', { class: 'grammar', text: '[human specify] -> (r24_1: instruction record) + (r25_1: evaluation language) -> [tool_1 modify] -> (r5_2)' }),
        ]),
        editHolder,
      ]),
      el('div', { class: 'card' }, [
        el('h3', {}, [
          el('span', { text: 'Retrained round' }),
          el('span', { class: 'grammar', text: '[model_2 train] -> (r9_2) -> [model_2 predict] -> (r10_2) + (r11_2)* -> [tool_1 evaluate] -> (r12_2) -> [tool_2 translate] -> (r26_1)' }),
        ]),
        resultHolder,
      ]),
    ]),
  );

  renderR21();
  renderR23();
  renderEditor();
  renderResult();
}

function selectFrom(options, initial) {
  const node = el(
    'select',
    {},
    options.map((option) => el('option', { value: option, text: option })),
  );
  if (initial && options.includes(initial)) node.value = initial;
  return node;
}

/** [tool_2 translate] (r12_1 + r12_2) -> r26_1 */
function renderR26(holder, before, after) {
  clear(holder);
  const key = before.columns.find((column) => column.startsWith('hits_at_'));
  const metrics = ['auroc', 'auprc', key, 'mrr'];
  const data = [];
  for (const metric of metrics) {
    const b = before.rows[0][metric];
    const a = after.rows[0][metric];
    if (typeof b !== 'number' || typeof a !== 'number') continue;
    data.push({ metric, round: 'r12_1', value: b });
    data.push({ metric, round: 'r12_2', value: a });
  }
  const width = 420;
  const height = 190;
  const svg = d3
    .select(holder)
    .append('svg')
    .attr('viewBox', `0 0 ${width} ${height}`)
    .attr('width', '100%')
    .attr('height', height);
  const x0 = d3.scaleBand([...new Set(data.map((d) => d.metric))], [36, width - 8]).padding(0.25);
  const x1 = d3.scaleBand(['r12_1', 'r12_2'], [0, x0.bandwidth()]).padding(0.1);
  const y = d3.scaleLinear([0, Math.max(1, d3.max(data, (d) => d.value))], [height - 28, 10]);
  const colour = d3.scaleOrdinal(['r12_1', 'r12_2'], ['#9fb3cd', '#2f6fd0']);

  svg
    .append('g')
    .selectAll('rect')
    .data(data)
    .join('rect')
    .attr('x', (d) => x0(d.metric) + x1(d.round))
    .attr('y', (d) => y(d.value))
    .attr('width', x1.bandwidth())
    .attr('height', (d) => y(0) - y(d.value))
    .attr('fill', (d) => colour(d.round))
    .append('title')
    .text((d) => `${d.round} ${d.metric} ${fmt(d.value)}`);

  svg.append('g').attr('transform', `translate(0,${height - 28})`).call(d3.axisBottom(x0)).attr('font-size', 9);
  svg.append('g').attr('transform', 'translate(36,0)').call(d3.axisLeft(y).ticks(4)).attr('font-size', 9);

  const deltas = el('div', { class: 'hint' });
  for (const metric of metrics) {
    const b = before.rows[0][metric];
    const a = after.rows[0][metric];
    if (typeof b !== 'number' || typeof a !== 'number') continue;
    const delta = a - b;
    deltas.append(
      el('span', {
        style: `margin-right:10px;color:${delta > 0.0005 ? '#1f8a70' : delta < -0.0005 ? '#b2432f' : '#5d6673'}`,
        text: `${metric} ${delta >= 0 ? '+' : ''}${fmt(delta)}`,
      }),
    );
  }
  holder.append(deltas);
}
