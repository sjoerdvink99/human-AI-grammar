import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleRouter } from './sample.js';

const PORT = Number(process.env.PORT) || 3001;
const app = express();
const ORIGIN = `http://localhost:${PORT}`;

app.use('/sample', sampleRouter);

app.get('/api/config', (_req, res) => {
  res.json({ sampleUrl: `${ORIGIN}/sample/` });
});

// Styles used by the client to show hover, picked, matched (process 2) and
// current-step (process 3) elements inside the proxied page.
const HIGHLIGHT_CSS = `<style id="__hx-style">
.__hx-hover{outline:2px dashed #2563eb!important;outline-offset:1px;cursor:crosshair!important}
.__hx-picked{outline:2px solid #16a34a!important;background-color:rgba(22,163,74,.12)!important}
.__hx-match{outline:3px solid #f59e0b!important;background-color:rgba(245,158,11,.20)!important}
.__hx-current{outline:3px solid #dc2626!important;background-color:rgba(220,38,38,.14)!important}
</style>`;

/**
 * Page proxy: makes any page same-origin so the client can instrument it.
 * Scripts and inline handlers are removed (the page is a static rendering);
 * a <base> tag keeps relative links and resources working.
 */
app.get('/api/page', async (req, res) => {
  const url = String(req.query.url ?? '');
  let target: URL;
  try {
    target = new URL(url);
    if (!/^https?:$/.test(target.protocol)) throw new Error('bad protocol');
  } catch {
    return res.status(400).send(`<p>Invalid URL: ${url.replace(/</g, '&lt;')}</p>`);
  }
  try {
    const r = await fetch(target, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; SystemX-demo/0.1)', accept: 'text/html,*/*' },
      redirect: 'follow',
    });
    const type = r.headers.get('content-type') ?? '';
    if (!type.includes('html')) {
      return res.status(415).send(`<p>Not an HTML page (${type}).</p>`);
    }
    let html = await r.text();
    html = html
      .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
      .replace(/<noscript\b[^>]*>|<\/noscript\s*>/gi, '')
      .replace(/<meta[^>]+http-equiv=["']?(content-security-policy|refresh)["']?[^>]*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/<base\b[^>]*>/gi, '');
    const finalUrl = r.url || target.href;
    const head = `<base href="${finalUrl.replace(/"/g, '&quot;')}">${HIGHLIGHT_CSS}<meta name="hx-final-url" content="${finalUrl.replace(/"/g, '&quot;')}">`;
    if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, (m) => m + head);
    else html = head + html;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.send(html);
  } catch (e) {
    res.status(502).send(`<p>Could not load ${url.replace(/</g, '&lt;')}: ${String(e).replace(/</g, '&lt;')}</p>`);
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(PORT, () => console.log(`server on ${ORIGIN}`));
