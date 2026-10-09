// A small built-in website ("Booknook") to demonstrate on. It has a search form,
// paginated result lists, and a switch that simulates a site redesign (changed
// class names) so that run alerts (tool_5 evaluate) can be exercised.
import { Router } from 'express';

interface Book { title: string; author: string; price: string; year: number; topic: string }

const BOOKS: Book[] = [
  { title: 'The Quiet Garden', author: 'Mara Ellison', price: '$14.99', year: 2019, topic: 'garden' },
  { title: 'Roots and Seasons', author: 'Tom Okafor', price: '$22.00', year: 2021, topic: 'garden' },
  { title: 'Small Space Gardening', author: 'Lena Fischer', price: '$18.50', year: 2018, topic: 'garden' },
  { title: 'The Herb Garden Handbook', author: 'Priya Natarajan', price: '$12.75', year: 2020, topic: 'garden' },
  { title: 'Wild Meadows', author: 'Owen Hartley', price: '$25.00', year: 2016, topic: 'garden' },
  { title: 'Orbit of Glass', author: 'Ines Duarte', price: '$16.99', year: 2022, topic: 'space' },
  { title: 'A Short History of Space Flight', author: 'Kenji Mori', price: '$29.95', year: 2015, topic: 'space' },
  { title: 'The Pale Moons', author: 'Ruth Abara', price: '$11.40', year: 2023, topic: 'space' },
  { title: 'Space Between Stars', author: 'Dmitri Volkov', price: '$19.99', year: 2017, topic: 'space' },
  { title: 'Signals from Deep Space', author: 'Ana Lima', price: '$24.50', year: 2020, topic: 'space' },
  { title: 'Life on the Station', author: 'Sam Whitfield', price: '$13.25', year: 2019, topic: 'space' },
  { title: 'Rings of Saturn', author: 'Helena Brandt', price: '$21.00', year: 2014, topic: 'space' },
  { title: 'The Long History of Bread', author: 'Marco Bellini', price: '$17.80', year: 2018, topic: 'history' },
  { title: 'Empires of Salt', author: 'Fatima Zahra', price: '$27.60', year: 2016, topic: 'history' },
  { title: 'A History of Maps', author: 'George Penrose', price: '$32.00', year: 2012, topic: 'history' },
  { title: 'The Silk Roads Revisited', author: 'Chen Wei', price: '$23.45', year: 2021, topic: 'history' },
  { title: 'Medieval Gardens', author: 'Clara Dufresne', price: '$20.10', year: 2013, topic: 'history' },
  { title: 'Ships and Harbors', author: 'Niels Jansen', price: '$15.30', year: 2017, topic: 'history' },
  { title: 'The Clockmakers', author: 'Beatrix Hale', price: '$18.00', year: 2022, topic: 'history' },
  { title: 'Cooking with Spice', author: 'Arjun Mehta', price: '$16.20', year: 2019, topic: 'cooking' },
  { title: 'One Pot Wonders', author: 'Julia Romano', price: '$13.99', year: 2023, topic: 'cooking' },
];

const PAGE_SIZE = 4;
let layout: 1 | 2 = 1;

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

