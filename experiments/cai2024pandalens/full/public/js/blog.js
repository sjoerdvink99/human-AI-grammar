// After the trip — processes 7, 8, 9.
import { api, $, esc, withLoading, toast } from './api.js';
import { startSpeech, speechSupported, listen } from './speech.js';

let blog = null, records = [];

export function initBlog(state) {
  records = state.moment_records;
  if (state.moment_options.length) renderOptions(state.moment_options, state.selected_moments);
  if (state.blog.versions.length) renderBlog(state.blog);

  // (moment_records_2* + writing_style_1) -> [model_6 extract]~ -> (moment_options_1)*
  $('#btn-options').onclick = async () => {
    $('#moment_options').innerHTML = '';
    const st = await api('/api/state'); records = st.moment_records;
    if (!records.length) return toast('No moments recorded yet — capture some on the trip first.');
    const { moment_options } = await withLoading($('#moment_options'), 'Listing your moments…', () => api('/api/blog/options', {}));
    renderOptions(moment_options, moment_options.map((o) => o.id));
  };

  // process 8: [human specify] (revision_audio) -> [model_4 translate] (revision) -> [model_6 modify]~ (blog)
  $('#btn-speak-revision').onclick = async () => {
    if (!speechSupported) return toast('Speech recognition unavailable — type the change instead.');
    startSpeech();
    $('#btn-speak-revision').disabled = true;
    $('#revision-interim').textContent = 'Listening…';
    const text = await listen({ timeoutMs: 10000, onInterim: (t) => ($('#revision-interim').textContent = t) });
    $('#btn-speak-revision').disabled = false;
    $('#revision-interim').textContent = '';
    if (text) { $('#revision').value = text; revise(); }
  };
  $('#btn-revise').onclick = revise;
  $('#revision').addEventListener('keydown', (e) => e.key === 'Enter' && revise());
  $('#btn-accept').onclick = async () => { ({ blog } = await api('/api/blog/accept', {})); renderBlog(blog); toast('Accepted. You can export now.'); };
}

// human select: (moment_options_1)* -> (selected_moments_1)*
function renderOptions(options, selected) {
  const byId = Object.fromEntries(records.map((m) => [m.id, m]));
  const el = $('#moment_options');
  el.innerHTML = '<p class="muted">Choose the moments to include.</p>' + options.map((o) => `
    <label class="option"><input type="checkbox" value="${o.id}" ${selected.includes(o.id) ? 'checked' : ''} />
      ${byId[o.id] ? `<img src="${byId[o.id].photo}" alt="" />` : ''}
      <span>${esc(o.summary)}<br><small class="muted">${byId[o.id] ? new Date(byId[o.id].timestamp).toLocaleString() : ''}</small></span></label>`).join('') +
    '<button id="btn-draft" class="primary">Draft blog</button>';
  // -> [model_6 generate]~ -> (blog_1)
  $('#btn-draft').onclick = async () => {
    const selected_moments = [...el.querySelectorAll('input:checked')].map((i) => i.value);
    if (!selected_moments.length) return toast('Select at least one moment.');
    ({ blog } = await withLoading(el, 'Drafting your blog…', () => api('/api/blog/draft', { selected_moments })));
    renderBlog(blog);
    $('#blog-card').scrollIntoView({ behavior: 'smooth' });
  };
}

async function revise() {
  const revision = $('#revision').value.trim();
  if (!revision || !blog) return;
  $('#btn-revise').disabled = true;
  try {
    ({ blog } = await withLoading($('#revision-interim'), 'Revising…', () => api('/api/blog/revise', { revision })));
    $('#revision').value = '';
    renderBlog(blog);
  } finally { $('#btn-revise').disabled = false; }
}

function renderBlog(b, shown = b.versions.length - 1) {
  blog = b;
  $('#blog-empty').classList.add('hidden'); $('#blog-area').classList.remove('hidden');
  const v = b.versions[shown];
  $('#blog').innerHTML = `<h1>${esc(v.title)}</h1>` + v.body.split(/\n\s*\n/).map((p) => `<p>${esc(p)}</p>`).join('');
  $('#blog-versions').innerHTML = b.versions.map((x, i) => `<li data-i="${i}" class="${i === shown ? 'current' : ''}">
      ${i === 0 ? 'First draft' : esc(b.revisions[i - 1] || '')}${i === b.versions.length - 1 ? ' <small class="muted">(latest)</small>' : ''}
      ${i !== b.versions.length - 1 && i === shown ? ' <button class="link" data-revert="' + i + '">restore</button>' : ''}</li>`).join('');
  $('#blog-versions').querySelectorAll('li').forEach((li) => (li.onclick = (e) => {
    if (e.target.dataset.revert) return;
    renderBlog(b, +li.dataset.i);
  }));
  $('#blog-versions').querySelectorAll('[data-revert]').forEach((btn) => (btn.onclick = async () => {
    ({ blog } = await api('/api/blog/revert', { index: +btn.dataset.revert })); renderBlog(blog);
  }));
  $('#btn-accept').textContent = b.accepted ? '✓ Accepted' : '✓ Accept writing';
  $('#btn-accept').disabled = b.accepted;
  $('#btn-export').classList.toggle('disabled', !b.accepted);
  $('#btn-export').classList.toggle('primary', b.accepted);
}
