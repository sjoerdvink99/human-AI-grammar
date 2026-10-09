// Browser click-through of all five processes. Run a mock server first:
//   DATA_DIR=/tmp/sx-ui MOCK_MODELS=1 PORT=5197 npm start
// then: node test/ui.mjs   (needs the `playwright` package resolvable)
import { chromium } from 'playwright';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 1000 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:5197/');
await p.fill('input[name=clientName]', 'UI test'); await p.click('text=Start new session');
await p.fill('#f-nightmare_text', 'I am falling from a tall tower into dark water and nobody hears me.');
await p.click('text=Condense & extract elements');
await p.waitForSelector('[data-field=selected_elements]');
await p.click('[data-field=selected_elements] >> nth=0');
await p.click('[data-id=afraid]');
await p.fill('#f-associations', 'Fear of heights since childhood'); await p.click('[data-field=associations]');
await p.fill('#f-waking_triggers', 'Exams'); await p.click('[data-field=waking_triggers]');
await p.click('text=Continue to reprocessing');
await p.click('text=Suggest positive changes');
await p.waitForSelector('[data-field=selected_changes]'); await p.click('[data-field=selected_changes] >> nth=0');
await p.fill('#f-reprocess_instruction', 'Instead of falling I glide down gently'); await p.click('[data-field=reprocess_instruction]');
await p.click('text=Develop ending & generate images');
await p.waitForSelector('.tile img', { timeout: 20000 });
await p.click('text=Refine with feedback');
await p.fill('#f-image_feedback', 'More sunlight please'); await p.click('text=Revise prompt & regenerate');
await p.waitForFunction(() => document.querySelectorAll('.round').length === 2 && !document.querySelector('.tile.pending'), null, { timeout: 20000 });
await p.click('button:has-text("Client is satisfied")'); console.log('after', await p.evaluate(() => document.querySelector('main h2').textContent + location.hash));
console.log(await p.evaluate(() => document.querySelector('main h2').textContent + ' | ' + document.querySelectorAll('.tile').length + ' ' + document.querySelector('.tile')?.outerHTML.slice(0,200)));
await p.click('button.tile >> nth=0');
await p.click('text=Write meditation script');
await p.waitForSelector('.script');
await p.check('#review-approved'); await p.click('text=Save review');
await p.waitForSelector('button:has-text("Start meditation view")');
await p.click('button:has-text("Start meditation view")'); await p.waitForSelector('.meditation'); await p.click('text=Close');
await p.click('[data-field=review_emotions][data-id=calm]');
await p.click('text=After the session: picture book');
await p.click('text=Create picture book');
await p.waitForSelector('text=Open picture book', { timeout: 20000 });
console.log('OK', await p.evaluate(() => location.hash));
await p.screenshot({ path: '.shots/ui-p5.png' }); await b.close();
