// Process 8: entered text → shorthand type → expansion options → (select) expanded text → (modify) entered text (loop).
// Process 9: entered text → phrase type → completions → (select) completed sentence.
import { $, el, api, withBusy, fmtTime } from './common.js';

const state = { mode: null, label: null, options: [], result: null, history: [] };

function render() {
  const lbl = $('tx-label');
  lbl.classList.toggle('hidden', !state.label);
  lbl.textContent = state.label ? `${state.mode === 'expand' ? 'shorthand_type' : 'phrase_type'}: ${state.label}` : '';
  $('tx-options-title').textContent = state.mode === 'expand' ? 'Expansion options' : state.mode === 'complete' ? 'Completions' : 'Options';
  $('tx-options').innerHTML = '';
  state.options.forEach((o) => $('tx-options').append(el('button', { onclick: () => select(o) }, o)));
  if (state.mode && !state.options.length && state.label) {
    $('tx-options').append(el('p', { class: 'hint' }, 'No options.'));
  }
  $('tx-result').textContent = state.result ? state.result.text : '';
  $('tx-edit').disabled = !(state.result && state.result.kind === 'expanded_text');
  $('tx-history').innerHTML = '';
  state.history.slice().reverse().forEach((h) =>
    $('tx-history').append(el('li', {}, `${h.time} · ${h.kind}: “${h.from}” → “${h.text}”`)));
}

function select(option) {
  const kind = state.mode === 'expand' ? 'expanded_text' : 'completed_sentence';
  state.result = { kind, text: option };
  state.history.push({ kind, from: $('entered-text').value, text: option, time: fmtTime() });
  state.options = [];
  render();
}

async function run(mode) {
  const entered_text = $('entered-text').value;
  const btn = mode === 'expand' ? $('tx-expand') : $('tx-complete');
  Object.assign(state, { mode, label: null, options: [], result: null });
  render();
  await withBusy(btn, async () => {
    if (mode === 'expand') {
      const { shorthand_type } = await api('text/shorthand-type', { entered_text });
      state.label = shorthand_type; render();
      const { expansion_options } = await api('text/expand', { entered_text, shorthand_type });
      state.options = expansion_options;
    } else {
      const { phrase_type } = await api('text/phrase-type', { entered_text });
      state.label = phrase_type; render();
      const { completions } = await api('text/complete', { entered_text, phrase_type });
      state.options = completions;
    }
  });
  render();
}

export function initTextEntry() {
  $('entered-text').value = 'cn u pck me up 5pm';
  render();
  $('tx-expand').addEventListener('click', () => run('expand').catch(() => {}));
  $('tx-complete').addEventListener('click', () => run('complete').catch(() => {}));
  // Process 8 loop: the human modifies the chosen expansion, which becomes the new entered text.
  $('tx-edit').addEventListener('click', () => {
    const t = $('entered-text');
    t.value = state.result.text;
    Object.assign(state, { mode: null, label: null, options: [], result: null });
    render();
    t.focus();
  });
}
