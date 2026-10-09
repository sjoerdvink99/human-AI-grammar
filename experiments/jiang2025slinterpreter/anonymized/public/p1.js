// Process 1 — build and train.
//   (r1_1) + (r2_1) + (r3_1)* + (r4_1)*
//   -> [tool_1 compose] -> (r5_1) -> [tool_1 extract] -> (r6_1)* -> [model_1 translate] -> (r7_1)*
//   -> [tool_1 compose] -> (r8_1)* -> [model_2 train] -> (r9_1) -> [model_2 predict] -> (r10_1) + (r11_1)*
//   -> [tool_1 evaluate] -> (r12_1)
//
// This view is the control surface for the whole chain and the inspector for every
// representation it produces.

import d3 from '/d3.js';
import { clear, el, fmt, getJSON, legend, postJSON, NODE_COLOR, CATEGORY_COLOR } from '/shared.js';

export function renderProcess1(root, app) {
  clear(root);
  const round = app.round1;

  const runButton = el('button', {
    class: 'action',
    text: round ? 'Run the pipeline again' : 'Run the pipeline',
    onclick: async () => {
      runButton.disabled = true;
      runButton.textContent = 'running…';
      logBox.textContent = 'composing the graph, extracting code features, calling model_1…';
      try {
        const body = await postJSON('/api/process1/run');
        await app.reload(body.round);
      } catch (error) {
        clear(logBox).append(el('div', { class: 'error', text: `failed: ${error.message}` }));
      } finally {
        runButton.disabled = false;
        runButton.textContent = 'Run the pipeline again';
      }
    },
  });

  const logBox = el('div', { class: 'log' });
  if (app.log?.length) {
    clear(logBox);
    for (const entry of app.log) {
      logBox.append(el('div', {}, [el('b', { text: entry.step }), el('span', { text: ` ${entry.detail}` })]));
    }
  } else if (!round) {
    logBox.append(el('div', { class: 'empty', text: 'Nothing has been computed yet.' }));
  }

  root.append(
    el('div', { class: 'steps' }, [
      el('div', { class: 'card' }, [
        el('h2', {}, [
          el('span', { text: 'Inputs and pipeline' }),
          el('span', { class: 'grammar', text: '(r1_1 graph)+(r2_1 graph)+(r3_1 formal)*+(r4_1 language)*' }),
        ]),
        el('p', {
          class: 'hint',
          text:
            'r1_1 is the capability knowledge graph (libraries, capabilities, languages, runtimes). r2_1 is the usage graph of known library→task fits. r3_1 is one usage snippet per library. r4_1 is one prose description per task. Running the pipeline executes all seven transformations in order; a quarter of the serves edges is held out for the evaluation.',
        }),
        el('div', { class: 'row' }, [runButton]),
      ]),
      el('div', { class: 'card' }, [el('h3', { text: 'Transformation log' }), logBox]),
      inputsCard(app),
      graphCard(round),
      vectorsCard(app),
      trainingCard(round),
      predictionsCard(round),
      evaluationCard(round),
    ]),
  );
}

function inputsCard(app) {
  const body = el('div', { class: 'row' });
  const card = el('div', { class: 'card' }, [
    el('h3', {}, [
      el('span', { text: 'Input collections' }),
      el('span', { class: 'grammar', text: '(r3_1: artifact formal)* + (r4_1: artifact language)*' }),
    ]),
    body,
  ]);
  getJSON('/api/inputs')
    .then((inputs) => {
      clear(body);
      if (!inputs.r3_1) {
        body.append(el('div', { class: 'empty', text: 'Run the pipeline to load the inputs.' }));
        return;
      }
      const snippetBox = el('pre', {
        style: 'margin:0;font-size:11px;overflow:auto;max-height:200px;background:#f7f9fc;padding:8px;border-radius:6px',
        text: inputs.r3_1[0].snippet,
      });
      const picker = el(
        'select',
        {
          onchange: (event) => {
            snippetBox.textContent = inputs.r3_1[Number(event.target.value)].snippet;
          },
        },
        inputs.r3_1.map((entry, index) => el('option', { value: index, text: entry.id })),
      );
      const descriptions = el(
        'div',
        { class: 'scroll' },
        [
          el('table', {}, [
            el('thead', {}, [el('tr', {}, [el('th', { text: 'task (r4_1)' }), el('th', { text: 'category' }), el('th', { text: 'description' })])]),
            el(
              'tbody',
              {},
              inputs.r4_1.map((task) =>
                el('tr', {}, [
                  el('td', { text: task.id }),
                  el('td', { text: task.category }),
                  el('td', { style: 'white-space:normal;max-width:52ch', text: task.description }),
                ]),
              ),
            ),
          ]),
        ],
      );
      body.append(
        el('div', { class: 'col' }, [el('label', { text: 'library usage snippet (r3_1, formal)' }), picker, snippetBox]),
        el('div', { class: 'col-wide' }, [el('label', { text: 'task descriptions (r4_1, language)' }), descriptions]),
      );
    })
    .catch(() => {
      clear(body).append(el('div', { class: 'empty', text: 'Inputs unavailable.' }));
    });
  return card;
}

