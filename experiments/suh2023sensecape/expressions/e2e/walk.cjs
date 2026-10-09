// End-to-end walkthrough of every process. Needs a running server (`npm start`) and Playwright:
//   NODE_PATH=/path/to/node_modules CHROME=/path/to/chrome node e2e/walk.cjs
const { chromium } = require('playwright');
const path = require('path');
const shot = (p, n) => p.screenshot({ path: path.join(__dirname, 'shots', `${n}.png`) });
const log = (...a) => console.log('✔', ...a);

(async () => {
  require('fs').mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  p.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await p.goto(process.env.URL || 'http://localhost:8787');
  await p.evaluate(() => localStorage.clear());
  await p.reload();
  const T = 180000;

  // P1
  await p.locator('.tnode textarea').first().fill('Why is the sky blue?');
  log('P1 node text');
  // P2
  await p.locator('.tnode-head').first().click();
  await p.getByRole('button', { name: /Ask/ }).click();
  await p.locator('.answer').first().waitFor({ timeout: T });
  log('P2 response');
  // P7 + P14
  await p.waitForFunction(() => !document.body.innerText.includes('abstracting…'), null, { timeout: T });
  await p.waitForFunction(() => document.body.innerText.includes('auto-named'), null, { timeout: T });
  log('P7 abstractions, P14 title =', await p.locator('.title-input').inputValue());
  // P9 manual levels
  for (const lv of ['Lines', 'Summary', 'Keywords']) {
    await p.locator('.levels').getByRole('button', { name: lv, exact: true }).click();
    await p.locator(`.answer.level-${lv.toLowerCase()}`).waitFor();
  }
  await shot(p, '1-keywords');
  log('P9 manual level');
  // P8 auto via zoom
  await p.locator('.levels').getByRole('button', { name: 'Auto (zoom)' }).click();
  for (let i = 0; i < 6; i++) await p.locator('.react-flow__controls-zoomout').click();
  await p.waitForTimeout(400);
  log('P8 zoomed level:', await p.locator('.answer').first().getAttribute('class'), await p.locator('.zoom').innerText());
  await shot(p, '2-zoomed-out');
  await p.locator('.react-flow__controls-fitview').click();
  await p.locator('.levels').getByRole('button', { name: 'Full', exact: true }).click();
  // P6 follow-up
  await p.locator('.followup input').fill('Why are sunsets red?');
  await p.locator('.followup input').press('Enter');
  await p.locator('.followup-q').waitFor();
  await p.waitForFunction(() => document.querySelectorAll('.answer').length >= 2, null, { timeout: T });
  log('P6 follow-up');
  // P10 extract span
  await p.evaluate(() => {
    const el = document.querySelector('.answer p');
    const r = document.createRange();
    r.setStart(el.firstChild, 0); r.setEnd(el.firstChild, Math.min(40, el.firstChild.length));
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    el.closest('.answer').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await p.getByRole('button', { name: /Extract to node/ }).click();
  await p.locator('.origin-extracted').waitFor();
  log('P10 extracted');
  // P11 explain extracted
  await p.locator('.origin-extracted .tnode-head').click();
  await p.getByRole('button', { name: /Explain/ }).click();
  await p.locator('.origin-explanation').first().waitFor({ timeout: T });
  log('P11 extracted explanation');
  // P3/P4/P5 on the chat node
  const chat = p.locator('.tnode.chat .tnode-head').first();
  for (const [btn, cls] of [['Explain', 'explanation'], ['Questions', 'question'], ['Subtopics', 'subtopic']]) {
    const before = await p.locator(`.origin-${cls}`).count();
    await chat.click();
    await p.locator('.node-toolbar').getByRole('button', { name: new RegExp(btn) }).click();
    await p.waitForFunction(([c, n]) => document.querySelectorAll(`.origin-${c}`).length > n, [cls, before], { timeout: T });
    log(`${btn} → ${(await p.locator(`.origin-${cls}`).count()) - before} node(s)`);
  }
  await p.locator('.react-flow__controls-fitview').click();
  await p.waitForTimeout(300);
  await shot(p, '3-canvas');
  // P12 drag
  const ext = p.locator('.react-flow__node:has(.origin-extracted)');
  const before = await ext.boundingBox();
  await p.mouse.move(before.x + 30, before.y + 8); await p.mouse.down(); await p.mouse.move(before.x + 130, before.y + 80, { steps: 5 }); await p.mouse.up();
  const after = await ext.boundingBox();
  log('P12 drag moved by', Math.round(after.x - before.x), Math.round(after.y - before.y));
  // P21 copy two subtopic nodes
  const subs = p.locator('.react-flow__node:has(.origin-subtopic) .tnode-head');
  await subs.nth(0).click(); await subs.nth(1).click({ modifiers: ['Shift'] });
  await p.getByRole('button', { name: /Copy \(2\)/ }).click();
  log('P21 copied 2');
  // P15 dive into a subtopic
  await subs.nth(2).click();
  await p.locator('.node-toolbar').getByRole('button', { name: /Dive in/ }).click();
  await p.waitForFunction(() => document.querySelectorAll('.origin-subtopic').length >= 3, null, { timeout: T });
  log('P15 dive → canvas', await p.locator('.title-input').inputValue(), 'subtopics', await p.locator('.origin-subtopic').count());
  // P21 paste into child
  await p.locator('.react-flow__pane').click({ button: 'right', position: { x: 200, y: 600 } });
  await p.getByRole('button', { name: /Paste 2 node/ }).click();
  log('P21 pasted; nodes now', await p.locator('.react-flow__node').count());
  await p.locator('.react-flow__controls-fitview').click();
  await shot(p, '4-child');
  // P16 custom child
  await p.locator('.tree-row.active').getByTitle('Add a sub-canvas with your own topic').click();
  await p.locator('.tree input[placeholder="Subtopic…"]').fill('My custom subtopic');
  await p.locator('.tree input[placeholder="Subtopic…"]').press('Enter');
  await p.locator('.tree-name', { hasText: 'My custom subtopic' }).waitFor();
  log('P16 custom child');
  // P17 generated child
  const n0 = await p.locator('.tree-row').count();
  await p.locator('.tree-row.active').getByTitle('Let the model propose a sub-canvas topic').click();
  await p.waitForFunction((n) => document.querySelectorAll('.tree-row').length > n, n0, { timeout: T });
  log('P17 generated child; rows', await p.locator('.tree-row').count());
  // P18 parent
  await p.locator('input[placeholder="Broader topic…"]').fill('Atmospheric physics');
  await p.locator('input[placeholder="Broader topic…"]').press('Enter');
  log('P18 parent; active =', await p.locator('.title-input').inputValue());
  // P19 independent
  await p.locator('input[placeholder="Topic…"]').fill('Ocean colour');
  await p.locator('input[placeholder="Topic…"]').press('Enter');
  log('P19 independent');
  // P20 common parent
  await p.locator('input[placeholder="Common topic…"]').fill('Colour in nature');
  await p.locator('input[placeholder="Common topic…"]').press('Enter');
  log('P20 common parent; tree:\n' + (await p.locator('.tree').first().innerText()));
  await shot(p, '5-hierarchy');
  // P22 delete branch
  p.once('dialog', (d) => d.accept());
  const custom = p.locator('.tree-row', { hasText: 'My custom subtopic' });
  await custom.hover();
  await custom.getByTitle('Delete this canvas and its sub-canvases').click();
  log('P22 deleted; custom rows left =', await p.locator('.tree-name', { hasText: 'My custom subtopic' }).count());
  // P13 edit: delete a node with the keyboard
  await p.locator('.tree-name', { hasText: 'Ocean colour' }).click();
  const n1 = await p.locator('.react-flow__node').count();
  await p.locator('.tnode-head').first().click();
  await p.keyboard.press('Backspace');
  log('P13 deleted node:', n1, '→', await p.locator('.react-flow__node').count());
  await p.reload();
  log('persistence after reload; rows', await p.locator('.tree-row').count());
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
