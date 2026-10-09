// System X client. State names follow design.json identifiers (r1 … r26).
const $ = (id) => document.getElementById(id);
const STORE = 'systemx:v1';

const state = {
  r4History: [''], // r4_1, r4_2, … (last item is the current r4)
  selection: { start: 0, end: 0 }, // r5 / r8 / r12 / r15: spatial selection in r4
  r11: null, // { text, source } chosen rewrite (P4)
};

// ---------- r4 document + versions ----------
const editor = $('r4');
const currentR4 = () => state.r4History[state.r4History.length - 1];

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved?.r4History?.length) state.r4History = saved.r4History;
  } catch {}
  editor.value = currentR4();
  renderVersion();
}
function save() {
  localStorage.setItem(STORE, JSON.stringify({ r4History: state.r4History.slice(-50) }));
}
function renderVersion() {
  $('version').textContent = `r4_${state.r4History.length}`;
  $('undo').disabled = state.r4History.length < 2;
}
/** Commit a new version of r4 (r4_n -> r4_n+1). */
function commitR4(text) {
  state.r4History.push(text);
  editor.value = text;
  save();
  renderVersion();
}
editor.addEventListener('input', () => {
  // Direct typing edits the current version in place.
  state.r4History[state.r4History.length - 1] = editor.value;
  save();
});
$('undo').onclick = () => {
  if (state.r4History.length < 2) return;
  state.r4History.pop();
  editor.value = currentR4();
  save();
  renderVersion();
};

// ---------- [human select] spatial selection ----------
function readSelection() {
  state.selection = { start: editor.selectionStart, end: editor.selectionEnd };
  const { start, end } = state.selection;
  const text = editor.value.slice(start, end);
  $('selinfo').textContent = text
    ? `Selected ${end - start} characters (${start}–${end}).`
    : `Cursor at ${start}. Select text to rewrite or expand it.`;
  $('sel-preview').textContent = text || `Cursor at position ${start} — “Continue” will write from here.`;
  $('sel-preview').classList.toggle('muted', !text);
  for (const id of ['p3-run', 'p5-run', 'p6-run']) $(id).disabled = !text;
}
for (const ev of ['select', 'mouseup', 'keyup']) editor.addEventListener(ev, readSelection);

// ---------- helpers ----------
async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function button(label, onclick, cls) {
  const b = el('button', cls, label);
  b.onclick = onclick;
  return b;
}
function copyButton(text) {
  return button('Copy', async (e) => {
    await navigator.clipboard.writeText(text);
    e.target.textContent = 'Copied';
    setTimeout(() => (e.target.textContent = 'Copy'), 1200);
  });
}
/** Run a generative step with loading / error / regenerate handling. */
async function generative(out, title, run, render, runBtns = []) {
  out.replaceChildren(el('div', 'loading', `${title}…`));
  runBtns.forEach((b) => (b.disabled = true));
  try {
    const data = await run();
    out.replaceChildren(el('h3', null, title));
    render(data, out);
    out.append(button('Regenerate', () => generative(out, title, run, render, runBtns), 'ghost'));
  } catch (e) {
    out.replaceChildren(el('div', 'error', e.message), button('Try again', () => generative(out, title, run, render, runBtns)));
  } finally {
    runBtns.forEach((b) => (b.disabled = false));
    readSelection();
  }
}

// ---------- tabs ----------
document.querySelectorAll('.tabs button').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== b.dataset.tab));
  };
});

// ---------- P1: r1 -> [tool compose] -> r2 -> [model generate]~ -> r3 ----------
$('p1-run').onclick = () => {
  const r1 = $('r1').value.trim();
  if (!r1) return $('r1').focus();
  generative($('p1-out'), 'Draft', () => api('/api/p1/draft', { r1 }), ({ r3 }, out) => {
    const card = el('div', 'card', r3);
    const actions = el('div', 'actions');
    actions.append(
      copyButton(r3),
      button('Use as document', () => {
        if (currentR4().trim() && !confirm('Replace the current document with this draft? (Undo restores it.)')) return;
        commitR4(r3);
      }, 'primary'),
    );
    card.append(actions);
    out.append(card);
  }, [$('p1-run')]);
};

// ---------- selection-based processes (P2, P3, P5, P6) ----------
function snapshotSelection() {
  const r4 = editor.value;
  const sel = { ...state.selection };
  return { r4, sel, selectedText: r4.slice(sel.start, sel.end) };
}
const selBtns = () => [$('p2-run'), $('p3-run'), $('p5-run'), $('p6-run')];

function renderCandidates(list, snap, { choosable }) {
  return (_, out) => {
    list(_).forEach((text) => {
      const card = el('div', 'card', text);
      const actions = el('div', 'actions');
      actions.append(copyButton(text));
      if (choosable) {
        // P4 [human select]: r10* -> r11
        actions.append(button('Choose', () => chooseR11(text, snap, card), 'primary'));
      }
      card.append(actions);
      out.append(card);
    });
  };
}

