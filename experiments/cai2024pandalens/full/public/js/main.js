import { api, $, esc } from './api.js';
const q = $;
import { initSetup } from './setup.js';
import { initGlasses } from './glasses.js';
import { initBlog } from './blog.js';

document.querySelectorAll('nav .tab').forEach((t) => (t.onclick = () => {
  document.querySelectorAll('nav .tab').forEach((x) => x.classList.toggle('active', x === t));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === t.dataset.tab));
}));

async function renderMoments() {
  const { moment_records, MAX_QUESTIONS } = await api('/api/state');
  const el = q('#moment_records');
  el.innerHTML = moment_records.length ? [...moment_records].reverse().map((m) => `
    <div class="moment">
      <button class="del" data-id="${m.id}">delete</button>
      <img src="${m.photo}" alt="" />
      <div class="meta">${new Date(m.timestamp).toLocaleTimeString()} · ${m.origin === 'ai' ? 'AI-initiated' : 'manual'}${m.context.location?.label ? ' · ' + esc(m.context.location.label) : ''} · 🔊 ${esc(m.context.ambient_category)}</div>
      <div>${esc(m.summary)}</div>
      ${m.context.voice_transcript ? `<div class="meta">“${esc(m.context.voice_transcript)}”</div>` : ''}
      ${m.dialogue.filter((d) => d.answer).map((d) => `<div class="qa"><b>${esc(d.question)}</b><br>${esc(d.answer)}</div>`).join('')}
      <div class="meta">questions asked: ${m.dialogue.length}/${MAX_QUESTIONS}</div>
    </div>`).join('') : '<p class="muted">No moments yet. Press <kbd>C</kbd> to capture one, or let the glasses notice something.</p>';
  el.querySelectorAll('.del').forEach((b) => (b.onclick = async () => { await api(`/api/moments/${b.dataset.id}`, null, 'DELETE'); renderMoments(); }));
}

const state = await api('/api/state');
initSetup(state);
initGlasses(state, { onMomentsChanged: renderMoments });
initBlog(state);
renderMoments();

$('#btn-reset').onclick = async () => {
  if (!confirm('Delete all preferences, moments and the blog?')) return;
  await api('/api/reset', {}); location.reload();
};