function graphCard(round) {
  const card = el('div', { class: 'card' }, [
    el('h3', {}, [
      el('span', { text: 'Composed graph' }),
      el('span', { class: 'grammar', text: '[tool_1 compose] -> (r5_1: artifact graph)' }),
    ]),
  ]);
  if (!round) {
    card.append(el('div', { class: 'empty', text: 'Not composed yet.' }));
    return card;
  }
  const summary = round.graphSummary;
  const list = el('dl', { class: 'kv' });
  list.append(
    el('dt', { text: 'nodes' }), el('dd', { text: String(summary.nodes) }),
    el('dt', { text: 'links' }), el('dd', { text: String(summary.links) }),
    el('dt', { text: 'held-out serves edges' }), el('dd', { text: String(summary.heldOut) }),
  );
  for (const [type, count] of Object.entries(summary.byType)) {
    list.append(el('dt', { text: `nodes · ${type}` }), el('dd', { text: String(count) }));
  }
  for (const [relation, count] of Object.entries(summary.byRelation)) {
    list.append(el('dt', { text: `links · ${relation}` }), el('dd', { text: String(count) }));
  }
  card.append(el('div', { class: 'row' }, [el('div', { class: 'col' }, [list]), el('div', { class: 'col-wide' }, [legend(NODE_COLOR.domain(), NODE_COLOR), el('p', { class: 'hint', text: 'The full node-link view of r5 lives in process 3, where it can be edited.' })])]));
  return card;
}

function vectorsCard(app) {
  const body = el('div', { class: 'row' });
  const card = el('div', { class: 'card' }, [
    el('h3', {}, [
      el('span', { text: 'Extracted and translated vectors' }),
      el('span', { class: 'grammar', text: '[tool_1 extract] -> (r6_1)*   [model_1 translate] -> (r7_1)*   [tool_1 compose] -> (r8_1)*' }),
    ]),
    el('p', {
      class: 'hint',
      text: 'r6_1 comes from deterministic static analysis of each snippet. r7_1 is the generative model rating each task description on twelve fixed axes; the reply is validated and clamped to [0,1] before it is used. r8_1 concatenates a node-type one-hot, r6_1, r7_1 and node degree.',
    }),
    body,
  ]);
  getJSON('/api/inputs')
    .then((inputs) => {
      clear(body);
      if (!inputs.r6_1) {
        body.append(el('div', { class: 'empty', text: 'Run the pipeline first.' }));
        return;
      }
      body.append(
        el('div', { class: 'col' }, [
          el('label', { text: 'r6_1 — code descriptors' }),
          vectorPicker(inputs.r6_1, app.featureNames?.code ?? []),
        ]),
        el('div', { class: 'col' }, [
          el('label', { text: 'r7_1 — semantic ratings from model_1' }),
          vectorPicker(inputs.r7_1, app.featureNames?.semantic ?? []),
        ]),
        el('div', { class: 'col' }, [
          el('label', { text: 'r8_1 — node features' }),
          el('div', { class: 'empty', text: `${inputs.r8_1.count} vectors of ${inputs.r8_1.sample[0].vector.length} components` }),
        ]),
      );
    })
    .catch(() => clear(body).append(el('div', { class: 'empty', text: 'Vectors unavailable.' })));
  return card;
}

function vectorPicker(entries, names) {
  const bars = el('div', { class: 'vector-bars' });
  const draw = (index) => {
    clear(bars);
    entries[index].vector.forEach((value, i) => {
      bars.append(
        el('div', { class: 'bar-row' }, [
          el('span', { text: names[i] ?? `d${i}` }),
          el('div', { class: 'track' }, [el('div', { class: 'bar', style: `width:${Math.max(1, value * 100)}%` })]),
          el('span', { class: 'num', text: fmt(value, 2) }),
        ]),
      );
    });
  };
  const picker = el(
    'select',
    { onchange: (event) => draw(Number(event.target.value)) },
    entries.map((entry, index) => el('option', { value: index, text: entry.id })),
  );
  draw(0);
  return el('div', {}, [picker, bars]);
}

