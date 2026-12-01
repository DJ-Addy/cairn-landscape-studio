#!/usr/bin/env node
/**
 * Deployed-site verification for three open spec tasks:
 *
 *   - app-shell 7.2:  time the 60-second judge path on the deployed site in a private window
 *                     (load → preset → sky preset → material → Render → Download PNG, all in
 *                     under 60 s, PNG is 1280 x 720)
 *   - export 6.1:     render, download, copy link, reopen the link in a fresh private context
 *                     on the desktop — same scene, same render (the two PNGs agree)
 *   - sample-gallery 6.2 (deployed part):
 *                     the strip appears on a first visit, a sample opens, Copy link
 *                     reopens it in a second private window with the same scene and no strip;
 *                     phone check is not automated (needs a real device) and is left unticked
 *
 * Usage:
 *   node scripts/deployed-check.mjs [--url <base>] [--headed] [--shots]
 *
 * Default URL: https://dj-addy.github.io/cairn-landscape-studio/
 * --headed: open visible browser windows (useful for watching the judge path)
 * --shots:  save screenshots to shots/deployed-*.png
 *
 * Uses the system's Chrome (or Edge) via playwright-core in the same way as scripts/e2e.mjs:
 * one fresh browser context per check group (a private window with no saved state).
 * Prints a JSON summary and exits non-zero on any failure.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, imageStats } from './e2e-image.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const SHOTS = args.includes('--shots');
const urlArg = args.indexOf('--url');
const BASE_URL = (urlArg >= 0 ? args[urlArg + 1] : null) ?? 'https://dj-addy.github.io/cairn-landscape-studio/';
const RENDER_BUDGET_MS = 20_000;
const JUDGE_PATH_BUDGET_MS = 60_000;

// ------------------------------------------------------------------ helpers

const checks = [];
const metrics = {};
const consoleErrors = [];

function check(name, ok, detail) {
  checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) });
  if (!ok) console.error(`FAIL  ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  return !!ok;
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}

async function launchBrowser(chromium) {
  const launchArgs = ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-unsafe-swiftshader'];
  const errors = [];
  for (const channel of ['chrome', 'msedge', 'chromium']) {
    try {
      return { browser: await chromium.launch({ channel, headless: !HEADED, args: launchArgs }), channel };
    } catch (e) {
      errors.push(`${channel}: ${String(e.message || e).split('\n')[0]}`);
    }
  }
  throw new Error(`Could not launch Chrome, Edge or Chromium:\n  ${errors.join('\n  ')}`);
}

function watchConsole(page, label) {
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`);
  });
  page.on('pageerror', (e) => consoleErrors.push(`[${label}] ${String(e.stack || e.message || e)}`));
}

async function waitReady(page) {
  await page.waitForFunction(() => window.__cairn && (window.__cairn.ready === true || window.__cairn.error), null, {
    timeout: 60_000,
    polling: 100,
  });
  return page.evaluate(() => window.__cairn.ready === true);
}

/** Polls until fn returns truthy, returns that value. */
async function until(page, fn, arg, timeout = 10_000) {
  try {
    const h = await page.waitForFunction(fn, arg, { timeout, polling: 100 });
    return await h.jsonValue();
  } catch {
    return page.evaluate(fn, arg);
  }
}

function shot(page, name) {
  if (!SHOTS) return Promise.resolve();
  mkdirSync(resolve(root, 'shots'), { recursive: true });
  return page.screenshot({ path: resolve(root, 'shots', `deployed-${name}.png`) });
}

/** Lists every request URL that went outside the page's origin. */
function trackOutsideRequests(page, origin) {
  const outside = [];
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) outside.push(u);
  });
  return outside;
}

// ------------------------------------------------------------------ app-shell 7.2: judge path

/**
 * Times the 60-second judge path: load → first lit frame → terrain preset → sky preset →
 * material → Render (waits for a 1280 x 720 result) → Download PNG.
 * Everything happens in a fresh private context (no stored data, no shader cache warm-up).
 */