// P2: r4 + r5 -> [tool compose] -> r6 -> [model generate]~ -> r7*
$('p2-run').onclick = () => {
  const snap = snapshotSelection();
  if (!snap.r4.trim()) return editor.focus();
  generative($('sel-out'), 'Continuations', () => api('/api/p2/continue', { r4: snap.r4, r5: snap.sel }),
    renderCandidates((d) => d.r7, snap, { choosable: false }), selBtns());
};

// P3: r4 + r8 -> [tool compose] -> r9 -> [model modify]~ -> r10*
$('p3-run').onclick = () => {
  const snap = snapshotSelection();
  if (!snap.selectedText) return;
  hideP4();
  generative($('sel-out'), 'Rewrites', () => api('/api/p3/rewrite', { r4: snap.r4, r8: snap.sel }),
    renderCandidates((d) => d.r10, snap, { choosable: true }), selBtns());
};

// P5: r4 + r12 -> [tool compose] -> r13 -> [model expand]~ -> r14*
$('p5-run').onclick = () => {
  const snap = snapshotSelection();
  if (!snap.selectedText) return;
  generative($('sel-out'), 'Expansions', () => api('/api/p5/expand', { r4: snap.r4, r12: snap.sel }),
    renderCandidates((d) => d.r14, snap, { choosable: false }), selBtns());
};

// P6: r4 + r15 -> [human specify] r16 -> [tool compose] -> r17 -> [model modify]~ -> r18*
$('p6-run').onclick = () => {
  const snap = snapshotSelection();
  const r16 = $('r16').value.trim();
  if (!snap.selectedText) return;
  if (!r16) return $('r16').focus();
  generative($('sel-out'), `Rewrites: “${r16}”`, () => api('/api/p6/custom', { r4: snap.r4, r15: snap.sel, r16 }),
    renderCandidates((d) => d.r18, snap, { choosable: false }), selBtns());
};
$('r16').addEventListener('keydown', (e) => e.key === 'Enter' && $('p6-run').click());

// ---------- P4: r4 + r10* -> [human select] -> r4 + r11 -> [human modify] -> r4_2 ----------
function chooseR11(text, snap, card) {
  document.querySelectorAll('#sel-out .card').forEach((c) => c.classList.toggle('chosen', c === card));
  state.r11 = { text, snap };
  $('r11').value = text;
  $('p4').classList.remove('hidden');
  $('r11').focus();
}
function hideP4() {
  state.r11 = null;
  $('p4').classList.add('hidden');
}
$('p4-cancel').onclick = () => {
  hideP4();
  document.querySelectorAll('#sel-out .card').forEach((c) => c.classList.remove('chosen'));
};
$('p4-apply').onclick = () => {
  if (!state.r11) return;
  const { snap } = state.r11;
  const r4 = editor.value;
  let { start, end } = snap.sel;
  // The document may have been edited since the rewrite was requested: relocate the original span.
  if (r4.slice(start, end) !== snap.selectedText) {
    const idx = r4.indexOf(snap.selectedText);
    if (idx < 0 || r4.indexOf(snap.selectedText, idx + 1) >= 0) {
      alert('The selected passage changed since these rewrites were generated. Select it again and regenerate.');
      return;
    }
    start = idx;
    end = idx + snap.selectedText.length;
  }
  const replacement = $('r11').value;
  commitR4(r4.slice(0, start) + replacement + r4.slice(end)); // r4_1 -> r4_2
  editor.focus();
  editor.setSelectionRange(start, start + replacement.length);
  readSelection();
  hideP4();
  $('sel-out').replaceChildren(el('div', 'muted', 'Applied. Use Undo in the header to revert.'));
};

// ---------- P7: r4 -> [human specify] r19 -> [tool compose] r20 -> [model generate]~ -> r21 ----------
$('p7-run').onclick = () => {
  const r4 = editor.value;
  const r19 = $('r19').value.trim();
  if (!r4.trim()) return editor.focus();
  if (!r19) return $('r19').focus();
  generative($('p7-out'), 'Response', () => api('/api/p7/freeform', { r4, r19 }), ({ r21 }, out) => {
    const card = el('div', 'card', r21);
    const actions = el('div', 'actions');
    actions.append(copyButton(r21));
    card.append(actions);
    out.append(card);
  }, [$('p7-run')]);
};

// ---------- P8: r4 -> r22 -> [model generate]~ r23* -> [human select] r24 -> r25 -> [model generate]~ r26 ----------
$('p8-run').onclick = () => {
  const r4 = editor.value;
  if (!r4.trim()) return editor.focus();
  $('p8-out').replaceChildren();
  generative($('p8-suggestions'), 'Suggestions', () => api('/api/p8/suggest', { r4 }), ({ r23 }, out) => {
    r23.forEach((r24) => {
      const chip = button(r24, () => {
        out.querySelectorAll('button.chip').forEach((b) => b.classList.toggle('chosen', b === chip));
        generative($('p8-out'), r24, () => api('/api/p8/follow', { r4, r24 }), ({ r26 }, o) => {
          const card = el('div', 'card', r26);
          const actions = el('div', 'actions');
          actions.append(copyButton(r26));
          card.append(actions);
          o.append(card);
        });
      }, 'chip');
      out.append(chip);
    });
  }, [$('p8-run')]);
};

load();
readSelection();
