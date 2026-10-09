// Process 4 — scenario explorer, over the predictions of an edited graph.
//   (r10_2) + (r11_2)* + (r8_1)*
//   -> [tool_2 translate] -> (r27_1: artifact visual)              library × task score heat-map
//   -> [human select]     -> (r28_1: selection categorical)*       several cells at once
//   -> [tool_2 select]    -> (r29_1: artifact graph)* + (r30_1: artifact visual)

import d3 from '/d3.js';
import { clear, drawGraph, el, fmt, pca2, SCORE_SCALE } from '/shared.js';

export function renderProcess4(root, app) {
  clear(root);
  const round = app.latestScenario;
  if (!round) {
    root.append(
      el('div', { class: 'card' }, [
        el('div', {
          class: 'empty',
          text: 'This process reads r10_2 and r11_2, the predictions of an edited graph. Produce one in process 3 first.',
        }),
      ]),
    );
    return;
  }

  const state = { r28_1: [] }; // a collection of selected cells
  const heatHolder = el('div');
  const selectionHolder = el('div');
  const smallMultiples = el('div', { class: 'small-multiples' });

  const order = layoutOrder(round, app.features);

  function renderR27() {
    // [tool_2 translate] r10_2 + r8_1 -> r27_1
    clear(heatHolder);
    const cell = 18;
    const left = 170;
    const top = 210;
    const width = left + cell * order.tasks.length + 12;
    const height = top + cell * order.libraries.length + 12;
    const svg = d3
      .select(heatHolder)
      .append('svg')
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('width', '100%')
      .attr('height', height)
      .attr('preserveAspectRatio', 'xMinYMin meet');

    const x = d3.scaleBand(order.tasks, [left, left + cell * order.tasks.length]);
    const y = d3.scaleBand(order.libraries, [top, top + cell * order.libraries.length]);

    const byKey = new Map(round.predictions.rows.map((row) => [`${row.library}|${row.task}`, row]));
    const cells = [];
    for (const library of order.libraries) {
      for (const task of order.tasks) {
        const row = byKey.get(`${library}|${task}`);
        if (row) cells.push(row);
      }
    }

    svg
      .append('g')
      .selectAll('rect')
      .data(cells)
      .join('rect')
      .attr('x', (d) => x(d.task))
      .attr('y', (d) => y(d.library))
      .attr('width', x.bandwidth() - 1)
      .attr('height', y.bandwidth() - 1)
      .attr('fill', (d) => (d.known ? '#dfe4ec' : SCORE_SCALE(d.score)))
      .attr('stroke', (d) =>
        state.r28_1.some((item) => item.library === d.library && item.task === d.task) ? '#111' : d.heldOut ? '#1f8a70' : 'none',
      )
      .attr('stroke-width', (d) =>
        state.r28_1.some((item) => item.library === d.library && item.task === d.task) ? 2 : d.heldOut ? 1.5 : 0,
      )
      .style('cursor', 'pointer')
      .on('click', (event, d) => toggleCell(d))
      .append('title')
      .text((d) => `${d.library} × ${d.task}\nscore ${fmt(d.score)}${d.known ? '\ntraining edge' : d.heldOut ? '\nheld-out true fit' : ''}`);

    svg
      .append('g')
      .selectAll('text')
      .data(order.libraries)
      .join('text')
      .attr('x', left - 6)
      .attr('y', (d) => y(d) + cell / 2 + 3)
      .attr('text-anchor', 'end')
      .attr('font-size', 9)
      .text((d) => d);

    svg
      .append('g')
      .selectAll('text')
      .data(order.tasks)
      .join('text')
      .attr('transform', (d) => `translate(${x(d) + cell / 2 + 3},${top - 8}) rotate(-55)`)
      .attr('font-size', 9)
      .text((d) => d);

    const scaleGroup = svg.append('g').attr('transform', 'translate(0,8)');
    for (let i = 0; i <= 20; i += 1) {
      scaleGroup
        .append('rect')
        .attr('x', i * 7)
        .attr('width', 7)
        .attr('height', 8)
        .attr('fill', SCORE_SCALE(i / 20));
    }
    scaleGroup.append('text').attr('x', 0).attr('y', 20).attr('font-size', 9).attr('fill', '#5d6673').text('score 0');
    scaleGroup.append('text').attr('x', 148).attr('y', 20).attr('font-size', 9).attr('fill', '#5d6673').text('1');
    scaleGroup.append('text').attr('x', 190).attr('y', 20).attr('font-size', 9).attr('fill', '#5d6673').text('grey = training edge, green outline = held-out true fit');
  }

  function toggleCell(row) {
    const index = state.r28_1.findIndex((item) => item.library === row.library && item.task === row.task);
    if (index >= 0) state.r28_1.splice(index, 1);
    else state.r28_1.push({ library: row.library, task: row.task, score: row.score });
    renderR27();
    renderR29();
  }

  function renderR29() {
    // [tool_2 select] r28_1 -> r29_1* + r30_1
    clear(selectionHolder);
    clear(smallMultiples);
    if (state.r28_1.length === 0) {
      selectionHolder.append(el('div', { class: 'empty', text: 'Click cells in the heat-map. Several can be selected at once; their explanation subgraphs appear side by side.' }));
      return;
    }
    selectionHolder.append(
      el('div', { class: 'chips' }, [
        ...state.r28_1.map((item) =>
          el('button', {
            class: 'chip on',
            text: `${item.library} × ${item.task} (${fmt(item.score, 2)}) ✕`,
            onclick: () => toggleCell(item),
          }),
        ),
        el('button', {
          class: 'chip',
          text: 'clear all',
          onclick: () => {
            state.r28_1 = [];
            renderR27();
            renderR29();
          },
        }),
      ]),
    );
    for (const item of state.r28_1) {
      const explanation = round.explanations.find(
        (entry) => entry.library === item.library && entry.task === item.task,
      );
      const panel = el('div', { class: 'panel' }, [
        el('h4', { text: `${item.library} × ${item.task}` }),
        el('p', { text: `score ${fmt(item.score)}` }),
      ]);
      smallMultiples.append(panel);
      if (!explanation) {
        panel.append(el('div', { class: 'empty', text: 'No explanation subgraph for this pair.' }));
        continue;
      }
      const holder = el('div');
      panel.append(holder);
      drawGraph(holder, explanation, {
        width: 260,
        height: 200,
        highlight: new Set([item.library, item.task]),
        distance: 70,
        charge: -300,
      });
    }
  }

  root.append(
    el('div', { class: 'steps' }, [
      el('div', { class: 'card' }, [
        el('h2', {}, [
          el('span', { text: `Scenario heat-map · round ${round.round}` }),
          el('span', { class: 'grammar', text: '[tool_2 translate] -> (r27_1: artifact visual) -> [human select] -> (r28_1: selection categorical)*' }),
        ]),
        el('p', {
          class: 'hint',
          text: `Every library × task score of r10_2. Rows and columns are ordered by the first principal component of the node features r8_1, so similar libraries and similar tasks sit together. Edits in this round: ${round.edits.map((edit) => `${edit.op} ${edit.source} —${edit.relation}→ ${edit.target}`).join('; ')}`,
        }),
        heatHolder,
      ]),
      el('div', { class: 'card' }, [
        el('h3', {}, [
          el('span', { text: 'Selected pairs' }),
          el('span', { class: 'grammar', text: '[tool_2 select] -> (r29_1: artifact graph)* + (r30_1: artifact visual)' }),
        ]),
        selectionHolder,
        smallMultiples,
      ]),
    ]),
  );

  renderR27();
  renderR29();
}

/** Orders libraries and tasks by their first principal component of r8_1. */
function layoutOrder(round, features) {
  const byType = (type) => (features ?? []).filter((entry) => entry.type === type);
  const place = (entries) => {
    if (entries.length === 0) return [];
    const coordinates = pca2(entries.map((entry) => entry.vector));
    return entries
      .map((entry, index) => ({ id: entry.id, key: coordinates[index]?.[0] ?? 0 }))
      .sort((a, b) => a.key - b.key)
      .map((item) => item.id);
  };
  const present = new Set(round.predictions.rows.map((row) => row.library));
  const tasksPresent = new Set(round.predictions.rows.map((row) => row.task));
  return {
    libraries: place(byType('library')).filter((id) => present.has(id)),
    tasks: place(byType('task')).filter((id) => tasksPresent.has(id)),
  };
}