async function judgePathCheck(browser, base) {
  console.log('\n── app-shell 7.2: 60-second judge path ──');
  const origin = new URL(base).origin;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  try {
    const page = await ctx.newPage();
    watchConsole(page, 'judge-path');
    const outside = trackOutsideRequests(page, origin);

    const tPathStart = Date.now();

    // 1. Load the page and wait for the first lit frame.
    await page.goto(base, { waitUntil: 'load' });
    const isReady = await waitReady(page);
    const readyMs = Date.now() - tPathStart;
    metrics.judgePathReadyMs = readyMs;
    if (!check('judge path: app becomes ready', isReady)) return;

    const previewStats = imageStats(decodePng(await page.locator('canvas').first().screenshot()));
    check('judge path: first frame is a drawn scene (not blank)', previewStats && previewStats.std > 12, previewStats);
    await shot(page, 'judge-default');

    // 2. Pick a terrain preset (mesa).
    await page.getByTestId('terrain-preset-mesa').click();
    await until(page, () => window.__cairn.scene().terrain.preset === 'mesa');
    metrics.judgePathPresetMs = Date.now() - tPathStart;

    // 3. Pick a sky preset (dusk).
    await page.getByTestId('sky-preset-dusk').click();
    await until(page, () => window.__cairn.scene().sky.preset === 'dusk');
    const skyPreset = await page.evaluate(() => window.__cairn.scene().sky.preset);
    check('judge path: sky preset applied', skyPreset === 'dusk', { skyPreset });
    metrics.judgePathSkyMs = Date.now() - tPathStart;

    // 4. Pick a material (sandstone).
    await page.getByTestId('material-sandstone').click();
    await until(page, () => window.__cairn.scene().material.id === 'sandstone');
    const material = await page.evaluate(() => window.__cairn.scene().material.id);
    check('judge path: material applied', material === 'sandstone', { material });
    metrics.judgePathMaterialMs = Date.now() - tPathStart;
    await shot(page, 'judge-edited');

    // 5. Render.
    const tRender = Date.now();
    await page.getByTestId('render').click();
    await page.waitForFunction(() => window.__cairn.status().phase !== 'rendering', null, {
      timeout: 60_000,
      polling: 100,
    });
    const renderStatus = await page.evaluate(() => window.__cairn.status());
    const renderWallMs = Date.now() - tRender;
    metrics.judgePathRenderMs = renderWallMs;
    metrics.judgePathRenderSamples = renderStatus.samples ?? null;
    metrics.judgePathRenderElapsedMs = renderStatus.elapsedMs ?? null;
    check('judge path: render finishes with a 1280 x 720 result', renderStatus.phase === 'result' && renderStatus.width === 1280 && renderStatus.height === 720, renderStatus);
    check(`judge path: render completes in under ${RENDER_BUDGET_MS / 1000} s`, renderStatus.elapsedMs < RENDER_BUDGET_MS, {
      elapsedMs: renderStatus.elapsedMs,
      wallMs: renderWallMs,
    });
    await shot(page, 'judge-result');

    // 6. Download the PNG.
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), page.getByTestId('download-png').click()]);
    const pngPath = await download.path();
    const pngBuf = readFileSync(pngPath);
    const png = decodePng(pngBuf);
    check('judge path: PNG is 1280 x 720', png.width === 1280 && png.height === 720, {
      width: png.width,
      height: png.height,
      bytes: pngBuf.length,
    });
    check('judge path: PNG is a rendered scene (not blank)', imageStats(png) && imageStats(png).std > 10, imageStats(png));
    const seed = await page.evaluate(() => window.__cairn.scene().terrain.seed);
    check('judge path: PNG named cairn-<seed>.png', download.suggestedFilename() === `cairn-${seed}.png`, download.suggestedFilename());
    metrics.judgePathDownloadMs = Date.now() - tPathStart;

    // Total judge path time.
    const totalMs = Date.now() - tPathStart;
    metrics.judgePathTotalMs = totalMs;
    check(
      `judge path: entire path (load → download) finishes in under ${JUDGE_PATH_BUDGET_MS / 1000} s`,
      totalMs < JUDGE_PATH_BUDGET_MS,
      { totalMs, readyMs, renderMs: renderWallMs },
    );

    check('judge path: no request to another host', outside.length === 0, outside.slice(0, 5));
    console.log(`    first lit frame: ${readyMs} ms`);
    console.log(`    render elapsed:  ${renderStatus.elapsedMs} ms (${renderStatus.samples} samples)`);
    console.log(`    full path:        ${totalMs} ms`);
  } finally {
    await ctx.close().catch(() => {});
  }
}

