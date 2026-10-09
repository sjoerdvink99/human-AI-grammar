// Bundled target websites (webpage_1). They are served from the same origin as the app so that
// the recorder / highlighter (tool_1) can reach into the iframe's DOM, standing in for a browser
// extension. Content is deterministic and contains deliberate data quirks for the anomaly detector.
import { Router } from 'express';

const STYLE = `
<style>
  body { font-family: Georgia, serif; margin: 0; background: #fbf8f3; color: #2b2b2b; }
  header.site { background: #6b3e26; color: #fff; padding: 12px 24px; }
  header.site a { color: #fde9c9; margin-right: 14px; }
  main { padding: 16px 24px; max-width: 900px; }
  ul.books { list-style: none; padding: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
  li.book { background: #fff; border: 1px solid #e3d8c8; border-radius: 6px; padding: 10px 12px; }
  li.book h3 { margin: 0 0 6px; font-size: 16px; }
  li.book span { display: block; font-size: 13px; }
  span.price { color: #2c6e49; font-weight: bold; }
  div.pager { margin-top: 16px; display: flex; gap: 12px; align-items: center; }
  a.next, button { background: #6b3e26; color: #fff; padding: 6px 12px; border-radius: 4px; text-decoration: none; border: 0; font: inherit; cursor: pointer; }
  table.results { border-collapse: collapse; margin-top: 12px; }
  table.results td, table.results th { border: 1px solid #d9cbb5; padding: 4px 10px; text-align: left; }
  form.search input { padding: 6px; font: inherit; }
  dl.meta dt { font-weight: bold; } dl.meta dd { margin: 0 0 6px; }
</style>`;

