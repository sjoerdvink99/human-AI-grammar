// End-to-end walkthrough of all four processes in a headless browser (dev only).
// Usage: start the server, then  PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/e2e.mjs [url]
// It renders a synthetic chair photo, loads it as the camera feed, and drives the UI.
import { writeFileSync, mkdirSync } from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const URL = process.argv[2] || 'http://localhost:5173/';
const OUT = new globalThis.URL('../.tmp/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
page.on('console', (m) => m.type() === 'error' && errors.push('console ' + m.text()));
await page.goto(URL);
await page.waitForTimeout(1500);

const dataUrl = await page.evaluate(async () => {
  const THREE = await import('three');
  const { buildModel } = await import('/js/models.js');
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(800, 600);
  const s = new THREE.Scene(); s.background = new THREE.Color('#d8d2c8');
  s.add(new THREE.HemisphereLight('#fff', '#888', 1.5)); const d = new THREE.DirectionalLight('#fff', 1.5); d.position.set(2, 4, 3); s.add(d);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: '#9a7b5a' })); floor.rotation.x = -Math.PI / 2; s.add(floor);
  const W = '#6b4a2b';
  const chair = buildModel([
    { s: 'box', d: [0.45, 0.05, 0.45], p: [0, 0.45, 0], c: W },
    { s: 'box', d: [0.45, 0.5, 0.04], p: [0, 0.72, -0.2], c: W },
    { s: 'box', d: [0.04, 0.45, 0.04], p: [0.2, 0.22, 0.2], c: W }, { s: 'box', d: [0.04, 0.45, 0.04], p: [-0.2, 0.22, 0.2], c: W },
    { s: 'box', d: [0.04, 0.45, 0.04], p: [0.2, 0.22, -0.2], c: W }, { s: 'box', d: [0.04, 0.45, 0.04], p: [-0.2, 0.22, -0.2], c: W }]);
  chair.position.set(0, 0, -2.4); chair.rotation.y = 0.5; s.add(chair);
  const cam = new THREE.PerspectiveCamera(60, 4 / 3, 0.05, 50); cam.position.set(0, 1.4, 0); cam.rotation.order = 'YXZ'; cam.rotation.x = -0.5;
  r.render(s, cam); return r.domElement.toDataURL('image/png');
});
writeFileSync(`${OUT}/chair.png`, Buffer.from(dataUrl.split(',')[1], 'base64'));

// Process 1
await page.setInputFiles('.nofeed input[type=file]', `${OUT}/chair.png`);
await page.waitForTimeout(500);
await page.click('text=Recognize object');
await page.waitForSelector('.class-out .tag', { timeout: 120000, state: 'attached' });
console.log('object_class:', await page.textContent('.class-out'));
console.log('proxy_recommendations:', await page.$$eval('.panel section:first-of-type .card .card-name', (n) => n.map((x) => x.textContent)));
await page.click('.panel section:first-of-type .card');
const box = await page.$eval('canvas.overlay', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
await page.mouse.click(box.x + box.w * 0.5, box.y + box.h * 0.62);
await page.waitForTimeout(300);

// Process 2
await page.click('.cards.small .card:has-text("Potion")');
await page.mouse.click(box.x + box.w * 0.3, box.y + box.h * 0.7);
await page.waitForTimeout(300);
await page.click('.cards.small .card:has-text("Wooden table")');
await page.mouse.click(box.x + box.w * 0.75, box.y + box.h * 0.6);
await page.waitForTimeout(300);
await page.keyboard.press('r'); await page.keyboard.press('=');
await page.mouse.move(box.x + box.w * 0.75, box.y + box.h * 0.52);
await page.mouse.down(); await page.mouse.move(box.x + box.w * 0.8, box.y + box.h * 0.55, { steps: 5 }); await page.mouse.up();
await page.screenshot({ path: `${OUT}/build.png` });
console.log('scene:', await page.textContent('.footer .muted'));
console.log('selected:', await page.textContent('.sel-panel'));

// Process 3
await page.click('text=Finish → Start VR');
await page.waitForTimeout(800);
console.log('tasks:', await page.$$eval('.tasks li', (n) => n.map((x) => x.textContent)));
await page.keyboard.down('w'); await page.waitForTimeout(1300); await page.keyboard.up('w');
console.log('prompt:', await page.textContent('.prompt'));
await page.keyboard.press('e');
await page.waitForFunction(() => document.querySelector('.tasks li.done'), null, { timeout: 120000 });
console.log('after interact:', await page.$$eval('.tasks li', (n) => n.map((x) => x.textContent)), '|', await page.textContent('.pip-status'));
console.log('log:', await page.textContent('.hud-bl'));
await page.screenshot({ path: `${OUT}/play.png` });

// Process 4
await page.click('[data-mode=sandbox]');
await page.fill('.search', 'space'); await page.waitForTimeout(800);
await page.click('.sandbox-left .card:has-text("Pilot seat")');
await page.click('.sandbox-left .card:has-text("Planet")');
const selects = await page.$$('.sel-row select');
await selects[0].selectOption('interactable'); await selects[1].selectOption('scene');
await page.fill('textarea', 'Space station escape');
await page.click('text=Compose theme');
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/sandbox.png` });
await page.click('text=Use in Build');
await page.waitForTimeout(800);
console.log('library after theme:', await page.$$eval('.cards.small .card-name', (n) => n.map((x) => x.textContent)));
console.log('scene:', await page.textContent('.footer .muted'));
await page.screenshot({ path: `${OUT}/build-themed.png` });
console.log('ERRORS:', errors);
await browser.close();