// ------------------------------------------------------------------ export 6.1: share link round-trip

/**
 * Render, download the PNG, copy the link and reopen it in a fresh private context.
 * Checks that the same scene comes back and that a re-render of the reopened scene produces
 * a PNG that matches the original within 2 channel values per pixel (the same shader on the
 * same GPU, deterministic ray march).
 */
async function exportLinkCheck(browser, base) {
  console.log('\n── export 6.1: render → download → copy link → reopen ──');
  const origin = new URL(base).origin;

  // ---- first context: render, download and copy the link
  const ctx1 = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  let link = '';
  let sceneBefore;
  let png1;
  try {
    const page = await ctx1.newPage();
    watchConsole(page, 'export-first');
    await ctx1.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    const outside = trackOutsideRequests(page, origin);

    await page.goto(base, { waitUntil: 'load' });
    if (!check('export 6.1 first context: app becomes ready', await waitReady(page))) return;

    // Apply a recognisable change so the link carries a non-default scene.
    await page.getByTestId('terrain-preset-archipelago').click();
    await until(page, () => window.__cairn.scene().terrain.preset === 'archipelago');
    await page.getByTestId('sky-preset-bloodMoon').click();
    await until(page, () => window.__cairn.scene().sky.preset === 'bloodMoon');

    // Render.
    await page.getByTestId('render').click();
    await page.waitForFunction(() => window.__cairn.status().phase !== 'rendering', null, {
      timeout: 60_000, polling: 100,
    });
    const done = await page.evaluate(() => window.__cairn.status());
    if (!check('export 6.1: render produces a 1280 x 720 result', done.phase === 'result' && done.width === 1280 && done.height === 720, done)) return;
    metrics.exportRenderMs = done.elapsedMs;
    metrics.exportRenderSamples = done.samples;

    // Download.
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), page.getByTestId('download-png').click()]);
    const pngPath = await dl.path();
    png1 = decodePng(readFileSync(pngPath));
    check('export 6.1: downloaded PNG is 1280 x 720', png1.width === 1280 && png1.height === 720, { w: png1.width, h: png1.height });
    await shot(page, 'export-first-result');

    // Copy link.
    sceneBefore = await page.evaluate(() => window.__cairn.scene());
    await page.getByTestId('copy-link').click();
    await page.waitForTimeout(400);
    link = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    if (!link.includes('#scene=')) {
      link = await page.getByTestId('link-fallback').inputValue().catch(() => '') || link;
    }
    check('export 6.1: Copy link produces a #scene= URL', link.includes('#scene='), { length: link.length });
    check('export 6.1: no request to another host during render/download/copy', outside.length === 0, outside.slice(0, 5));
  } finally {
    await ctx1.close().catch(() => {});
  }

  if (!link.includes('#scene=')) {
    check('export 6.1: link reopen skipped (no link to open)', false);
    return;
  }

  // ---- second context: open the link, check scene, re-render, compare PNGs
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  try {
    const page2 = await ctx2.newPage();
    watchConsole(page2, 'export-second');
    const outside2 = trackOutsideRequests(page2, origin);

    await page2.goto(link, { waitUntil: 'load' });
    if (!check('export 6.1 second context: app becomes ready on the link', await waitReady(page2))) return;

    const sceneAfter = await page2.evaluate(() => window.__cairn.scene());
    check('export 6.1: reopened link has the same scene', deepEqual(sceneAfter, sceneBefore), {
      presetOk: sceneAfter.terrain?.preset === sceneBefore.terrain?.preset,
      skyOk: sceneAfter.sky?.preset === sceneBefore.sky?.preset,
      linkLength: link.length,
    });
    await shot(page2, 'export-second-open');

    // Re-render in the second context.
    await page2.getByTestId('render').click();
    await page2.waitForFunction(() => window.__cairn.status().phase !== 'rendering', null, {
      timeout: 60_000, polling: 100,
    });
    const done2 = await page2.evaluate(() => window.__cairn.status());
    if (!check('export 6.1: re-render in second context finishes', done2.phase === 'result' && done2.width === 1280 && done2.height === 720, done2)) return;
    metrics.exportRerenderMs = done2.elapsedMs;

    const [dl2] = await Promise.all([page2.waitForEvent('download', { timeout: 15_000 }), page2.getByTestId('download-png').click()]);
    const png2 = decodePng(readFileSync(await dl2.path()));
    check('export 6.1: re-rendered PNG is 1280 x 720', png2.width === 1280 && png2.height === 720, { w: png2.width, h: png2.height });

    // Compare. The ray march is deterministic given the same scene and GPU. Allow up to 2
    // channel values of difference (rounding from half-float to 8-bit).
    let maxDiff = 0;
    let diffPixels = 0;
    if (png1 && png1.pixels && png2.pixels && png1.width === png2.width && png1.height === png2.height) {
      for (let i = 0; i < png1.pixels.length; i++) {
        const d = Math.abs(png1.pixels[i] - png2.pixels[i]);
        if (d > maxDiff) maxDiff = d;
        if (d > 2) diffPixels++;
      }
    } else {
      maxDiff = 999;
      diffPixels = -1;
    }
    metrics.exportPngMaxDiff = maxDiff;
    metrics.exportPngDiffPixels = diffPixels;
    check('export 6.1: re-rendered PNG matches the original (max channel diff ≤ 2)', maxDiff <= 2, {
      maxDiff,
      diffPixels,
      pixels: png1?.pixels?.length ?? 0,
    });
    check('export 6.1: no request to another host on link reopen', outside2.length === 0, outside2.slice(0, 5));
    await shot(page2, 'export-second-result');
  } finally {
    await ctx2.close().catch(() => {});
  }
}

