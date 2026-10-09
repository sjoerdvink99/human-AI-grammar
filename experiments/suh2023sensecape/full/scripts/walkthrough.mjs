// End-to-end walkthrough of all processes in a headless browser.
// Usage: npm run dev (in another shell), then: node scripts/walkthrough.mjs [chrome-executable]
import { chromium } from 'playwright';
import fs from 'node:fs';

const exe = process.argv[2];
const out = 'walkthrough';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
const log = (...a) => console.log('✓', ...a);
const T = 180_000;

await page.goto('http://localhost:5173');
await page.evaluate(() => localStorage.clear());
await page.reload();

const nodeByText = (t) => page.locator('.react-flow__node', { hasText: t }).first();
const selectNode = async (loc) => {
  await page.keyboard.press('Escape');
  await loc.locator('.node-header').click();
};
const toolbar = (name) => page.locator('.node-toolbar button', { hasText: name }).click();

// P1 create node
await page.locator('.react-flow__pane').dblclick({ position: { x: 500, y: 200 } });
await page.locator('textarea.node-input').fill('Why is the sky blue?');
await page.keyboard.press('Enter');
await nodeByText('Why is the sky blue?').waitFor();
log('P1 node created');

// P2 prompt
const root = nodeByText('Why is the sky blue?');
await selectNode(root);
await toolbar('Prompt');
await page.locator('.response-node .turn-text').first().waitFor({ timeout: T });
log('P2 response generated');

// P3, P4, P5
await selectNode(root);
await toolbar('Explain');
await selectNode(root);
await toolbar('Questions');
await selectNode(root);
await toolbar('Subtopics');
await page.locator('.origin-explanation .node-body p').first().waitFor({ timeout: T });
log('P3 explanation');
await page.locator('.questions li').nth(24).waitFor({ timeout: T });
log('P4 questions:', await page.locator('.questions li').count());
await page.locator('.origin-subtopic').first().waitFor({ timeout: T });
log('P5 subtopics:', await page.locator('.origin-subtopic').count());

// P7 abstractions (automatic)
await page.locator('.response-node .abstraction-status .spinner').first().waitFor({ state: 'detached', timeout: T });
const resp = page.locator('.response-node').first();
await resp.locator('.levels button', { hasText: 'Summary' }).click();
await resp.locator('.summary').waitFor();
log('P9 manual level summary:', (await resp.locator('.summary').innerText()).slice(0, 80));
await resp.locator('.levels button', { hasText: 'Keywords' }).click();
log('P9 keywords:', await resp.locator('.chip').allInnerTexts());
await resp.locator('.levels button', { hasText: 'Auto' }).click();
await shot('01-canvas');

// P8 zoom
for (let i = 0; i < 4; i++) await page.locator('.react-flow__controls-zoomout').click();
await page.waitForTimeout(400);
log('P8 legend:', await page.locator('.zoom-legend').innerText(), '| classes:', await resp.locator('.turn-text').first().getAttribute('class'));
await shot('02-zoomed-out');
await page.locator('.react-flow__controls-fitview').click();
await page.waitForTimeout(400);

// P6 follow-up
await resp.locator('.followup input').fill('Then why are sunsets red?');
await resp.locator('.followup input').press('Enter');
await resp.locator('.turn').nth(1).locator('.turn-text').waitFor({ timeout: T });
log('P6 follow-up turns:', await resp.locator('.turn').count());

// P10 extract text
await resp.locator('.levels button', { hasText: 'Full' }).dispatchEvent('click');
const p = resp.locator('.turn-text p').first();
await p.scrollIntoViewIfNeeded();
await p.evaluate((el) => {
  const r = document.createRange();
  const t = el.firstChild;
  r.setStart(t, 0);
  r.setEnd(t, Math.min(60, t.textContent.length));
  const s = window.getSelection();
  s.removeAllRanges();
  s.addRange(r);
});
const box = await p.boundingBox();
await page.mouse.move(box.x + 40, box.y + 5);
await p.dispatchEvent('mouseup', { clientX: box.x + 40, clientY: box.y + 5, bubbles: true });
await page.locator('.extract-btn').click();
await page.locator('.origin-extracted').first().waitFor();
log('P10 extracted:', await page.locator('.origin-extracted .node-body').first().innerText());

