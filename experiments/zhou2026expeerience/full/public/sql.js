// Minimal SQL syntax highlighter (formal medium) — no external dependency.
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const KEYWORDS = new Set(('select from where and or not in is null as join inner left right full outer cross on group by order having ' +
  'limit offset distinct union all insert into values update set delete create table primary key foreign references ' +
  'exists between like case when then else end asc desc with count sum avg min max integer int text varchar date ' +
  'decimal boolean numeric real char timestamp default unique check alter drop coalesce').split(' '));

function highlightSql(sql) {
  const re = /(--[^\n]*)|('(?:[^']|'')*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|([\s\S])/g;
  let out = '';
  for (const m of String(sql ?? '').matchAll(re)) {
    if (m[1]) out += `<span class="tok-com">${esc(m[1])}</span>`;
    else if (m[2]) out += `<span class="tok-str">${esc(m[2])}</span>`;
    else if (m[3]) out += `<span class="tok-num">${esc(m[3])}</span>`;
    else if (m[4]) out += KEYWORDS.has(m[4].toLowerCase()) ? `<span class="tok-kw">${esc(m[4])}</span>` : esc(m[4]);
    else out += esc(m[5]);
  }
  return out;
}
