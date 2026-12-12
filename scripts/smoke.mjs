// Browser smoke test: loads the demo, checks tree-sitter + Monaco work, runs stage 1 step 1, reloads, checks the session.
import puppeteer from 'puppeteer-core';
const url = process.argv[2] ?? 'http://localhost:5178/';
const shot = process.argv[3];
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--window-size=1440,900'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
await page.goto(url, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.removeItem('arch-lab:demo'));
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.al-root .monaco-editor', { timeout: 20000 });
const info = async () => page.evaluate(() => ({
  stage: document.querySelector('.al-stage-select')?.selectedOptions[0]?.textContent,
  outputs: [...document.querySelectorAll('.al-btab')].map((b) => b.textContent),
  step: document.querySelector('.al-step.al-current')?.textContent,
  tabs: [...document.querySelectorAll('.al-tab-open')].map((t) => t.textContent),
  checks: [...document.querySelectorAll('.al-side-panel .al-check')].map((c) => c.className.replace('al-check ', '') + ' ' + c.querySelector('.al-check-label')?.textContent),
  console: [...document.querySelectorAll('.al-console .al-line')].map((l) => l.textContent).slice(0, 12),
}));
console.log('loaded', JSON.stringify(await info()));
// terminal: flutter pub add dio (the pub step opens on the Terminal tab)
await page.evaluate(() => [...document.querySelectorAll('.al-btab')].find((b) => /terminal|سطر/i.test(b.textContent))?.click());
await page.waitForSelector('.al-term-input');
await page.type('.al-term-input', 'flutter pub add dio');
await page.keyboard.press('Enter');
await new Promise((r) => setTimeout(r, 300));
console.log('terminal', await page.$eval('.al-term-out', (e) => e.textContent));
await page.click('.al-run');
await new Promise((r) => setTimeout(r, 800));
console.log('after run', JSON.stringify(await info()));
// next step -> model; type a solution into Monaco
await page.evaluate(() => [...document.querySelectorAll('.al-side-panel .al-primary')].find((b) => b.textContent.includes('→'))?.click());
await new Promise((r) => setTimeout(r, 500));
const model = `class UserModel {\n  final String id;\n  final String name;\n  final String email;\n  const UserModel({required this.id, required this.name, required this.email});\n  factory UserModel.fromJson(Map<String, dynamic> json) => UserModel(id: json['id'] as String, name: json['name'] as String, email: json['email'] as String);\n}\n`;
await page.evaluate((src) => window.__setCode(src), model);
await new Promise((r) => setTimeout(r, 600));
await page.click('.al-run');
await new Promise((r) => setTimeout(r, 800));
console.log('model step', JSON.stringify(await info()));
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.al-root .monaco-editor', { timeout: 20000 });
await new Promise((r) => setTimeout(r, 500));
console.log('after reload', JSON.stringify(await info()));
console.log('installed after reload:', await page.evaluate(() => JSON.parse(localStorage.getItem('arch-lab:demo')).installed));
// flow panel
await page.click('.al-run');
await new Promise((r) => setTimeout(r, 500));
await page.evaluate(() => [...document.querySelectorAll('.al-btab')].find((b) => /flow|المسار/i.test(b.textContent))?.click());
await new Promise((r) => setTimeout(r, 2500));
console.log('flow', await page.evaluate(() => ({ nodes: document.querySelectorAll('.al-flow .al-node').length, caption: document.querySelector('.al-flow-caption')?.textContent })));
if (shot) await page.screenshot({ path: shot });
// flow="none": the Flow tab goes away, nothing else breaks
await page.evaluate(() => document.getElementById('lab').setAttribute('flow', 'none'));
await new Promise((r) => setTimeout(r, 300));
await page.evaluate(() => [...document.querySelectorAll('.al-btab-more')].forEach((b) => b.click()));
await new Promise((r) => setTimeout(r, 200));
console.log('flow=none tabs', await page.evaluate(() => [...document.querySelectorAll('.al-btab')].map((b) => b.textContent)));
await page.click('.al-run');
await new Promise((r) => setTimeout(r, 600));
console.log('flow=none run', JSON.stringify((await info()).checks));
await page.evaluate(() => document.getElementById('lab').removeAttribute('flow'));
await page.evaluate(() => document.getElementById('lab').setAttribute('locale', 'ar'));
await new Promise((r) => setTimeout(r, 800));
if (shot) await page.screenshot({ path: shot.replace('.png', '-ar.png') });
console.log('errors', errors.filter((e) => !/favicon/.test(e)).slice(0, 15));
await browser.close();