function trainingCard(round) {
  const card = el('div', { class: 'card' }, [
    el('h3', {}, [
      el('span', { text: 'Trained model' }),
      el('span', { class: 'grammar', text: '[model_2 train] -> (r9_1: artifact numeric)' }),
    ]),
  ]);
  if (!round) {
    card.append(el('div', { class: 'empty', text: 'Not trained yet.' }));
    return card;
  }
  const holder = el('div', { style: 'max-width:420px' });
  card.append(
    el('p', {
      class: 'hint',
      text: `A graph neural network: features are propagated twice over the normalised adjacency of r5, projected through one tanh layer of ${round.weights.dims.embed} dimensions, and scored with a DistMult decoder for the serves relation. Final loss ${fmt(round.weights.loss, 4)} after ${round.weights.epochs} epochs.`,
    }),
    holder,
  );
  const width = 420;
  const height = 120;
  const svg = d3.select(holder).append('svg').attr('viewBox', `0 0 ${width} ${height}`).attr('width', '100%');
  const data = round.weights.history;
  const x = d3.scaleLinear([0, d3.max(data, (d) => d.epoch)], [34, width - 6]);
  const y = d3.scaleLinear([0, d3.max(data, (d) => d.loss)], [height - 18, 6]);
  svg.append('path')
    .attr('fill', 'none')
    .attr('stroke', '#2f6fd0')
    .attr('stroke-width', 1.6)
    .attr('d', d3.line().x((d) => x(d.epoch)).y((d) => y(d.loss))(data));
  svg.append('g').attr('transform', `translate(0,${height - 18})`).call(d3.axisBottom(x).ticks(4)).attr('font-size', 9);
  svg.append('g').attr('transform', 'translate(34,0)').call(d3.axisLeft(y).ticks(3)).attr('font-size', 9);
  svg.append('text').attr('x', 36).attr('y', 14).attr('font-size', 10).attr('fill', '#5d6673').text('training loss');
  return card;
}

function predictionsCard(round) {
  const card = el('div', { class: 'card' }, [
    el('h3', {}, [
      el('span', { text: 'Predictions and explanations' }),
      el('span', { class: 'grammar', text: '[model_2 predict] -> (r10_1: artifact tabular) + (r11_1: artifact graph)*' }),
    ]),
  ]);
  if (!round) {
    card.append(el('div', { class: 'empty', text: 'Nothing predicted yet.' }));
    return card;
  }
  const candidates = round.predictions.rows.filter((row) => !row.known).slice(0, 25);
  card.append(
    el('p', {
      class: 'hint',
      text: `${round.predictions.rows.length} library × task pairs scored, ${round.explanations.length} explanation subgraphs built. The 25 highest-scoring pairs that are not training edges are below; ✓ marks a held-out true fit. Process 2 explores the whole table.`,
    }),
    el('div', { class: 'scroll' }, [
      el('table', {}, [
        el('thead', {}, [
          el('tr', {}, [
            el('th', { text: 'library' }),
            el('th', { text: 'task' }),
            el('th', { text: 'category' }),
            el('th', { class: 'num', text: 'score' }),
          ]),
        ]),
        el(
          'tbody',
          {},
          candidates.map((row) =>
            el('tr', { class: row.heldOut ? 'held-out' : '' }, [
              el('td', { text: row.library }),
              el('td', { text: row.task }),
              el('td', { text: row.category, style: `color:${CATEGORY_COLOR(row.category)}` }),
              el('td', { class: 'num', text: fmt(row.score) }),
            ]),
          ),
        ),
      ]),
    ]),
  );
  return card;
}

export function evaluationTable(evaluation) {
  const key = evaluation.columns.find((c) => c.startsWith('hits_at_'));
  return el('table', {}, [
    el('thead', {}, [
      el('tr', {}, [
        el('th', { text: 'group' }),
        el('th', { class: 'num', text: 'held out' }),
        el('th', { class: 'num', text: 'candidates' }),
        el('th', { class: 'num', text: 'AUROC' }),
        el('th', { class: 'num', text: 'AUPRC' }),
        el('th', { class: 'num', text: key.replace('_', '@').replace('_at@', '@') }),
        el('th', { class: 'num', text: 'MRR' }),
      ]),
    ]),
    el(
      'tbody',
      {},
      evaluation.rows.map((row) =>
        el('tr', {}, [
          el('td', { text: row.group, style: row.group === 'overall' ? 'font-weight:600' : `color:${CATEGORY_COLOR(row.group)}` }),
          el('td', { class: 'num', text: String(row.heldOut) }),
          el('td', { class: 'num', text: String(row.candidates) }),
          el('td', { class: 'num', text: fmt(row.auroc) }),
          el('td', { class: 'num', text: fmt(row.auprc) }),
          el('td', { class: 'num', text: fmt(row[key]) }),
          el('td', { class: 'num', text: fmt(row.mrr) }),
        ]),
      ),
    ),
  ]);
}

function evaluationCard(round) {
  const card = el('div', { class: 'card' }, [
    el('h3', {}, [
      el('span', { text: 'Evaluation' }),
      el('span', { class: 'grammar', text: '[tool_1 evaluate] -> (r12_1: evaluation tabular)' }),
    ]),
  ]);
  if (!round) {
    card.append(el('div', { class: 'empty', text: 'Nothing evaluated yet.' }));
    return card;
  }
  card.append(
    el('p', {
      class: 'hint',
      text: 'The held-out serves edges are the positives; every other non-training pair is a negative. Ranking metrics are computed per task over its non-training candidates.',
    }),
    evaluationTable(round.evaluation),
  );
  return card;
}
