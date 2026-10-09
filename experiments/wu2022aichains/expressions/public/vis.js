// Process 7: Vega-Lite spec + constraints → description → relevant constraints → validation → revised spec.
import { $, el, api, withBusy, toast } from './common.js';

const SAMPLE_SPEC = {
  $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
  data: { values: [
    { fruit: 'Apples', sales: 28 }, { fruit: 'Bananas', sales: 55 }, { fruit: 'Cherries', sales: 43 },
    { fruit: 'Dates', sales: 91 }, { fruit: 'Elderberries', sales: 81 }, { fruit: 'Figs', sales: 53 },
  ] },
  mark: 'bar',
  encoding: {
    x: { field: 'fruit', type: 'nominal' },
    y: { field: 'sales', type: 'quantitative', scale: { domain: [25, 100] } },
    color: { field: 'sales', type: 'nominal' },
  },
};

const SAMPLE_CONSTRAINTS = [
  'Bar charts should have a quantitative axis that starts at zero.',
  'Do not encode a quantitative field with a nominal color scale.',
  'Every chart should have a descriptive title.',
  'Axis labels should be readable and not overlap.',
  'Avoid redundant encodings that do not add information.',
  'Line charts should use a temporal or ordinal x-axis.',
  'Pie charts should have no more than 5 slices.',
  'Sort bars by value when categories have no natural order.',
];

const state = { spec1: null, description: '', relevant: [], validation: '', spec2: null };

function readSpec() {
  try {
    const spec = JSON.parse($('vl-spec').value);
    $('spec-status').textContent = 'valid JSON';
    return spec;
  } catch (e) {
    $('spec-status').textContent = 'invalid JSON';
    throw new Error(`Spec is not valid JSON: ${e.message}`);
  }
}
const constraints = () => $('vl-constraints').value.split('\n').map((s) => s.trim()).filter(Boolean);

async function draw(target, spec) {
  const node = $(target);
  node.innerHTML = '';
  if (!spec) return;
  if (typeof window.vegaEmbed !== 'function') {
    node.append(el('pre', { class: 'code out' }, JSON.stringify(spec, null, 2)));
    return;
  }
  try {
    await window.vegaEmbed(node, spec, { actions: false });
  } catch (e) {
    node.append(el('p', { class: 'out evaluation' }, `Render error: ${e.message}`));
  }
}

function render() {
  $('vl-description').textContent = state.description;
  $('vl-relevant').innerHTML = '';
  state.relevant.forEach((c) => $('vl-relevant').append(el('li', {}, c)));
  if (state.description && !state.relevant.length) $('vl-relevant').append(el('li', {}, '(none apply)'));
  $('vl-validation').textContent = state.validation;
  $('vl-spec-2').textContent = state.spec2 ? JSON.stringify(state.spec2, null, 2) : '';
  $('vl-extract').disabled = !state.description;
  $('vl-evaluate').disabled = !state.description;
  $('vl-fix').disabled = !state.validation;
  $('vl-adopt').disabled = !state.spec2;
  draw('vl-view-2', state.spec2);
}

function resetFromSpec() {
  Object.assign(state, { description: '', relevant: [], validation: '', spec2: null });
  try { state.spec1 = readSpec(); draw('vl-view-1', state.spec1); } catch (e) { state.spec1 = null; }
  render();
}

async function describe() {
  await withBusy($('vl-describe'), async () => {
    const spec = readSpec();
    const { visualization_description } = await api('vis/describe', { vegalite_spec: spec });
    Object.assign(state, { spec1: spec, description: visualization_description, relevant: [], validation: '', spec2: null });
  });
  render();
}
async function extract() {
  await withBusy($('vl-extract'), async () => {
    const { relevant_constraints } = await api('vis/constraints', {
      visualization_description: state.description, visualization_constraints: constraints(),
    });
    state.relevant = relevant_constraints;
  });
  render();
}
async function evaluate() {
  await withBusy($('vl-evaluate'), async () => {
    const { validation } = await api('vis/evaluate', {
      vegalite_spec: state.spec1, visualization_description: state.description, relevant_constraints: state.relevant,
    });
    state.validation = validation;
  });
  render();
}
async function fix() {
  await withBusy($('vl-fix'), async () => {
    const { vegalite_spec } = await api('vis/fix', { vegalite_spec: state.spec1, validation: state.validation });
    state.spec2 = vegalite_spec;
  });
  render();
}

export function initVis() {
  $('vl-spec').value = JSON.stringify(SAMPLE_SPEC, null, 2);
  $('vl-constraints').value = SAMPLE_CONSTRAINTS.join('\n');
  resetFromSpec();
  let t;
  $('vl-spec').addEventListener('input', () => { clearTimeout(t); t = setTimeout(resetFromSpec, 400); });
  $('vl-describe').addEventListener('click', () => describe().catch(() => {}));
  $('vl-extract').addEventListener('click', () => extract().catch(() => {}));
  $('vl-evaluate').addEventListener('click', () => evaluate().catch(() => {}));
  $('vl-fix').addEventListener('click', () => fix().catch(() => {}));
  $('vl-adopt').addEventListener('click', () => {
    $('vl-spec').value = JSON.stringify(state.spec2, null, 2);
    resetFromSpec();
    toast('Revised spec is now the input; run the debugger again to re-check it.');
  });
  $('vl-run').addEventListener('click', async () => {
    $('vl-run').classList.add('busy');
    try { await describe(); await extract(); await evaluate(); await fix(); } catch { /* toast shown */ }
    $('vl-run').classList.remove('busy');
  });
}
