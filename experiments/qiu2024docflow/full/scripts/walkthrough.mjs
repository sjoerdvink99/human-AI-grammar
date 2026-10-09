// End-to-end walkthrough of every process in the design, driving the real UI with Playwright.
// usage: node scripts/walkthrough.mjs [url]   (server must be running; `npm run build && npm start`)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const URL = process.argv[2] ?? 'http://localhost:3001';
const shots = 'docs/screenshots';
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2900, height: 1800 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
page.on('dialog', (d) => d.accept());
await page.goto(URL);
const log = (...a) => console.log('✓', ...a);

const toScreen = (x, y) => ({ x: x * 0.9 + 40, y: y * 0.9 + 40 });
async function drop(type, x, y) {
  const before = await page.locator(`.react-flow__node-${type}`).count();
  await page.locator(`.pi-${type}`).dragTo(page.locator('.canvas'), { targetPosition: toScreen(x, y) });
  await page.waitForFunction(([t, n]) => document.querySelectorAll(`.react-flow__node-${t}`).length > n, [type, before]);
  return page.locator(`.react-flow__node-${type}`).nth(before).getAttribute('data-id');
}
async function connect(src, tgt) {
  const edgesBefore = await page.locator('.react-flow__edge').count();
  const s = await page.locator(`.react-flow__node[data-id="${src}"] .react-flow__handle.source`).boundingBox();
  const t = await page.locator(`.react-flow__node[data-id="${tgt}"] .react-flow__handle.target`).boundingBox();
  await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction((n) => document.querySelectorAll('.react-flow__edge').length >= n, edgesBefore + 1, { timeout: 5000 });
}
const node = (id) => page.locator(`.react-flow__node[data-id="${id}"]`);
async function waitRun(id, label) {
  await page.waitForTimeout(300);
  await page.waitForFunction((i) => !document.querySelector(`.react-flow__node[data-id="${i}"] .run.running`), id, { timeout: 600_000 });
  if (await node(id).locator('.run.error').count()) throw new Error(`${label}: ${await node(id).locator('.run.error').innerText()}`);
}

// ---- process 1: compose pipeline, upload corpus, specify embedding settings, encode
const corpus = await drop('corpus', 0, 0);
const encoder = await drop('encoder', 0, 330);
const ex1 = await drop('explorer', 400, 0);
await node(corpus).getByText('Use sample corpus').click();
await node(corpus).getByText('76 documents').waitFor();
await connect(corpus, encoder);
await connect(encoder, ex1);
log('p1 compose: corpus → encoder → explorer');
await node(encoder).getByRole('button', { name: /Encode documents/ }).click();
await waitRun(encoder, 'encode');
await node(encoder).getByText('76 documents embedded').waitFor();
log('p1 model_1 translate: documents embedded');

// ---- process 4: lexical search (no question mark)
await node(ex1).locator('.query input').fill('ventilation');
await node(ex1).getByRole('button', { name: 'Search' }).click();
await node(ex1).getByText(/documents contain the text/).waitFor();
log('p4 lexical:', await node(ex1).locator('.summary').innerText());

// ---- process 2: question-based retrieval
await node(ex1).locator('.query input').fill('How is SARS-CoV-2 transmitted between people?');
await node(ex1).getByRole('button', { name: 'Retrieve' }).click();
await waitRun(ex1, 'retrieve');
await node(ex1).getByText(/documents above/).waitFor();
log('p2 retrieval:', await node(ex1).locator('.summary').innerText());

// ---- process 3: threshold chart + change threshold
await node(ex1).getByRole('button', { name: /Show threshold chart/ }).click();
await node(ex1).locator('.threshold svg').waitFor();
const before3 = await node(ex1).locator('.summary').innerText();
await node(ex1).locator('.settings input[type=number]').first().fill('0.7');
log('p3 threshold:', before3, '→', await node(ex1).locator('.summary').innerText());
await node(ex1).locator('.settings input[type=number]').first().fill('0.45');
await page.screenshot({ path: shots + '/1-retrieval.png' });

