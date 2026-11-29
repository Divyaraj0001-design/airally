/**
 * AirAlly demo recorder — drives the LIVE deployed site with Playwright at 1920x1080 and records video.
 *
 *   cd scripts/demo && npm install && npx playwright install chromium
 *   npx tsx record.ts            # headless
 *   DEMO_HEADED=1 npx tsx record.ts   # watch it run
 *
 * Output (out/ is git-ignored):
 *   out/raw/recording.webm   the raw screen recording
 *   out/raw/scenes.json      scene + "waiting for AI" timestamps (build.mjs uses them to trim dead time)
 *   scripts/demo/audit/*.png one screenshot per scene + timings.json (how long each AI call really took)
 *
 * No mocked data: every number on screen comes from the real backend + Groq. No keys or secrets are used.
 * Override with env: DEMO_URL, DEMO_API, DEMO_CITY, DEMO_QUESTION.
 */
import { chromium, type Locator, type Page } from 'playwright';
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const RAW = join(ROOT, 'out', 'raw');
const AUDIT = join(HERE, 'audit');

const SITE = (process.env.DEMO_URL || 'https://client-iota-coral.vercel.app').replace(/\/$/, '');
const API = (process.env.DEMO_API || 'https://airally-api.onrender.com').replace(/\/$/, ''); // client/.env.production
const CITY = process.env.DEMO_CITY || 'Delhi';
const QUESTION = process.env.DEMO_QUESTION || "How is Mumbai's air right now compared to Delhi?";
const AI_TIMEOUT = 90_000;
// Groq's free tier allows ~8k tokens/min; each AI scene uses 4-5k. Let the window refill between AI scenes (removed from the video by build.mjs).
const COOLDOWN_MS = Number(process.env.DEMO_COOLDOWN_MS ?? 50_000);
const AI_SCENES = new Set(['daily-plan', 'indoor-hacks', 'alternatives', 'impact', 'chat']);

