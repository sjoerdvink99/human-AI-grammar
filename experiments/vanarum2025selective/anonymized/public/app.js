// System X front end. State names follow design.json identifiers:
// r1 brief, r2 guidingQuestions, r3 notes, r4 followUps, r5 synthesis,
// r6 directions*, r7 chosenDirection, r8 writerPassage, r9 draft (versions),
// r10 revisionText, r11 keptPassages, r12 finalPiece.

const KEY = 'system-x-state-v1';
const initial = () => ({
  brief: '',              // r1
  guidingQuestions: [],   // r2
  notes: '',              // r3 (current)
  noteRounds: [],         // r3/r4 loop history: [{ followUps, answer }]
  followUps: [],          // r4 (current round)
  followUpAnswer: '',
  synthesis: '',          // r5
  directions: [],         // r6*
  chosenIndex: null,      // r7 = directions[chosenIndex]
  writerPassage: '',      // r8
  draftVersions: [],      // r9 versions: [{ text, note }]
  viewVersion: null,
  revisionText: '',       // r10
  keptPassages: [],       // r11
  finalPiece: '',         // r12
});

let state = Object.assign(initial(), JSON.parse(localStorage.getItem(KEY) || '{}'));
const busy = {};
const errors = {};
let lastSelection = '';

const save = () => localStorage.setItem(KEY, JSON.stringify(state));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const paragraphs = (t) => String(t || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
const chosenDirection = () => {
  const d = state.directions[state.chosenIndex];
  return d ? `${d.title}: ${d.description}` : '';
};
const currentDraft = () => state.draftVersions.at(-1)?.text || '';

async function api(op, body) {
  const res = await fetch(`/api/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// Runs a model step with loading/error handling; `apply` commits the result.
async function run(key, op, body, apply) {
  busy[key] = true; errors[key] = ''; render();
  try { apply(await api(op, body)); save(); }
  catch (e) { errors[key] = e.message; }
  finally { busy[key] = false; render(); }
}

const actions = {
  // 1. r1 -> [model generate]~ -> r2
  questions: () => run('questions', 'guiding-questions', { brief: state.brief }, (r) => { state.guidingQuestions = r.guidingQuestions; }),
  // 3. r3 -> [model generate]~ -> r3 + r4
  followups: () => run('followups', 'follow-ups', { notes: state.notes }, (r) => { state.followUps = r.followUps; state.followUpAnswer = ''; }),
  // 4. r3 + r4 -> [human specify] -> r3 (closes a loop round, history kept)
  addAnswer: () => {
    const answer = state.followUpAnswer.trim();
    if (!answer) return;
    state.noteRounds.push({ followUps: state.followUps, answer });
    state.notes = `${state.notes.trim()}\n\n${answer}`;
    state.followUps = []; state.followUpAnswer = '';
    save(); render();
  },
  skipFollowups: () => { state.followUps = []; save(); render(); },
  // 5. r3 -> [model compose]~ -> r5
  synthesis: () => run('synthesis', 'synthesis', { notes: state.notes }, (r) => { state.synthesis = r.synthesis; }),
  // 6. r5 -> [model generate]~ -> r6*
  directions: () => run('directions', 'directions', { synthesis: state.synthesis }, (r) => { state.directions = r.directions; state.chosenIndex = null; }),
  // 7. r6* -> [human select] -> r7
  choose: (el) => { state.chosenIndex = Number(el.dataset.i); save(); render(); },
  // 9. r7 + r8 -> [model generate]~ -> r9
  draft: () => run('draft', 'draft', { chosenDirection: chosenDirection(), writerPassage: state.writerPassage }, (r) => {
    state.draftVersions = [{ text: r.draft, note: 'First draft' }]; state.viewVersion = 0; state.keptPassages = []; state.finalPiece = '';
  }),
  // 11. r9 + r10 -> [model modify]~ -> r9 (loop; earlier versions kept)
  revise: () => run('revise', 'revise', { draft: currentDraft(), revisionText: state.revisionText }, (r) => {
    state.draftVersions.push({ text: r.draft, note: r.changeSummary || 'Revised' });
    state.viewVersion = state.draftVersions.length - 1; state.revisionText = '';
  }),
  view: (el) => { state.viewVersion = Number(el.dataset.i); save(); render(); },
  restore: () => {
    const v = state.draftVersions[state.viewVersion];
    state.draftVersions.push({ text: v.text, note: `Restored version ${state.viewVersion + 1}` });
    state.viewVersion = state.draftVersions.length - 1; save(); render();
  },
  // 12. r9 -> [human select] -> r11
  togglePara: (el) => {
    if (window.getSelection().toString().trim()) return; // highlighting, not clicking
    const p = el.dataset.text;
    const i = state.keptPassages.indexOf(p);
    if (i >= 0) state.keptPassages.splice(i, 1); else state.keptPassages.push(p);
    save(); render();
  },
  keepHighlight: () => {
    if (lastSelection && !state.keptPassages.includes(lastSelection)) state.keptPassages.push(lastSelection);
    lastSelection = ''; save(); render();
  },
  unkeep: (el) => { state.keptPassages.splice(Number(el.dataset.i), 1); save(); render(); },
  up: (el) => { const i = Number(el.dataset.i); if (i > 0) { const k = state.keptPassages; [k[i - 1], k[i]] = [k[i], k[i - 1]]; save(); render(); } },
  // 13. r11 -> [model compose]~ -> r12
  final: () => run('final', 'final', { keptPassages: state.keptPassages }, (r) => { state.finalPiece = r.finalPiece; }),
  copy: () => navigator.clipboard?.writeText(state.finalPiece),
};

const btn = (action, label, { disabled = false, ghost = false } = {}) =>
  `<button data-action="${action}" class="${ghost ? 'ghost' : ''}" ${disabled || Object.values(busy).some(Boolean) ? 'disabled' : ''}>${label}</button>`;
const status = (key) => (busy[key] ? '<span class="spinner">Thinking…</span>' : '') + (errors[key] ? `<div class="error">${esc(errors[key])}</div>` : '');
const stage = (n, title, tag, hint, body, locked) =>
  `<section class="stage ${locked ? 'locked' : ''}"><h2>${n}. ${title}<span class="tag">${tag}</span></h2><p class="hint">${hint}</p>${body}</section>`;

function render() {
  const s = state;
  const html = [];

  // Stage 1: brief (r1) -> guiding questions (r2)
  html.push(stage(1, 'What do you want to write?', 'r1 → r2',
    'Describe the piece: what it is, who it is for, what it is about.',
    `<textarea data-bind="brief" placeholder="e.g. A short personal essay about the summer I learned to sail with my grandfather">${esc(s.brief)}</textarea>
     <div class="row">${btn('questions', s.guidingQuestions.length ? 'New questions' : 'Ask me questions', { disabled: !s.brief.trim() })}${status('questions')}</div>
     ${s.guidingQuestions.length ? `<div class="model"><div class="label">Questions to think about</div><ol>${s.guidingQuestions.map((q) => `<li>${esc(q)}</li>`).join('')}</ol></div>` : ''}`,
    false));

  // Stage 2: notes (r3) with follow-up loop (r4)
  html.push(stage(2, 'Your notes', 'r3 ⇄ r4',
    'Answer the questions in your own words. Ask for follow-up questions as many times as you like.',
    `<textarea data-bind="notes" style="min-height:180px" placeholder="Write freely: memories, details, opinions…">${esc(s.notes)}</textarea>
     ${s.noteRounds.length ? `<div class="rounds">${s.noteRounds.map((r, i) => `<details><summary>Follow-up round ${i + 1}</summary><ol>${r.followUps.map((q) => `<li>${esc(q)}</li>`).join('')}</ol><p>${esc(r.answer)}</p></details>`).join('')}</div>` : ''}
     ${s.followUps.length ? `<div class="model"><div class="label">Follow-up questions (round ${s.noteRounds.length + 1})</div><ol>${s.followUps.map((q) => `<li>${esc(q)}</li>`).join('')}</ol></div>
       <textarea data-bind="followUpAnswer" placeholder="Your answers — they will be added to your notes">${esc(s.followUpAnswer)}</textarea>
       <div class="row">${btn('addAnswer', 'Add to notes', { disabled: !s.followUpAnswer.trim() })}${btn('skipFollowups', 'Dismiss', { ghost: true })}</div>` : ''}
     <div class="row">${btn('followups', s.noteRounds.length || s.followUps.length ? 'Ask me more' : 'Ask follow-up questions', { ghost: true, disabled: !s.notes.trim() })}
       ${btn('synthesis', s.synthesis ? 'Re-synthesize notes' : 'I have enough — synthesize', { disabled: !s.notes.trim() })}
       ${status('followups')}${status('synthesis')}</div>`,
    !s.guidingQuestions.length));

  // Stage 3: synthesis (r5) -> directions (r6*) -> choose (r7)
  html.push(stage(3, 'Synthesis and directions', 'r5 → r6* → r7',
    'The model pulls your notes together, then proposes directions. Pick one.',
    `${s.synthesis ? `<div class="model"><div class="label">Synthesis of your notes</div>${paragraphs(s.synthesis).map((p) => `<p>${esc(p)}</p>`).join('')}</div>` : ''}
     <div class="row">${btn('directions', s.directions.length ? 'Other directions' : 'Suggest directions', { disabled: !s.synthesis })}${status('directions')}</div>
     <div class="cards">${s.directions.map((d, i) => `<div class="card ${s.chosenIndex === i ? 'chosen' : ''}" data-action="choose" data-i="${i}"><h3>${esc(d.title)}</h3><p>${esc(d.description)}</p></div>`).join('')}</div>`,
    !s.synthesis));

  // Stage 4: writer passage (r8) -> draft (r9)
  const chosen = s.directions[s.chosenIndex];
  html.push(stage(4, 'Start it yourself', 'r7 + r8 → r9',
    'Write an opening or any passage for the chosen direction. The draft will build on it in your voice.',
    `${chosen ? `<div class="model"><div class="label">Chosen direction</div><strong>${esc(chosen.title)}</strong> — ${esc(chosen.description)}</div>` : ''}
     <textarea data-bind="writerPassage" placeholder="Your passage…">${esc(s.writerPassage)}</textarea>
     <div class="row">${btn('draft', s.draftVersions.length ? 'Write a new draft (replaces versions)' : 'Write the draft', { disabled: !chosen || !s.writerPassage.trim() })}${status('draft')}</div>`,
    !chosen));

  // Stage 5: draft (r9) revise loop with r10, select passages r11
  const v = s.draftVersions[s.viewVersion ?? s.draftVersions.length - 1];
  const isLatest = s.viewVersion === s.draftVersions.length - 1;
  html.push(stage(5, 'Draft, revise, and keep what works', 'r9 ⇄ r10 → r11',
    'Write text to work into the draft (a new passage, your rewrite, or a note) and revise as often as you like. Click paragraphs — or highlight any span and press “Keep highlighted text” — to keep them.',
    v ? `<div class="split">
      <div>
        <div class="label">Draft — version ${s.viewVersion + 1} of ${s.draftVersions.length}${isLatest ? '' : ' (earlier version)'}</div>
        <div class="draft" id="draft">${paragraphs(v.text).map((p) => `<p data-action="togglePara" data-text="${esc(p)}" class="${s.keptPassages.includes(p) ? 'kept' : ''}">${esc(p)}</p>`).join('')}</div>
        ${isLatest ? '' : `<div class="row">${btn('restore', 'Restore this version')}</div>`}
        <div class="label">Your text for the next revision</div>
        <textarea data-bind="revisionText" placeholder="Write a passage to add, a rewrite of a paragraph, or what should change…">${esc(s.revisionText)}</textarea>
        <div class="row">${btn('revise', 'Revise draft', { disabled: !s.revisionText.trim() })}${status('revise')}</div>
      </div>
      <aside>
        <div class="label">Versions</div>
        <div class="versions">${s.draftVersions.map((d, i) => `<button data-action="view" data-i="${i}" class="${i === s.viewVersion ? 'active' : ''}">Version ${i + 1}<small>${esc(d.note)}</small></button>`).join('')}</div>
        <div class="label">Kept passages (${s.keptPassages.length})</div>
        ${btn('keepHighlight', 'Keep highlighted text', { ghost: true })}
        <ol class="kept-list">${s.keptPassages.map((p, i) => `<li><span>${esc(p.length > 140 ? p.slice(0, 140) + '…' : p)}</span><span><button data-action="up" data-i="${i}" title="Move up">↑</button> <button data-action="unkeep" data-i="${i}" title="Remove">×</button></span></li>`).join('')}</ol>
      </aside></div>` : '',
    !v));

  // Stage 6: final piece (r12)
  html.push(stage(6, 'Final piece', 'r11 → r12',
    'Compose the passages you kept into a finished piece.',
    `<div class="row">${btn('final', s.finalPiece ? 'Compose again' : 'Compose final piece', { disabled: !s.keptPassages.length })}${s.finalPiece ? btn('copy', 'Copy', { ghost: true }) : ''}${status('final')}</div>
     ${s.finalPiece ? `<div class="final" style="margin-top:12px">${esc(s.finalPiece)}</div>` : ''}`,
    !s.draftVersions.length));

  document.getElementById('app').innerHTML = html.join('');
  document.querySelectorAll('[data-bind]').forEach((t) => { t.dataset.had = t.value.trim() ? '1' : ''; });
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (el && !el.disabled && actions[el.dataset.action]) actions[el.dataset.action](el);
});
document.addEventListener('selectionchange', () => {
  const sel = window.getSelection();
  const draft = document.getElementById('draft');
  if (sel && draft && sel.rangeCount && draft.contains(sel.anchorNode) && sel.toString().trim()) lastSelection = sel.toString().trim();
});
// Typing updates state without re-rendering (keeps focus); re-render only when a
// field flips between empty and non-empty, so dependent buttons enable/disable.
document.addEventListener('input', (e) => {
  const key = e.target.dataset?.bind;
  if (!key) return;
  state[key] = e.target.value; save();
  const wasEmpty = !e.target.dataset.had; const isEmpty = !e.target.value.trim();
  if (wasEmpty !== isEmpty) { e.target.dataset.had = isEmpty ? '' : '1'; refreshButtons(); }
});
function refreshButtons() {
  // Cheap re-render of disabled flags without destroying the focused textarea.
  const focused = document.activeElement;
  const key = focused?.dataset?.bind; const pos = focused?.selectionStart;
  render();
  if (key) { const t = document.querySelector(`[data-bind="${key}"]`); t.focus(); t.setSelectionRange(pos, pos); }
}
document.getElementById('reset').addEventListener('click', () => {
  if (confirm('Start over? This clears everything.')) { state = initial(); save(); render(); }
});

render();
