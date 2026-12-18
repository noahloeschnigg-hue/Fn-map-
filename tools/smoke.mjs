// Smoke test: builds nothing, serves the project with Vite, loads it in headless Chromium,
// optionally runs a scripted action, takes a screenshot and prints console errors.
// Usage: node tools/smoke.mjs [outfile.png] [--seconds=6] [--eval="js run in page after load"] [--keys="KeyW:2000,Space:200"]
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith('--')) || '/tmp/vespera-smoke.png';
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const seconds = Number(opt('seconds', '6'));
const evalJs = opt('eval', '');
const keys = opt('keys', '');

const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
await page.goto(url);
await page.waitForTimeout(seconds * 1000);
if (evalJs) {
  try { console.log('eval result:', JSON.stringify(await page.evaluate(evalJs))); }
  catch (e) { errors.push('[eval] ' + e.message); }
}
for (const k of keys.split(',').filter(Boolean)) {
  const [key, ms] = k.split(':');
  await page.keyboard.down(key); await page.waitForTimeout(Number(ms || 300)); await page.keyboard.up(key);
}
if (keys) await page.waitForTimeout(500);
const fps = await page.evaluate(() => new Promise((res) => {
  let n = 0; const t0 = performance.now();
  const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(n / 2); };
  requestAnimationFrame(f);
}));
const info = await page.evaluate(() => {
  const g = window.__game; if (!g) return { game: false };
  return {
    mode: g.state.mode,
    systems: g.systems.map((s) => s.name + (s._broken ? ' (BROKEN)' : '')),
    services: [...g.services.keys()],
    drawCalls: g.renderer?.info?.render?.calls, triangles: g.renderer?.info?.render?.triangles,
  };
});
await page.screenshot({ path: out });
console.log(JSON.stringify({ url, screenshot: out, fpsHeadlessSoftwareGL: fps, ...info }, null, 2));
console.log(errors.length ? 'CONSOLE ERRORS/WARNINGS:\n' + [...new Set(errors)].slice(0, 40).join('\n') : 'No console errors.');
await browser.close();
await server.close();
