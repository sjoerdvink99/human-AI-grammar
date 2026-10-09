// Walks through every process once in a real browser. Needs `npm run dev` (or vite + server) running.
// Usage: node e2e/walkthrough.mjs [baseUrl] [--no-llm]
import { chromium } from 'playwright';

const base = process.argv[2]?.startsWith('http') ? process.argv[2] : 'http://localhost:5173';
const noLlm = process.argv.includes('--no-llm');
const out = new URL('./shots/', import.meta.url).pathname;
const log = (...a) => console.log('✓', ...a);

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('pageerror', (e) => console.error('PAGE ERROR', e.message));
await page.goto(base);
await page.evaluate(() => localStorage.clear());
await page.reload();

// r1
await page.getByText('Use sample').click();
// P1 human generate r2
await page.getByRole('button', { name: 'Create schema' }).click();
await page.waitForSelector('table.data');
log('P1 schema created');

// P1 human assign r3 (and P2 loop via auto-run)
const gold = {
  'charged twice': 'billing', 'invoice go up': 'billing', 'refund for the order': 'billing', 'billed after I cancelled': 'billing', 'extra fee on my last bill': 'billing',
  'Where is my order': 'shipping', 'tracking number says delivered': 'shipping', 'Shipping to Canada': 'shipping', 'courier left my parcel': 'shipping', 'Order #44821': 'shipping',
  'app crashes every time': 'technical', 'Error 500': 'technical', 'page freezes': 'technical', 'blank white screen': 'technical', 'search feature': 'technical', 'drains my battery': 'technical',
  "can't log in": 'account', 'Two-factor code': 'account', 'change the email address': 'account', 'forgot my username': 'account', 'merge my two accounts': 'account',
  'support team was amazing': 'praise', 'Love the new dark mode': 'praise', 'Five stars': 'praise', 'Fantastic service': 'praise', 'Best customer experience': 'praise',
};
for (const [snippet, label] of Object.entries(gold)) {
  const row = page.locator('tr', { hasText: snippet }).first();
  await row.locator('button.chip', { hasText: new RegExp(`^${label}$`) }).click();
}
await page.waitForTimeout(800);
const preds = await page.locator('td.pred .pill').count();
const marks = await page.locator('mark.evidence').count();
const nLF = await page.locator('.lflist li').count();
log(`P2 pipeline: ${nLF} selected LFs, ${preds} predicted rows, ${marks} evidence highlights`);
if (!preds || !nLF) throw new Error('P2 produced nothing');
await page.screenshot({ path: out + '01-after-labeling.png' });

// P6 select an LF → covered rows
await page.locator('.lflist code.lfcode').first().click();
const chip = await page.locator('.filter-chip').innerText();
const filteredRows = await page.locator('table.data tbody tr').count();
log(`P6 filter: ${chip.replace(/\n/g, ' ')} → ${filteredRows} rows`);
await page.locator('.filter-chip button').click();

// P5 modify an LF → match spans
await page.locator('.lflist li').first().getByRole('button', { name: 'edit' }).click();
await page.locator('.editor textarea').fill('when word("refund") or word("charged") -> billing');
await page.waitForTimeout(300);
const outlined = await page.locator('mark.preview').count();
log(`P5 edit preview: ${outlined} outlined spans; ${await page.locator('.editor .small').first().innerText()}`);
await page.screenshot({ path: out + '02-lf-edit.png' });
await page.getByRole('button', { name: 'Save LF' }).click();

// P4 select a span → new LF
const before = await page.getByRole('button', { name: /All candidates/ }).innerText();
const cell = page.locator('tr', { hasText: 'Keyboard shortcuts' }).locator('td.text');
await cell.evaluate((td) => {
  const node = [...td.querySelectorAll('*'), td].flatMap((n) => [...n.childNodes]).find((n) => n.nodeType === 3 && n.textContent.includes('Keyboard shortcuts'));
  const i = node.textContent.indexOf('Keyboard shortcuts');
  const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 'Keyboard shortcuts'.length);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
});
await cell.dispatchEvent('mouseup', { clientX: 400, clientY: 400 });
await page.getByRole('button', { name: 'Make LF' }).click();
const after = await page.getByRole('button', { name: /All candidates/ }).innerText();
log(`P4 span LF: ${before} → ${after}`);

// P3 pick LFs → train custom model
await page.getByRole('button', { name: /All candidates/ }).click();
const boxes = page.locator('.lflist input[type=checkbox]');
for (let i = 0; i < Math.min(4, await boxes.count()); i++) await boxes.nth(i).check();
await page.getByRole('button', { name: 'Train on picked LFs' }).click();
log(`P3 ${await page.locator('.note').innerText()}`);

// P10 aggregation → vote column; P11 sort
await page.locator('.toolbar select').nth(1).selectOption('majority');
log(`P10 vote column cells with a label: ${await page.locator('table.data th', { hasText: 'LF vote' }).count()} header`);
await page.locator('.toolbar select').first().selectOption('uncertain-first');
log(`P11 first row after sort: ${(await page.locator('table.data tbody tr td.text').first().innerText()).slice(0, 60)}`);
await page.screenshot({ path: out + '03-columns.png' });

// P7 schema edit: rename technical → tech, add "other"
await page.getByRole('button', { name: 'Schema' }).click();
await page.getByRole('button', { name: 'Edit schema…' }).click();
const techRow = page.locator('.modal tr', { hasText: 'technical' });
await techRow.locator('select').selectOption('rename');
await techRow.locator('input').fill('tech');
await page.locator('.modal textarea').nth(1).fill('other');
await page.getByRole('button', { name: 'Apply & retrain' }).click();
log(`P7 schema now: ${(await page.locator('.schema-chip').innerText()).replace(/\n/g, ' ')}`);

if (!noLlm) {
  // P9 LLM labels
  await page.getByRole('button', { name: 'LLM labels' }).click();
  await page.locator('.panel input[type=number]').fill('10');
  await page.getByRole('button', { name: /Label 10 rows with Claude/ }).click();
  await page.waitForSelector('.panel p.small:has-text("rows labelled by the LLM")', { timeout: 180000 });
  await page.waitForSelector('.spinner', { state: 'detached', timeout: 180000 });
  log(`P9 ${await page.locator('.panel p.small', { hasText: 'labelled by the LLM' }).innerText()}`);

  // P8 embeddings + clusters
  await page.getByRole('button', { name: 'Explore' }).click();
  await page.getByRole('button', { name: /Embed rows with Claude/ }).click();
  await page.waitForSelector('svg.scatter circle', { timeout: 300000 });
  log(`P8 ${await page.locator('svg.scatter circle').count()} points; ${await page.locator('.panel .tag').allInnerTexts()}`);
  await page.screenshot({ path: out + '04-explore.png' });
}
await browser.close();