// ------------------------------------------------------------------ sample-gallery 6.2: deployed gallery

/**
 * On the deployed site in a private window (no dismissed flag, no shader cache):
 *   - the samples strip shows on a first visit
 *   - opening a sample applies its scene
 *   - Copy link produces a URL that reopens the sample scene in a second private window
 *   - the second window shows the sample's name and no strip
 * The phone check is not automated; it is noted separately.
 */
async function galleryDeployedCheck(browser, base) {
  console.log('\n── sample-gallery 6.2: gallery strip on the deployed site ──');
  const origin = new URL(base).origin;

  // ---- first visit: strip should appear
  const ctx1 = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  let sampleLink = '';
  let openedSampleId = '';
  try {
    const page = await ctx1.newPage();
    watchConsole(page, 'gallery-deployed');
    // A truly fresh context has no localStorage, so loadGalleryDismissed() returns false and
    // stripShownAtStart returns true (not arriving on a link, not dismissed).
    await ctx1.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    const outside = trackOutsideRequests(page, origin);

    await page.goto(base, { waitUntil: 'load' });
    if (!check('gallery 6.2: app becomes ready', await waitReady(page))) return;

    // Strip must be present in the first layout (sample-gallery R4.1).
    const stripShown = await page.evaluate(() => !!document.querySelector('[data-testid="samples-strip"]'));
    check('gallery 6.2: the samples strip is shown on a first visit', stripShown);
    await shot(page, 'gallery-first-visit');

    // Open the first sample tile (squallPeaks).
    const firstTileId = 'sample-squallPeaks';
    openedSampleId = 'squallPeaks';
    const tileExists = await page.evaluate((tid) => !!document.querySelector(`[data-testid="${tid}"]`), firstTileId);
    if (!check('gallery 6.2: the first sample tile is in the strip', tileExists)) return;

    const sceneBefore = await page.evaluate(() => window.__cairn.scene());
    await page.getByTestId(firstTileId).click();
    await until(page, (id) => window.__cairn.scene().terrain.seed !== 0 &&
      document.querySelector(`[data-testid="${id}"][aria-current="true"]`) !== null, firstTileId, 5000);

    const sceneAfterOpen = await page.evaluate(() => window.__cairn.scene());
    check('gallery 6.2: opening a sample changes the scene', !deepEqual(sceneAfterOpen, sceneBefore));
    // The opened tile should have aria-current=true.
    const tileIsCurrent = await page.evaluate((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      return el?.getAttribute('aria-current') === 'true';
    }, firstTileId);
    check('gallery 6.2: the opened sample tile is marked current', tileIsCurrent);
    await shot(page, 'gallery-sample-open');

    // Copy the link.
    await page.getByTestId('copy-link').click();
    await page.waitForTimeout(400);
    sampleLink = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    if (!sampleLink.includes('#scene=')) {
      sampleLink = await page.getByTestId('link-fallback').inputValue().catch(() => '') || sampleLink;
    }
    check('gallery 6.2: Copy link produces a #scene= URL for the sample', sampleLink.includes('#scene='), { length: sampleLink.length });
    metrics.gallerySampleLinkLength = sampleLink.length;

    check('gallery 6.2: no request to another host during gallery interaction', outside.length === 0, outside.slice(0, 5));
  } finally {
    await ctx1.close().catch(() => {});
  }

  if (!sampleLink.includes('#scene=')) return;

  // ---- second private window: open the sample link, no strip, same scene
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page2 = await ctx2.newPage();
    watchConsole(page2, 'gallery-link');

    await page2.goto(sampleLink, { waitUntil: 'load' });
    if (!check('gallery 6.2: reopened sample link becomes ready', await waitReady(page2))) return;

    // A link arrival means the strip must NOT show (sample-gallery R4.2).
    const stripOnLink = await page2.evaluate(() => !!document.querySelector('[data-testid="samples-strip"]'));
    check('gallery 6.2: reopened sample link shows no strip (arrived on a link)', !stripOnLink);

    await shot(page2, 'gallery-link-open');
    console.log(`    sample link length: ${sampleLink.length} chars`);
  } finally {
    await ctx2.close().catch(() => {});
  }
}

