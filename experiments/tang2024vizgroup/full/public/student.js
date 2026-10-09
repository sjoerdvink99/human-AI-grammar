// Student client: produces code_submissions and chat_messages for Process 1.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (path, body) => {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const json = await res.json();
  if (!res.ok) throw new Error(json.error);
  return json;
};

let me = JSON.parse(sessionStorage.getItem('systemx-student') || 'null');
let meta;
const drafts = {};

async function init() {
  meta = await api('/api/meta');
  const groups = await api('/api/student/groups');
  $('#group').innerHTML = groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
  $('#exercise').innerHTML = meta.exercises.map((e) => `<option value="${e.id}">${esc(e.title)}</option>`).join('');
  if (me) start();
}

$('#joinBtn').onclick = async () => {
  try {
    me = await api('/api/student/join', { name: $('#name').value, groupId: $('#group').value });
    sessionStorage.setItem('systemx-student', JSON.stringify(me));
    start();
  } catch (e) { $('#joinErr').textContent = e.message; }
};

function showExercise() {
  const ex = meta.exercises.find((e) => e.id === $('#exercise').value);
  $('#exPrompt').textContent = ex.prompt;
  $('#code').value = drafts[ex.id] ?? ex.starter;
}

function start() {
  $('#join').hidden = true;
  $('#work').hidden = false;
  $('#groupTitle').textContent = `Group chat — you are ${me.name}`;
  showExercise();
  refreshChat();
  setInterval(refreshChat, 2000);
}

$('#exercise').onchange = showExercise;
$('#code').oninput = () => (drafts[$('#exercise').value] = $('#code').value);

$('#submit').onclick = async () => {
  $('#results').textContent = 'Running tests…';
  try {
    const r = await api('/api/student/submit', { studentId: me.id, exerciseId: $('#exercise').value, code: $('#code').value });
    $('#results').innerHTML = `<p><b>${r.passed}/${r.total}</b> tests passed</p>` + r.results.map((t) => `<div><span class="chip ${t.pass ? 'pass' : 'fail'}">${esc(t.test)}</span> ${t.pass ? '' : `<span class="muted small">${esc(t.error)}</span>`}</div>`).join('');
  } catch (e) {
    $('#results').innerHTML = `<p class="error">${esc(e.message)}</p>`;
    if (/unknown student/.test(e.message)) { sessionStorage.removeItem('systemx-student'); location.reload(); }
  }
};

async function refreshChat() {
  try {
    const msgs = await api(`/api/student/${me.id}/chat`);
    const log = $('#chatLog');
    const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 10;
    log.innerHTML = msgs.map((m) => `<div class="msg"><span class="who">${esc(m.from)}</span> ${esc(m.text)}</div>`).join('');
    if (atBottom) log.scrollTop = log.scrollHeight;
  } catch {
    sessionStorage.removeItem('systemx-student');
  }
}

$('#chatForm').onsubmit = async (ev) => {
  ev.preventDefault();
  const text = $('#chatText').value.trim();
  if (!text) return;
  $('#chatText').value = '';
  await api('/api/student/chat', { studentId: me.id, text });
  refreshChat();
};

init();
