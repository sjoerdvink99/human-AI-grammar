// Chat panel: conversation log, clarification question cards (process 2 [human specify]),
// and the composer for chat_instruction_1 (process 2/3) and feedback_1 (process 6).
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function renderLog(el, log) {
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  // keep any open question card(s) at the end
  const cards = [...el.querySelectorAll('.qcard, .qactions')];
  el.innerHTML = log.map((m) => {
    const cls = m.kind === 'status' ? 'status' : m.kind === 'error' ? 'error' : m.role === 'user' ? `user ${m.kind || ''}` : 'system';
    const tag = m.tag ? `<span class="tag">${esc(m.tag)}</span>` : '';
    return `<div class="msg ${cls}">${tag}${esc(m.text)}</div>`;
  }).join('');
  cards.forEach((c) => el.appendChild(c));
  if (atBottom || cards.length) el.scrollTop = el.scrollHeight;
}

/**
 * Show questions_1 as multiple-choice cards; resolves with answers_1
 * ([{question_id, question, answer, custom}]) or null when the user skips.
 */
export function askQuestions(el, questions) {
  return new Promise((resolve) => {
    const nodes = questions.map((q) => {
      const card = document.createElement('div');
      card.className = 'qcard';
      card.innerHTML = `<div class="q">${esc(q.question)}</div><div class="opts">
        ${q.options.map((o, i) => `<label><input type="radio" name="${q.id}" value="${i}" ${i === 0 ? '' : ''}/> <span>${esc(o)}</span></label>`).join('')}
        <label><input type="radio" name="${q.id}" value="custom" /> <input type="text" placeholder="Other answer…" data-custom="${q.id}" /></label>
      </div>`;
      card.querySelector(`[data-custom]`).addEventListener('focus', () => { card.querySelector(`input[value=custom]`).checked = true; });
      return card;
    });
    const actions = document.createElement('div');
    actions.className = 'qactions';
    actions.innerHTML = '<button type="button" class="btn" data-skip>Skip, synthesize now</button><button type="button" class="btn primary" data-answer>Answer</button>';
    nodes.forEach((n) => el.appendChild(n));
    el.appendChild(actions);
    el.scrollTop = el.scrollHeight;
    const cleanup = () => { nodes.forEach((n) => n.remove()); actions.remove(); };
    actions.querySelector('[data-skip]').onclick = () => { cleanup(); resolve(null); };
    actions.querySelector('[data-answer]').onclick = () => {
      const answers = [];
      for (const [k, q] of questions.entries()) {
        const card = nodes[k];
        const picked = card.querySelector(`input[name="${q.id}"]:checked`);
        if (!picked) { card.style.borderColor = '#c62f2f'; return; }
        if (picked.value === 'custom') {
          const text = card.querySelector('[data-custom]').value.trim();
          if (!text) { card.style.borderColor = '#c62f2f'; return; }
          answers.push({ question_id: q.id, question: q.question, answer: text, custom: true });
        } else {
          answers.push({ question_id: q.id, question: q.question, answer: q.options[+picked.value], custom: false });
        }
      }
      cleanup();
      resolve(answers);
    };
  });
}
