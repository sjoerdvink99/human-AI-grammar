// End-to-end walkthrough of every process against the running app (real model calls).
// Usage: node walkthrough.mjs [baseUrl]   (requires the backend serving frontend/dist)
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const BASE = process.argv[2] ?? 'http://127.0.0.1:8000'
const SHOTS = path.resolve('shots')
mkdirSync(SHOTS, { recursive: true })
const exe = process.env.CHROME_PATH ?? path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell')
const browser = await chromium.launch({ executablePath: existsSync(exe) ? exe : undefined })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
const T = 240_000
const log = (...a) => console.log('✓', ...a)

async function idle() {
  await page.waitForSelector('button.primary:has-text("Send")', { timeout: T })
  const err = await page.$('main > .error')
  if (err) console.log('  app error:', await err.textContent())
}
const steps = async () => (await page.$$eval('.steps li', (els) => els.map((e) => `${e.className}: ${e.textContent}`)))
async function send(mode, text) {
  await page.click(`.mode-toggle button:has-text("${mode}")`)
  await page.fill('.prompt-row textarea', text)
  await page.click('button.primary')
  await page.waitForTimeout(300)
  await idle()
  console.log('  steps:', (await steps()).join(' | '))
}
const markCount = () => page.$$eval('.chart-view svg path, .chart-view svg .mark-symbol path, .chart-view svg .mark-rect path', (e) => e.length)

await page.goto(BASE)

// Process 1
await page.click('text=Sample: stocks')
await page.waitForSelector('.tag.sem', { timeout: T })
log('P1 summarize dataset:', await page.textContent('.data-panel p.small'))

// Process 6 + 7 (forced): corrupt the first generated spec and the repair reply.
let genCalls = 0
await page.route('**/api/chart/generate', async (route) => {
  const res = await route.fetch()
  const body = await res.json()
  genCalls++
  if (genCalls === 1) body.spec_text = body.spec_text.replaceAll('"price"', '"Price"') // unknown field → tool_2 fails
  await route.fulfill({ response: res, json: body })
})
await page.route('**/api/chart/repair', async (route) => {
  const res = await route.fetch()
  const body = await res.json()
  body.spec_text = '{ not json' // force process 7 (retry original prompt)
  await route.fulfill({ response: res, json: body })
})

// Process 2 (+6, +7)
await send('New chart', 'line chart of price over time, colored by symbol')
await page.waitForSelector('.chart-view svg', { timeout: T })
log('P2 generate initial visualization; P6 repair and P7 retry steps above; generate calls =', genCalls)
await page.unroute('**/api/chart/generate')
await page.unroute('**/api/chart/repair')
await page.screenshot({ path: `${SHOTS}/1-initial.png` })

// Process 4 + 10: edit that creates a data-transform widget
await send('Edit chart', 'only show AAPL and MSFT')
await page.waitForSelector('.widget-card', { timeout: T })
log('P4 edit + widget:', await page.textContent('.widget-card .widget-title'), '| switch present:', !!(await page.$('.switch-row')))
console.log('  rows note:', await page.textContent('main .chart-area .muted').catch(() => '(none)'))
await page.screenshot({ path: `${SHOTS}/2-edit-widget.png` })

// Process 10/11: interact with the transform widget
const boxes = await page.$$('.widget-card .widget-body input[type=checkbox]')
if (boxes.length) {
  const before = await page.textContent('main .chart-area .muted').catch(() => '')
  await boxes[boxes.length - 1].click()
  await page.waitForTimeout(1200)
  log('P10/P11 widget transform:', before, '→', await page.textContent('main .chart-area .muted').catch(() => '(none)'))
}
// Process 12: toggle
const sw = await page.$('.switch-row input')
if (sw) {
  await sw.click()
  await page.waitForTimeout(800)
  log('P12 disabled transform → rows note:', await page.$('main .chart-area .muted') ? await page.textContent('main .chart-area .muted') : '(all rows)')
  await sw.click()
  await page.waitForTimeout(800)
}

// Process 4 + 8: a visual edit widget
await send('Edit chart', 'make the lines thicker')
const cards = await page.$$('.widget-card')
log('P4 second widget:', await cards[cards.length - 1].$eval('.widget-title', (e) => e.textContent))
const last = cards[cards.length - 1]
const slider = await last.$('input[type=range], input[type=number]')
if (slider) {
  const specBefore = await page.$eval('.spec-details pre', (e) => e.textContent).catch(() => '')
  await slider.evaluate((el) => { el.value = String(Number(el.max || 10) || 10); el.dispatchEvent(new Event('input', { bubbles: true })) })
  await page.waitForTimeout(1200)
  const specAfter = await page.$eval('.spec-details pre', (e) => e.textContent).catch(() => '')
  log('P8 widget refine: spec changed =', specBefore !== specAfter)
}
console.log('  widget errors:', await page.$$eval('.widget-card .error', (e) => e.map((x) => x.textContent)))
await page.screenshot({ path: `${SHOTS}/3-two-widgets.png` })

// Process 5 + 9: explicitly requested widget
const n = (await page.$$('.widget-card')).length
await send('Request widget', 'a dropdown to switch the mark between line, point and area')
const cards2 = await page.$$('.widget-card')
log('P5 requested widget installed:', cards2.length > n)
const sel = await cards2[cards2.length - 1].$('select')
if (sel) {
  const opts = await sel.$$eval('option', (o) => o.map((x) => x.value))
  await sel.selectOption(opts[opts.length - 1])
  await page.waitForTimeout(1200)
  log('P9 requested widget edit: mark now', await page.$eval('.spec-details pre', (e) => JSON.parse(e.textContent).mark))
}
console.log('  widget errors:', await page.$$eval('.widget-card .error', (e) => e.map((x) => x.textContent)))
await page.screenshot({ path: `${SHOTS}/4-requested.png` })

// Process 3: import an existing visualization
await page.click('text=Import a Vega-Lite spec with inline data')
await page.fill('.import-box textarea', JSON.stringify({
  data: { values: [{ fruit: 'apple', count: 12 }, { fruit: 'banana', count: 7 }, { fruit: 'cherry', count: 19 }] },
  mark: 'bar', encoding: { x: { field: 'fruit', type: 'nominal' }, y: { field: 'count', type: 'quantitative' } },
}))
await page.click('.import-box button:has-text("Import")')
await page.waitForSelector('.tag.sem', { timeout: T })
await page.waitForSelector('.chart-view svg', { timeout: T })
await idle()
log('P3 import:', (await steps()).join(' | '), '| marks:', await markCount())
await page.screenshot({ path: `${SHOTS}/5-import.png` })

await browser.close()