function page(title: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${STYLE}</head><body>
<header class="site"><a href="/sites/books">Bookshelf</a><a href="/sites/people">People Finder</a></header>
<main>${body}</main></body></html>`;
}

interface Book { id: number; title: string; author: string; price: string | null; rating: string; pages: number; isbn: string; blurb: string }

const BOOKS: Book[] = [
  ['The Quiet Orchard', 'Mara Ellison', '$12.99', '4.5 stars'],
  ['Salt and Stone', 'Devon Achebe', '$9.50', '4.1 stars'],
  ['A Map of Small Rivers', 'Ines Calder', '$15.00', '4.8 stars'],
  ['Lanterns at Noon', 'Theo Marchetti', '$11.25', '3.9 stars'],
  ['The Glass Cartographer', 'Yuki Tanabe', '$18.40', '4.6 stars'],
  ['Winter Ledger', 'Paul Okafor', '$7.99', '3.7 stars'],
  ['Harbor of Echoes', 'Lena Varga', '$13.10', '4.2 stars'],
  ['Copper Moths', 'Sam Whitlow', '', '4.0 stars'], // empty value
  ['North of Tuesday', 'Ada Lindqvist', '$10.00', '4.4 stars'],
  ['The Paper Garden', 'Rafael Ortiz', '$16.75', '4.9 stars'],
  ['Small Hours', 'June Park', null, '3.8 stars'], // missing price element -> shifts layout
  ['Field Notes on Fog', 'Hal Brennan', '$14.20', '4.3 stars'],
  ['The Last Cartwright', 'Noor Haddad', '$8.80', '4.0 stars'],
  ['Iron Meadow', 'Cleo Hart', '$12.00', '4.5 stars'],
  ['Tidewater Letters', 'Omar Siddiqui', 'EUR 11,50', '4.1 stars'], // inconsistent format
  ['Bright Corridor', 'Vera Novak', '$19.99', '4.7 stars'],
].map(([title, author, price, rating], i) => ({
  id: i + 1, title: title!, author: author!, price: price as string | null, rating: rating!,
  pages: 180 + ((i * 37) % 260), isbn: `978-0-${(100000 + i * 7919).toString().slice(0, 6)}-${i % 10}`,
  blurb: `${title} is a novel by ${author} about places, people and the small decisions that change them.`,
}));

const PER_PAGE = 6;

interface Person { name: string; city: string; phone: string; email: string }
const PEOPLE: Person[] = [
  ['Alice Smith', 'Portland', '(503) 555-0142', 'alice.smith@example.org'],
  ['Brian Smith', 'Austin', '(512) 555-0199', 'brian.smith@example.org'],
  ['Carla Garcia', 'Denver', '(303) 555-0110', 'carla.garcia@example.org'],
  ['Diego Garcia', 'Miami', '305-555-0177', 'diego.garcia@example.org'], // inconsistent phone format
  ['Erin Lee', 'Seattle', '(206) 555-0123', 'erin.lee@example.org'],
  ['Frank Lee', 'Boston', '(617) 555-0188', ''], // empty email
  ['Grace Kim', 'Chicago', '(312) 555-0101', 'grace.kim@example.org'],
  ['Hector Nguyen', 'Houston', '(713) 555-0166', 'hector.nguyen@example.org'],
  ['Ivy Patel', 'Phoenix', '(602) 555-0135', 'ivy.patel@example.org'],
  ['Jon Patel', 'Phoenix', '(602) 555-0136', 'jon.patel@example.org'],
].map(([name, city, phone, email]) => ({ name: name!, city: city!, phone: phone!, email: email! }));

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function sitesRouter(): Router {
  const r = Router();

  r.get('/sites', (_req, res) => {
    res.send(page('Demo sites', `<h1>Demo sites</h1><ul>
      <li><a href="/sites/books">Bookshelf</a> — a paginated catalogue with detail pages</li>
      <li><a href="/sites/people">People Finder</a> — a search form (use with uploaded input data)</li></ul>`));
  });

  r.get('/sites/books', (req, res) => {
    const pageNo = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const pages = Math.ceil(BOOKS.length / PER_PAGE);
    const items = BOOKS.slice((pageNo - 1) * PER_PAGE, pageNo * PER_PAGE);
    const list = items.map((b) => `<li class="book">
        <h3 class="title"><a href="/sites/books/${b.id}">${esc(b.title)}</a></h3>
        <span class="author">${esc(b.author)}</span>
        ${b.price === null ? '' : `<span class="price">${esc(b.price)}</span>`}
        <span class="rating">${esc(b.rating)}</span>
      </li>`).join('');
    const next = pageNo < pages ? `<a class="next" href="/sites/books?page=${pageNo + 1}">Next page</a>` : '';
    const prev = pageNo > 1 ? `<a class="prev" href="/sites/books?page=${pageNo - 1}">Previous page</a>` : '';
    res.send(page(`Bookshelf — page ${pageNo}`, `<h1>Bookshelf catalogue</h1>
      <ul class="books">${list}</ul>
      <div class="pager">${next}<span class="info">Page ${pageNo} of ${pages}</span></div>
      <div class="prevnav">${prev}</div>`));
  });

  r.get('/sites/books/:id', (req, res) => {
    const b = BOOKS.find((x) => x.id === Number(req.params.id));
    if (!b) return void res.status(404).send(page('Not found', '<h1>Book not found</h1>'));
    res.send(page(b.title, `<h1 class="book-title">${esc(b.title)}</h1>
      <p class="blurb">${esc(b.blurb)}</p>
      <dl class="meta"><dt>Author</dt><dd class="author">${esc(b.author)}</dd>
      <dt>Pages</dt><dd class="pages">${b.pages}</dd><dt>ISBN</dt><dd class="isbn">${b.isbn}</dd></dl>`));
  });

  r.get('/sites/people', (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const results = q ? PEOPLE.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())) : [];
    const table = q
      ? results.length
        ? `<table class="results"><thead><tr><th>Name</th><th>City</th><th>Phone</th><th>Email</th></tr></thead><tbody>${results
            .map((p) => `<tr class="person"><td class="name">${esc(p.name)}</td><td class="city">${esc(p.city)}</td><td class="phone">${esc(p.phone)}</td><td class="email">${esc(p.email)}</td></tr>`)
            .join('')}</tbody></table>`
        : `<table class="results"><tbody></tbody></table><p class="none">No people match “${esc(q)}”.</p>`
      : '<p class="hint">Enter a last name, e.g. Smith.</p>';
    res.send(page('People Finder', `<h1>People Finder</h1>
      <form class="search" method="get" action="/sites/people">
        <input class="query" name="q" placeholder="Last name" value="${esc(q)}" />
        <button class="search-button" type="submit">Search</button>
      </form>
      <section class="results-area">${table}</section>`));
  });

  return r;
}
