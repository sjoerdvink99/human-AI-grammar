// Script panel: explanation steps editor (process 5 [human modify] → explanation_2),
// DSL view with syntax check results, intent & plan, and the script version history.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const OPS_RE = /\b([a-z_]+)(?=\()/g;

export function highlightDsl(script, errorLines = new Set()) {
  return String(script || '').split('\n').map((line, i) => {
    let h = esc(line)
      .replace(/(&quot;.*?&quot;|"[^"]*")/g, '\u0001$1\u0002')
      .replace(/#.*/, (m) => `<span class="com">${m}</span>`);
    h = h.split(/(\u0001.*?\u0002)/).map((part) => {
      if (part.startsWith('\u0001')) return `<span class="str">${part.slice(1, -1)}</span>`;
      return part
        .replace(OPS_RE, '<span class="kw">$1</span>')
        .replace(/\b(-?\d+(?:\.\d+)?)\b/g, '<span class="num">$1</span>')
        .replace(/^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*=)/, '$1<span class="id">$2</span>$3');
    }).join('');
    const body = `<span class="ln">${i + 1}</span>${h}`;
    return errorLines.has(i + 1) ? `<span class="bad-line">${body}</span>` : body;
  }).join('\n');
}

export function highlightPython(code) {
  return esc(code || '')
    .replace(/\b(from|import|def|return|for|in|if|else|None|True|False)\b/g, '<span class="kw">$1</span>')
    .replace(/(&quot;[^&]*?&quot;|"[^"]*")/g, '<span class="str">$1</span>');
}

/**
 * Render the editable steps. `draft` is explanation_2 when the user has edited, else explanation_1.
 * Calls onChange(newDraft) on every edit.
 */
export function renderSteps(el, explanation, draft, errorLines, onChange) {
  const exp = draft || explanation;
  if (!exp || !exp.steps.length) { el.innerHTML = '<p class="empty">No script yet. Demonstrate edits and/or send a request in the chat.</p>'; return; }
  el.innerHTML = '';
  exp.steps.forEach((s, i) => {
    const li = document.createElement('li');
    li.className = [s.status !== 'original' ? s.status : '', s.line && errorLines.has(s.line) ? 'error' : ''].join(' ');
    li.innerHTML = `<div class="row"><div class="text" contenteditable="true" spellcheck="false"></div>
      <div class="tools"><button title="Add a step below" data-add>＋</button><button title="Delete this step" data-del>✕</button></div></div>
      ${s.status === 'edited' ? `<div class="src">was: ${esc(s.original_text || '')}</div>` : ''}`;
    const text = li.querySelector('.text');
    text.textContent = s.text;
    const base = () => structuredClone(draft || explanation);
    text.addEventListener('blur', () => {
      const v = text.textContent.trim();
      if (v === s.text) return;
      const d = base();
      const st = d.steps[i];
      if (!v) { d.steps.splice(i, 1); onChange(d); return; }
      if (st.status === 'original') { st.original_text = st.text; st.status = 'edited'; }
      st.text = v;
      if (st.status === 'edited' && st.original_text === v) { st.status = 'original'; delete st.original_text; }
      onChange(d);
    });
    text.addEventListener('input', () => { document.querySelector('#apply-edits').disabled = false; });
    text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); text.blur(); } });
    li.querySelector('[data-del]').onclick = () => { const d = base(); d.steps.splice(i, 1); onChange(d); };
    li.querySelector('[data-add]').onclick = () => { const d = base(); d.steps.splice(i + 1, 0, { text: 'Describe the new step…', line: null, status: 'added' }); onChange(d, i + 1); };
    el.appendChild(li);
  });
}

export function focusStep(el, index) {
  const t = el.querySelectorAll('li .text')[index];
  if (!t) return;
  t.focus();
  document.getSelection().selectAllChildren(t);
}

export function renderPlan(el, plan) {
  el.innerHTML = plan ? plan.steps.map((s) => `<li><code>${esc(s.operation)}</code> ${esc(s.inputs.join(', '))} → <code>${esc(s.output)}</code><br/><span class="muted">${esc(s.description)}</span></li>`).join('') : '';
}