// ---- process 5: categorize
const cat1 = await drop('categorizer', 900, 0);
await connect(ex1, cat1);
await node(cat1).locator('input').nth(1).fill('What is the route of transmission?');
await node(cat1).getByRole('button', { name: /Categorize/ }).click();
await waitRun(cat1, 'categorize');
await node(cat1).locator('.category').first().waitFor();
log('p5 categories:', (await node(cat1).locator('.cat-name').allInnerTexts()).join(' | '));

// ---- process 6: select a category, refine with another explorer + categorizer
await node(cat1).locator('.cat-head input[type=checkbox]').first().check();
const ex2 = await drop('explorer', 1400, 0);
const cat2 = await drop('categorizer', 1900, 0);
await connect(cat1, ex2);
await connect(ex2, cat2);
await node(ex2).locator('.query input').fill('What setting or environment was studied?');
await node(ex2).locator('.settings input[type=number]').first().fill('0.3');
await node(ex2).getByRole('button', { name: 'Retrieve' }).click();
await waitRun(ex2, 'retrieve 2');
log('p6 refined retrieval:', await node(ex2).locator('.summary').innerText());
await node(cat2).locator('input').nth(1).fill('What setting or environment was studied?');
await node(cat2).locator('select').selectOption('3');
await node(cat2).getByRole('button', { name: /Categorize/ }).click();
await waitRun(cat2, 'categorize 2');
log('p6 nested categories:', (await node(cat2).locator('.cat-name').allInnerTexts()).join(' | '));

// ---- process 7: mapper + lasso → linked explorer
const mapper = await drop('mapper', 0, 760);
const ex3 = await drop('explorer', 460, 760);
await connect(encoder, mapper);
await connect(mapper, ex3);
await node(mapper).getByRole('button', { name: /Map documents/ }).click();
await waitRun(mapper, 'map');
const box = await node(mapper).locator('.scatter svg').boundingBox();
await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1);
await page.mouse.down();
for (const [fx, fy] of [[0.6, 0.1], [0.6, 0.6], [0.1, 0.6], [0.1, 0.12]]) await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy, { steps: 6 });
await page.mouse.up();
log('p7 lasso:', await node(mapper).locator('.row .muted').innerText(), '| linked explorer:', await node(ex3).locator('.summary').innerText());

// ---- process 8: flow explorer
const flow = await drop('flow', 1400, 760);
await node(flow).locator('select').nth(0).selectOption(cat1);
await node(flow).locator('select').nth(1).selectOption(cat2);
await node(flow).locator('.sankey svg').waitFor();
await node(flow).locator('.flow-node rect').first().click();
log('p8 flow selection:', await node(flow).locator('.summary').innerText());
const [dl] = await Promise.all([page.waitForEvent('download'), node(flow).getByRole('button', { name: 'Export CSV' }).click()]);
log('p8 exported', dl.suggestedFilename());
await page.screenshot({ path: shots + '/2-full-pipeline.png' });

// ---- process 9: save
await page.getByRole('button', { name: 'Save pipeline' }).click();
await page.locator('.modal input').fill('walkthrough pipeline');
const [saved] = await Promise.all([page.waitForEvent('download'), page.locator('.modal').getByRole('button', { name: 'Save' }).click()]);
log('p9 saved', saved.suggestedFilename());

// ---- process 10: clear, reload page, load, run all
await page.getByRole('banner').getByRole('button', { name: 'Clear', exact: true }).click();
await page.waitForFunction(() => !document.querySelector('.react-flow__node'));
await page.reload();
await page.getByRole('button', { name: 'Load pipeline' }).click();
await page.locator('.plist').getByText('walkthrough pipeline').click();
await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length === 9);
log('p10 restored', await page.locator('.react-flow__node').count(), 'components,', await page.locator('.react-flow__edge').count(), 'links');
await page.getByRole('button', { name: /Run pipeline/ }).click();
await page.waitForTimeout(500);
await page.waitForFunction(() => document.querySelector('.toolbar .btn')?.textContent?.includes('Run pipeline'), null, { timeout: 600_000 });
log('p10 re-run:', await node(cat2).locator('.summary').innerText().catch(() => 'n/a'));
await page.screenshot({ path: shots + '/3-restored.png' });
await browser.close();