type Scene = { id: string; caption: string; start: number; end: number; fast: [number, number][]; cut: [number, number][] };
const scenes: Scene[] = [];
const timings: Record<string, number> = {};
let T0 = 0;
const clock = () => (performance.now() - T0) / 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- helpers ----------
async function warmBackend() {
  // Render's free tier sleeps after idle; wake it BEFORE recording so the video doesn't open on a cold start.
  const t = Date.now();
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${API}/api/health`, { signal: AbortSignal.timeout(20_000) });
      if (r.ok) { console.log(`backend awake after ${((Date.now() - t) / 1000).toFixed(1)}s`); return; }
    } catch { /* still waking */ }
    await sleep(3000);
  }
  throw new Error(`Backend ${API} did not wake up in time`);
}

const CURSOR_JS = `
(() => {
  if (window.__demoCursor) return; window.__demoCursor = true;
  const mk = () => {
    const d = document.createElement('div');
    d.id = '__cursor';
    d.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;left:0;top:0;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:rgba(92,148,13,.35);border:3px solid #5C940D;transition:transform .08s ease-out,background .15s;';
    document.documentElement.appendChild(d);
    addEventListener('mousemove', (e) => { d.style.left = e.clientX + 'px'; d.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', () => { d.style.transform = 'scale(.7)'; d.style.background = 'rgba(245,166,70,.6)'; }, true);
    addEventListener('mouseup', () => { d.style.transform = 'scale(1)'; d.style.background = 'rgba(92,148,13,.35)'; }, true);
  };
  if (document.documentElement) mk(); else addEventListener('DOMContentLoaded', mk);
})();`;

async function firstVisible(loc: Locator, timeout = 15_000): Promise<Locator> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const n = await loc.count();
    for (let i = 0; i < n; i++) if (await loc.nth(i).isVisible()) return loc.nth(i);
    await sleep(200);
  }
  throw new Error('no visible match for ' + loc);
}

async function moveTo(page: Page, loc: Locator) {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error('element has no box');
  const x = b.x + b.width / 2 + (Math.random() * 10 - 5);
  const y = b.y + b.height / 2 + (Math.random() * 6 - 3);
  await page.mouse.move(x, y, { steps: 28 });
  await page.waitForTimeout(220);
}
async function click(page: Page, loc: Locator) {
  await moveTo(page, loc);
  await page.mouse.down(); await page.waitForTimeout(70); await page.mouse.up();
  await page.waitForTimeout(350);
}
async function type(page: Page, loc: Locator, text: string, delay = 95) {
  await click(page, loc);
  await loc.pressSequentially(text, { delay });
}
async function scroll(page: Page, total: number, step = 60, gap = 40) {
  await page.mouse.move(1200, 620, { steps: 10 });
  for (let d = 0; d < Math.abs(total); d += step) { await page.mouse.wheel(0, Math.sign(total) * step); await page.waitForTimeout(gap); }
}
const navTo = (page: Page, label: string) => firstVisible(page.getByText(label, { exact: true }));

async function scene(page: Page, id: string, caption: string, body: () => Promise<void>) {
  const s: Scene = { id, caption, start: clock(), end: 0, fast: [], cut: [] };
  scenes.push(s);
  console.log(`▶ ${id}`);
  const fast = async (fn: () => Promise<unknown>) => { // time spent waiting for the network/AI: build.mjs speeds these up
    const a = clock();
    try { await fn(); } finally { s.fast.push([a, clock()]); timings[`${id}:wait`] = (timings[`${id}:wait`] || 0) + (clock() - a); }
  };
  (page as any).__fast = fast;
  if (AI_SCENES.has(id)) { const a = clock(); await page.waitForTimeout(COOLDOWN_MS); s.cut.push([a, clock()]); } // rate-limit cooldown: removed from the video entirely
  await body();
  s.end = clock();
  await page.screenshot({ path: join(AUDIT, `${String(scenes.length).padStart(2, '0')}-${id}.png`) });
}
const fastOf = (page: Page) => (page as any).__fast as (fn: () => Promise<unknown>) => Promise<void>;

// ---------- main ----------
async function main() {
  mkdirSync(RAW, { recursive: true }); mkdirSync(AUDIT, { recursive: true });
  for (const f of readdirSync(RAW)) rmSync(join(RAW, f), { recursive: true, force: true });

  await warmBackend();

  const browser = await chromium.launch({ headless: process.env.DEMO_HEADED !== '1' });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    recordVideo: { dir: RAW, size: { width: 1920, height: 1080 } },
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  });
  await context.addInitScript(CURSOR_JS);
  const page = await context.newPage();
  T0 = performance.now();
  let failed: unknown = null;

  try {
    // 1 — city + lifestyle input -------------------------------------------------
    await scene(page, 'onboarding', 'Your city + lifestyle in 60 seconds', async () => {
      await page.goto(SITE, { waitUntil: 'domcontentloaded' });
      await page.getByText(/Breathe smarter/i).first().waitFor();
      await page.waitForTimeout(1400);
      await type(page, page.getByPlaceholder(/search a city/i), CITY);
      const hit = page.getByRole('button', { name: new RegExp(`${CITY}.*(National Capital|India)`, 'i') }).first();
      await hit.waitFor({ timeout: 20_000 });
      await page.waitForTimeout(700);
      await click(page, hit);
      await page.waitForTimeout(500);
      await click(page, page.getByRole('button', { name: /^Continue/ }));
      // household: 1 kid, 1 adult, asthma
      await page.getByRole('button', { name: /Increase.*Kids/i }).waitFor();
      await click(page, page.getByRole('button', { name: /Increase.*Kids/i }));
      await click(page, page.getByRole('button', { name: /Increase.*Adults/i }));
      await click(page, page.getByRole('button', { name: /Asthma/i }));
      await page.waitForTimeout(500);
      await click(page, page.getByRole('button', { name: /^Continue/ }));
      // lifestyle: two-wheeler commute
      await click(page, page.getByRole('radio', { name: /Two-wheeler/i }));
      await page.waitForTimeout(600);
      await click(page, page.getByRole('button', { name: /Get Started/i }));
    });

    // 2 — AQI context ----------------------------------------------------------------
    await scene(page, 'dashboard', 'Live AQI, explained by AI', async () => {
      await fastOf(page)(() => page.getByText(/Why is air quality poor today/i).waitFor({ timeout: AI_TIMEOUT }));
      await fastOf(page)(() => page.getByText(/AI explanation generated by Groq/i).waitFor({ timeout: AI_TIMEOUT }));
      await page.waitForTimeout(3200);
      await scroll(page, 520); await page.waitForTimeout(1800);
      await scroll(page, 520); await page.waitForTimeout(1800);
      await scroll(page, -1040, 80, 25); await page.waitForTimeout(500);
    });

    // 3 — low-emission daily routine -------------------------------------------------
    await scene(page, 'daily-plan', 'A low-emission routine built from the real forecast', async () => {
      await click(page, await navTo(page, 'Daily Plan'));
      await fastOf(page)(() => page.getByText(/Best Outdoor Windows/i).waitFor({ timeout: AI_TIMEOUT }));
      await page.waitForTimeout(2600);
      await scroll(page, 560); await page.waitForTimeout(2200);
      await scroll(page, 560); await page.waitForTimeout(2200);
    });

    // 4 — indoor air hacks ------------------------------------------------------------
    await scene(page, 'indoor-hacks', 'Indoor air hacks tailored to your home', async () => {
      await click(page, await navTo(page, 'Indoor Hacks'));
      await fastOf(page)(() => page.getByText(/Ranked actions/i).first().waitFor({ timeout: AI_TIMEOUT }));
      await page.waitForTimeout(2200);
      await scroll(page, 640); await page.waitForTimeout(2600);
    });

    // 5 — sustainable alternatives ----------------------------------------------------
    await scene(page, 'alternatives', 'Sustainable swaps with real places nearby', async () => {
      await click(page, await navTo(page, 'Alternatives'));
      await fastOf(page)(() => page.getByText(/Nearby:/i).first().waitFor({ timeout: AI_TIMEOUT }));
      await page.waitForTimeout(2200);
      await scroll(page, 420); await page.waitForTimeout(2600);
    });

    // 6 — impact of your choice ----------------------------------------------------------
    await scene(page, 'impact', 'The impact of each choice, with the math shown', async () => {
      await click(page, await navTo(page, 'Impact'));
      await page.getByText(/Before/i).first().waitFor({ timeout: AI_TIMEOUT });
      await page.waitForTimeout(2200);
      await scroll(page, 520); await page.waitForTimeout(1800);
      const explain = page.getByRole('button', { name: /Explain in plain language/i });
      await click(page, explain);
      await fastOf(page)(() => page.getByText(/Next step/i).first().waitFor({ timeout: AI_TIMEOUT }));
      await scroll(page, 260); await page.waitForTimeout(3600);
    });

    // 7 — follow-up question: GenAI, not hardcoded ------------------------------------
    await scene(page, 'chat', 'Ask anything. Answers are live GenAI, not canned', async () => {
      await click(page, await navTo(page, 'AI Chat'));
      const box = page.getByLabel('Message');
      await box.waitFor();
      await page.waitForTimeout(1200);
      await type(page, box, QUESTION, 55);
      await page.waitForTimeout(500);
      await page.keyboard.press('Enter');
      await fastOf(page)(() => page.getByText(/Fetching live AQI/i).first().waitFor({ timeout: AI_TIMEOUT }));
      await page.waitForTimeout(1200);
      // streaming answer: wait until the text stops changing
      const answer = page.locator('.chat-md').last();
      let prev = '', stable = 0; const t0 = Date.now();
      while (stable < 2500 && Date.now() - t0 < AI_TIMEOUT) {
        const cur = (await answer.textContent().catch(() => '')) || '';
        if (cur.length > 150 && cur === prev) stable += 250; else stable = 0;
        prev = cur; await page.waitForTimeout(250);
      }
      await page.waitForTimeout(2500);
    });
  } catch (e) {
    failed = e;
    console.error('✖ recording failed:', (e as Error).message);
    await page.screenshot({ path: join(AUDIT, 'error.png') }).catch(() => {});
  }

  const tEnd = clock();
  if (scenes.length && !scenes[scenes.length - 1].end) scenes[scenes.length - 1].end = tEnd;
  await context.close();
  const vid = readdirSync(RAW).find((f) => f.endsWith('.webm'));
  if (vid) renameSync(join(RAW, vid), join(RAW, 'recording.webm'));
  await browser.close();

  writeFileSync(join(RAW, 'scenes.json'), JSON.stringify({ siteUrl: SITE, tEnd, scenes }, null, 2));
  writeFileSync(join(AUDIT, 'timings.json'), JSON.stringify({ secondsWaitingForNetworkOrAI: timings, scenes: scenes.map((s) => ({ id: s.id, seconds: +(s.end - s.start).toFixed(1) })) }, null, 2));
  console.log(failed ? '\nPartial recording saved — see audit/error.png' : `\n✔ recorded ${tEnd.toFixed(1)}s → out/raw/recording.webm`);
  if (failed) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
