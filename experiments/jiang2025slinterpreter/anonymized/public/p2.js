// Process 2 — explore the predictions of round 1.
//   (r10_1) + (r11_1)* + (r8_1)*
//   -> [tool_2 translate] -> (r13_1: artifact visual)
//   -> [human select]     -> (r14_1: selection categorical)        a task category
//   -> [tool_2 select]    -> (r15_1: artifact visual)              tasks in that category
//   -> [human select]     -> (r16_1: selection categorical)        one task
//   -> [tool_2 select]    -> (r17_1: artifact tabular)             ranked libraries for it
//   -> [human select]     -> (r18_1: selection categorical)        one library
//   -> [tool_2 translate] -> (r19_1: artifact graph)* + (r20_1: artifact visual)

import d3 from '/d3.js';
import { CATEGORY_COLOR, clear, drawGraph, el, fmt, legend, pca2, SCORE_SCALE } from '/shared.js';

export function renderProcess2(root, app) {
  clear(root);
  const round = app.round1;
  if (!round) {
    root.append(el('div', { class: 'card' }, [el('div', { class: 'empty', text: 'Run process 1 first.' })]));
    return;
  }

  // Selection state of this process, named after the design.
  const state = { r14_1: null, r16_1: null, r18_1: null };

  const mapHolder = el('div');
  const barsHolder = el('div');
  const tableHolder = el('div');
  const explanationHolder = el('div');

  const data = buildData(round, app.features);

  function renderR13() {
    // [tool_2 translate] (r10_1 + r11_1 + r8_1) -> r13_1
    clear(mapHolder);
    const width = 560;
    const height = 320;
    const svg = d3
      .select(mapHolder)
      .append('svg')
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('width', '100%')
      .attr('height', height);
    const x = d3.scaleLinear(d3.extent(data.points, (p) => p.x), [26, width - 12]);
    const y = d3.scaleLinear(d3.extent(data.points, (p) => p.y), [height - 24, 14]);
    const r = d3.scaleSqrt(d3.extent(data.points, (p) => p.topScore), [5, 15]);

    svg
      .append('g')
      .selectAll('circle')
      .data(data.points)
      .join('circle')
      .attr('cx', (p) => x(p.x))
      .attr('cy', (p) => y(p.y))
      .attr('r', (p) => r(p.topScore))
      .attr('fill', (p) => CATEGORY_COLOR(p.category))
      .attr('fill-opacity', (p) => (!state.r14_1 || p.category === state.r14_1 ? 0.85 : 0.15))
      .attr('stroke', (p) => (p.id === state.r16_1 ? '#111' : '#fff'))
      .attr('stroke-width', (p) => (p.id === state.r16_1 ? 2.5 : 1))
      .style('cursor', 'pointer')
      .on('click', (event, p) => selectCategory(p.category))
      .append('title')
      .text((p) => `${p.id}\ncategory ${p.category}\nbest candidate score ${fmt(p.topScore)}`);

    svg
      .append('text')
      .attr('x', 26)
      .attr('y', height - 6)
      .attr('font-size', 10)
      .attr('fill', '#5d6673')
      .text('first two principal components of the task node features r8_1 · radius = best candidate score');
  }

  function renderR15() {
    // [tool_2 select] r14_1 -> r15_1
    clear(barsHolder);
    if (!state.r14_1) {
      barsHolder.append(el('div', { class: 'empty', text: 'Pick a category in the map or the chips above.' }));
      return;
    }
    const rows = data.points
      .filter((p) => p.category === state.r14_1)
      .sort((a, b) => b.topScore - a.topScore);
    const height = 24 * rows.length + 28;
    const width = 420;
    const svg = d3
      .select(barsHolder)
      .append('svg')
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('width', '100%')
      .attr('height', height);
    const x = d3.scaleLinear([0, 1], [170, width - 40]);
    const y = d3.scaleBand(rows.map((p) => p.id), [6, height - 22]).padding(0.25);

    const group = svg
      .append('g')
      .selectAll('g')
      .data(rows)
      .join('g')
      .style('cursor', 'pointer')
      .on('click', (event, p) => selectTask(p.id));
    group
      .append('rect')
      .attr('x', x(0))
      .attr('y', (p) => y(p.id))
      .attr('height', y.bandwidth())
      .attr('width', (p) => x(p.topScore) - x(0))
      .attr('fill', (p) => (p.id === state.r16_1 ? '#1b1f26' : CATEGORY_COLOR(p.category)));
    group
      .append('text')
      .attr('x', 166)
      .attr('y', (p) => y(p.id) + y.bandwidth() / 2 + 3)
      .attr('text-anchor', 'end')
      .attr('font-size', 10)
      .attr('font-weight', (p) => (p.id === state.r16_1 ? 600 : 400))
      .text((p) => p.id);
    group
      .append('text')
      .attr('x', (p) => x(p.topScore) + 4)
      .attr('y', (p) => y(p.id) + y.bandwidth() / 2 + 3)
      .attr('font-size', 10)
      .attr('fill', '#5d6673')
      .text((p) => fmt(p.topScore, 2));
    svg
      .append('text')
      .attr('x', 170)
      .attr('y', height - 6)
      .attr('font-size', 10)
      .attr('fill', '#5d6673')
      .text('best candidate score per task');
  }

  function renderR17() {
    // [tool_2 select] r16_1 -> r17_1
    clear(tableHolder);
    if (!state.r16_1) {
      tableHolder.append(el('div', { class: 'empty', text: 'Pick a task in the bar chart.' }));
      return;
    }
    const rows = round.predictions.rows
      .filter((row) => row.task === state.r16_1)
      .sort((a, b) => b.score - a.score);
    tableHolder.append(
      el('div', { class: 'scroll' }, [
        el('table', {}, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'library' }),
              el('th', { class: 'num', text: 'score' }),
              el('th', { class: 'num', text: 'rank' }),
              el('th', { text: 'status' }),
            ]),
          ]),
          el(
            'tbody',
            {},
            rows.map((row) =>
              el(
                'tr',
                {
                  class: `selectable${row.library === state.r18_1 ? ' selected' : ''}`,
                  onclick: () => selectLibrary(row.library),
                },
                [
                  el('td', { text: row.library }),
                  el('td', { class: 'num', text: fmt(row.score) }),
                  el('td', { class: 'num', text: String(row.rank) }),
                  el('td', {
                    text: row.known ? 'training edge' : row.heldOut ? 'held out ✓' : 'candidate',
                    style: row.heldOut ? 'color:#1f8a70' : row.known ? 'color:#5d6673' : '',
                  }),
                ],
              ),
            ),
          ),
        ]),
      ]),
    );
  }

  function renderR19() {
    // [tool_2 translate] r18_1 -> r19_1* + r20_1
    clear(explanationHolder);
    if (!state.r18_1) {
      explanationHolder.append(el('div', { class: 'empty', text: 'Pick a library row to see why the model scored it that way.' }));
      return;
    }
    const explanation = round.explanations.find(
      (item) => item.library === state.r18_1 && item.task === state.r16_1,
    );
    if (!explanation) {
      explanationHolder.append(
        el('div', { class: 'empty', text: 'No explanation subgraph was built for this pair (only the leading candidates and the held-out pairs get one).' }),
      );
      return;
    }
    const row = round.predictions.rows.find((r) => r.library === state.r18_1 && r.task === state.r16_1);
    const paths = el(
      'ol',
      { class: 'path-list' },
      explanation.paths.map((path) =>
        el('li', {}, [
          el('code', { text: path.nodes.join(' → ') }),
          el('span', { text: `  ${path.kind}, weight ${fmt(path.weight)}` }),
        ]),
      ),
    );
    const graphHolder = el('div');
    explanationHolder.append(
      el('div', { class: 'row' }, [
        el('div', { class: 'col' }, [
          el('p', { class: 'hint', text: `${explanation.library} → ${explanation.task}, score ${fmt(row?.score)}` }),
          el('label', { text: 'r19_1 — contributing paths' }),
          paths,
        ]),
        el('div', { class: 'col-wide' }, [el('label', { text: 'r20_1 — explanation subgraph' }), graphHolder]),
      ]),
    );
    drawGraph(graphHolder, explanation, {
      width: 560,
      height: 340,
      distance: 105,
      charge: -600,
      highlight: new Set([explanation.library, explanation.task]),
    });
  }

  function selectCategory(category) {
    state.r14_1 = category;
    state.r16_1 = null;
    state.r18_1 = null;
    chips.querySelectorAll('.chip').forEach((chip) => chip.classList.toggle('on', chip.textContent === category));
    renderR13();
    renderR15();
    renderR17();
    renderR19();
  }

  function selectTask(task) {
    state.r16_1 = task;
    state.r18_1 = null;
    renderR13();
    renderR15();
    renderR17();
    renderR19();
  }

  function selectLibrary(library) {
    state.r18_1 = library;
    renderR17();
    renderR19();
  }

  const chips = el(
    'div',
    { class: 'chips' },
    data.categories.map((category) =>
      el('button', { class: 'chip', text: category, onclick: () => selectCategory(category) }),
    ),
  );

  root.append(
    el('div', { class: 'steps' }, [
      el('div', { class: 'card' }, [
        el('h2', {}, [
          el('span', { text: 'Task map' }),
          el('span', { class: 'grammar', text: '[tool_2 translate] -> (r13_1: artifact visual) -> [human select] -> (r14_1: selection categorical)' }),
        ]),
        el('p', { class: 'hint', text: 'Every task placed by its node features r8_1, coloured by category and sized by its best candidate score. Click a point or a chip to choose a category.' }),
        chips,
        legend(data.categories, CATEGORY_COLOR),
        mapHolder,
      ]),
      el('div', { class: 'card' }, [
        el('h3', {}, [
          el('span', { text: 'Tasks in the chosen category' }),
          el('span', { class: 'grammar', text: '[tool_2 select] -> (r15_1: artifact visual) -> [human select] -> (r16_1: selection categorical)' }),
        ]),
        barsHolder,
      ]),
      el('div', { class: 'card' }, [
        el('h3', {}, [
          el('span', { text: 'Ranked libraries for the chosen task' }),
          el('span', { class: 'grammar', text: '[tool_2 select] -> (r17_1: artifact tabular) -> [human select] -> (r18_1: selection categorical)' }),
        ]),
        tableHolder,
      ]),
      el('div', { class: 'card' }, [
        el('h3', {}, [
          el('span', { text: 'Why this pair' }),
          el('span', { class: 'grammar', text: '[tool_2 translate] -> (r19_1: artifact graph)* + (r20_1: artifact visual)' }),
        ]),
        explanationHolder,
      ]),
    ]),
  );

  renderR13();
  renderR15();
  renderR17();
  renderR19();
}

/** Positions tasks from r8_1 and finds each task's best candidate score in r10. */
export function buildData(round, features) {
  const taskFeatures = (features ?? []).filter((entry) => entry.type === 'task');
  const coordinates = pca2(taskFeatures.map((entry) => entry.vector));
  const best = new Map();
  for (const row of round.predictions.rows) {
    if (row.known) continue;
    const current = best.get(row.task);
    if (!current || row.score > current) best.set(row.task, row.score);
  }
  const categories = new Map(
    round.graph.nodes.filter((node) => node.type === 'task').map((node) => [node.id, node.category]),
  );
  const points = taskFeatures.map((entry, index) => ({
    id: entry.id,
    category: categories.get(entry.id) ?? 'unknown',
    x: coordinates[index]?.[0] ?? 0,
    y: coordinates[index]?.[1] ?? 0,
    topScore: best.get(entry.id) ?? 0,
  }));
  return { points, categories: [...new Set(points.map((p) => p.category))].sort(), scoreScale: SCORE_SCALE };
}