// P11 explain extracted
await selectNode(page.locator('.react-flow__node:has(.origin-extracted)').first());
await toolbar('Explain');
await page.locator('.origin-explanation').nth(1).locator('.node-body p').first().waitFor({ timeout: T });
log('P11 extracted explanation');

// P12 move a node
const ext = page.locator('.react-flow__node:has(.origin-extracted)').first();
const b1 = await ext.boundingBox();
await page.mouse.move(b1.x + 30, b1.y + 8);
await page.mouse.down();
await page.mouse.move(b1.x + 130, b1.y + 108, { steps: 5 });
await page.mouse.up();
const b2 = await ext.boundingBox();
log('P12 moved by', Math.round(b2.x - b1.x), Math.round(b2.y - b1.y));

// P13 group two subtopic nodes, connect
await page.keyboard.press('Escape');
const subs = page.locator('.react-flow__node:has(.origin-subtopic)');
await subs.nth(0).locator('.node-header').click();
await subs.nth(1).locator('.node-header').click({ modifiers: ['Shift'] });
await page.locator('.canvas-actions button', { hasText: 'Group' }).click();
await page.locator('.group-node').waitFor();
log('P13 group created');
const edgesBefore = await page.locator('.react-flow__edge').count();
const srcHandle = page.locator('.react-flow__node:has(.origin-extracted) .react-flow__handle-bottom').first();
const tgtHandle = subs.nth(2).locator('.react-flow__handle-top');
await srcHandle.dragTo(tgtHandle);
log('P13 edges', edgesBefore, '->', await page.locator('.react-flow__edge').count());

// P14 topic
await page.waitForFunction(() => !document.querySelector('.breadcrumbs .current')?.textContent?.includes('Untitled'), null, { timeout: T });
log('P14 canvas topic:', await page.locator('.breadcrumbs .current').innerText());
await shot('03-organized');

// P15 dive into a subtopic
const diveTarget = subs.nth(3);
const diveText = await diveTarget.locator('.node-body').innerText();
await diveTarget.locator('.node-header').dblclick();
await page.locator('.origin-topic').waitFor();
await page.locator('.origin-subtopic').nth(2).waitFor({ timeout: T });
log('P15 dived into', diveText, '-> subtopics', await page.locator('.origin-subtopic').allInnerTexts());
await shot('04-child-canvas');

// P21 copy from parent, paste into child
await page.locator('.breadcrumbs button').first().click();
await page.waitForTimeout(500);
await page.keyboard.press('Escape');
await root.locator('.node-header').click();
await page.locator('.react-flow__node:has(.response-node)').first().locator('.node-header').click({ modifiers: ['Shift'] });
await page.locator('.canvas-actions button', { hasText: 'Copy' }).click();
await page.locator('.tree-label', { hasText: diveText }).click();
await page.waitForTimeout(500);
await page.locator('.canvas-actions button', { hasText: 'Paste' }).click();
await page.locator('.response-node').waitFor();
log('P21 pasted; edges in child:', await page.locator('.react-flow__edge').count());

// P16 custom subtopic
const H = (t) => page.locator('.h-actions button', { hasText: t }).click();
await H('Custom subtopic');
await page.locator('.h-form input').fill('Polarization');
await page.locator('.h-form button[type=submit]').click();
log('P16 active canvas:', await page.locator('.breadcrumbs').innerText());
// P17 generated subtopic
await H('Generated subtopic');
await page.waitForFunction(() => !document.querySelector('.h-actions .spinner'), null, { timeout: T });
log('P17 active canvas:', await page.locator('.breadcrumbs').innerText());
// P18 broad topic
await H('Broad topic');
await page.locator('.h-form input').fill('Physics of light');
await page.locator('.h-form button[type=submit]').click();
// P19 new hierarchy
await H('New hierarchy');
await page.locator('.h-form input').fill('Ocean color');
await page.locator('.h-form button[type=submit]').click();
// P20 connect
await H('Connect hierarchies');
await page.locator('.h-form input[type=text], .h-form input:not([type])').last().fill('Color in nature');
await page.locator('.h-form button[type=submit]').click();
log('P18-20 tree:\n' + (await page.locator('.tree').innerText()));
await shot('05-hierarchy');
// P22 prune
await page.locator('.tree-label[title="Polarization"]').click();
page.once('dialog', (d) => d.accept());
await H('Delete branch');
await page.waitForTimeout(300);
log('P22 Polarization gone:', !(await page.locator('.tree').innerText()).includes('Polarization'));

await browser.close();