function page(title: string, body: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)} — Booknook</title>
<style>
body{font-family:Georgia,serif;margin:0;background:#fbf8f3;color:#2b2b2b}
header{background:#7a3e1d;color:#fff;padding:14px 24px;display:flex;align-items:center;gap:24px}
header a{color:#fff;text-decoration:none;font-size:22px;font-weight:bold}
form.search-form{display:flex;gap:6px}
form.search-form input{padding:6px 8px;font-size:14px;width:220px}
form.search-form button{padding:6px 12px}
main{padding:16px 24px;max-width:760px}
ul.results,div.grid{list-style:none;padding:0;margin:0}
li.book,div.card{background:#fff;border:1px solid #e4dccf;border-radius:6px;padding:10px 14px;margin:8px 0}
h3.title,h2.book-name{margin:0 0 4px;font-size:18px}
.meta,.info{font-size:14px;color:#555;display:flex;gap:14px}
.price,.cost{color:#0a6b3a;font-weight:bold}
nav.pager{margin:14px 0;display:flex;gap:12px}
footer{padding:16px 24px;font-size:12px;color:#777;border-top:1px solid #e4dccf;margin-top:24px}
</style></head><body>
<header><a href="/sample/">Booknook</a>
<form class="search-form" action="/sample/search" method="get">
<input type="text" name="q" placeholder="Search books" />
<button type="submit" class="search-button">Search</button></form></header>
<main>${body}</main>
<footer>Booknook sample site · layout v${layout} ·
<a href="/sample/layout?v=${layout === 1 ? 2 : 1}" class="layout-switch">${layout === 1 ? 'Switch to redesigned layout (v2)' : 'Switch back to original layout (v1)'}</a></footer>
</body></html>`;
}

function list(books: Book[]) {
  if (layout === 1) {
    return `<ul class="results">${books
      .map(
        (b) => `<li class="book"><h3 class="title">${esc(b.title)}</h3>
<div class="meta"><span class="author">${esc(b.author)}</span><span class="year">${b.year}</span><span class="price">${b.price}</span></div>
<a class="details" href="/sample/book/${encodeURIComponent(b.title)}">Details</a></li>`,
      )
      .join('')}</ul>`;
  }
  // v2: "redesigned" — different structure and class names
  return `<div class="grid">${books
    .map(
      (b) => `<div class="card"><h2 class="book-name">${esc(b.title)}</h2>
<p class="info"><em class="writer">${esc(b.author)}</em><span class="cost">${b.price}</span></p></div>`,
    )
    .join('')}</div>`;
}

function pager(base: string, p: number, total: number) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const sep = base.includes('?') ? '&' : '?';
  let html = `<nav class="pager">`;
  if (p > 1) html += `<a class="prev" href="${base}${sep}page=${p - 1}">← Previous</a>`;
  html += `<span class="page-info">Page ${p} of ${pages}</span>`;
  if (p < pages) html += `<a class="next" href="${base}${sep}page=${p + 1}">Next →</a>`;
  return html + `</nav>`;
}

export const sampleRouter = Router();

sampleRouter.get('/', (req, res) => {
  const p = Math.max(1, Number(req.query.page) || 1);
  const slice = BOOKS.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
  res.send(page('All books', `<h1>All books</h1>${list(slice)}${pager('/sample/', p, BOOKS.length)}`));
});

sampleRouter.get('/search', (req, res) => {
  const q = String(req.query.q ?? '').trim().toLowerCase();
  const p = Math.max(1, Number(req.query.page) || 1);
  const hits = BOOKS.filter((b) => !q || b.title.toLowerCase().includes(q) || b.topic === q);
  const slice = hits.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
  const body = `<h1>Results for “${esc(q)}”</h1><p class="count">${hits.length} books found</p>${
    hits.length ? list(slice) : '<p class="empty">No books found.</p>'
  }${pager(`/sample/search?q=${encodeURIComponent(q)}`, p, hits.length)}`;
  res.send(page(`Search: ${q}`, body));
});

sampleRouter.get('/book/:title', (req, res) => {
  const b = BOOKS.find((x) => x.title === req.params.title);
  if (!b) return res.status(404).send(page('Not found', '<p>Not found</p>'));
  res.send(
    page(b.title, `<article class="book-detail"><h1 class="title">${esc(b.title)}</h1>
<p>by <span class="author">${esc(b.author)}</span>, ${b.year}</p><p class="price">${b.price}</p>
<p class="topic">Topic: ${b.topic}</p></article>`),
  );
});

sampleRouter.get('/layout', (req, res) => {
  layout = req.query.v === '2' ? 2 : 1;
  res.send(page('Layout changed', `<p>Booknook now uses layout v${layout}.</p><p><a href="/sample/">Back to all books</a></p>`));
});