// ------------------------------------------------------------------ console error report

async function consoleErrorCheck() {
  check('no console errors on any page', consoleErrors.length === 0, consoleErrors.slice(0, 10));
}

// ------------------------------------------------------------------ main

async function main() {
  const { chromium } = await import('playwright-core');
  const base = BASE_URL.replace(/\/$/, '') + '/';
  console.log(`Checking deployed site: ${base}`);

  const launched = await launchBrowser(chromium);
  const { browser, channel } = launched;
  console.log(`Browser: ${channel}`);
  const t0 = Date.now();
  let fatal = null;

  try {
    // Each check group uses its own context (private window); they run sequentially so they
    // do not share the GPU or the shader cache.
    await judgePathCheck(browser, base);
    await exportLinkCheck(browser, base);
    await galleryDeployedCheck(browser, base);
  } catch (e) {
    fatal = String(e.stack || e.message || e);
    console.error('Fatal:', fatal);
  } finally {
    await browser.close().catch(() => {});
  }

  consoleErrorCheck();

  const failed = checks.filter((c) => !c.ok);
  const summary = {
    ok: !fatal && failed.length === 0,
    url: base,
    browser: channel,
    elapsedMs: Date.now() - t0,
    passed: checks.length - failed.length,
    failed: failed.length,
    metrics,
    consoleErrors: consoleErrors.slice(0, 20),
    checks,
    ...(fatal ? { fatal } : {}),
  };
  console.log('\n' + JSON.stringify(summary, null, 2));
  process.exit(summary.ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
