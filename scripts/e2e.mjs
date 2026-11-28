#!/usr/bin/env node
/**
 * End-to-end test of the PRD's core flow, driven through the real interface.
 *
 * Starts its own Vite dev server, opens the app in the system's Chrome (or Edge) on the real
 * GPU via playwright-core, and walks the judge's path with the data-testids: preset, randomize,
 * sculpt, sky dome, sky presets, haze, material, water, render (coarse to fine, 1280 x 720,
 * under 20 s), PNG download, share link round trip, cancel, undo and redo, and the shared link
 * opened at phone size. It also measures the live preview frame rate while orbiting.
 *
 * Usage: node scripts/e2e.mjs [--headed] [--shots]   (--shots saves screenshots to shots/e2e-*.png)
 * Prints a JSON summary; exit code 0 only when every check passed.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const HEADED = args.has('--headed');
const SHOTS = args.has('--shots');

const RENDER_BUDGET_MS = 20_000;
const PREVIEW_FPS_BUDGET = 30;

// ------------------------------------------------------------------ small helpers

const checks = [];
const metrics = {};
const consoleErrors = [];

function check(name, ok, detail) {
  checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) });
  if (!ok) console.error(`FAIL ${name}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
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

/** Minimal PNG decoder (8-bit greyscale, RGB or RGBA, not interlaced): enough to inspect screenshots. */
function decodePng(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((b, i) => buf[i] === b)) throw new Error('not a PNG');
  let off = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  let bitDepth = 0;
  let interlace = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  if (bitDepth !== 8 || !channels || interlace !== 0) return { width, height, pixels: null, channels: 0 };
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = v & 255;
    }
  }
  return { width, height, channels, pixels: out };
}

/** Mean luminance and its standard deviation: a blank or single-colour frame has a tiny deviation. */
function imageStats(png) {
  const { pixels, channels } = png;
  if (!pixels) return null;
  let n = 0;
  let sum = 0;
  let sum2 = 0;
  for (let i = 0; i < pixels.length; i += channels * 7) {
    const l = channels >= 3 ? 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2] : pixels[i];
    sum += l;
    sum2 += l * l;
    n++;
  }
  const mean = sum / n;
  return { mean: Math.round(mean * 10) / 10, std: Math.round(Math.sqrt(Math.max(0, sum2 / n - mean * mean)) * 10) / 10 };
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
    if (m.type() === 'error') consoleErrors.push(`${label}: ${m.text()}`);
  });
  page.on('pageerror', (e) => consoleErrors.push(`${label}: ${String(e.stack || e.message || e)}`));
}

async function shot(page, name) {
  if (!SHOTS) return;
  mkdirSync(resolve(root, 'shots'), { recursive: true });
  await page.screenshot({ path: resolve(root, 'shots', `e2e-${name}.png`) });
}

/** Polls a function in the page until it returns a truthy value; returns that value (or the last one). */
async function until(page, fn, arg, timeout = 5000) {
  try {
    const handle = await page.waitForFunction(fn, arg, { timeout, polling: 50 });
    return await handle.jsonValue();
  } catch {
    return page.evaluate(fn, arg);
  }
}

// ------------------------------------------------------------------ the flow

async function run(browser, base) {
  const origin = base.replace(/\/$/, '');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const page = await ctx.newPage();
  watchConsole(page, 'desktop');
  const tid = (id) => page.getByTestId(id);
  const scene = () => page.evaluate(() => window.__cairn.scene());
  const status = () => page.evaluate(() => window.__cairn.status());
  const heights = () => page.evaluate(() => window.__cairn.heights());
  const frames = () => page.evaluate(() => window.__cairn.frames());

  // 1. Open the URL: a lit default scene with a live preview.
  const tLoad = Date.now();
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__cairn && (window.__cairn.ready === true || window.__cairn.error), null, {
    timeout: 45_000,
    polling: 50,
  });
  metrics.readyMs = Date.now() - tLoad;
  const cairn = await page.evaluate(() => ({ ready: window.__cairn.ready, error: window.__cairn.error ?? null }));
  if (!check('app becomes ready', cairn.ready === true, cairn)) return;
  const canvasBox = await page.locator('canvas').first().boundingBox();
  const firstFrame = imageStats(decodePng(await page.locator('canvas').first().screenshot()));
  check('default scene preview is drawn (not blank)', firstFrame && firstFrame.std > 12, { canvasBox, ...firstFrame });
  await shot(page, 'default');

  const vp = await tid('viewport').boundingBox();
  const cx = vp.x + vp.width / 2;
  const cy = vp.y + vp.height / 2;

  // 2. Terrain preset, then randomize.
  let h0 = await heights();
  await tid('terrain-preset-mesa').click();
  let s = await until(page, () => window.__cairn.scene().terrain.preset === 'mesa' && window.__cairn.scene());
  let h1 = await heights();
  const mesaView = await page.evaluate(async () => (await import('/src/app/presetViews.ts')).PRESET_VIEWS.mesa);
  check('terrain preset: mesa selected, heightmap rebuilt and view framed for it', s?.terrain?.preset === 'mesa' && h1 !== h0 && s.camera.pitch === mesaView.pitch && s.camera.distance === mesaView.distance, {
    preset: s?.terrain?.preset,
    camera: s?.camera,
  });

  const seed0 = s.terrain.seed;
  await tid('randomize').click();
  s = await until(page, (seed) => window.__cairn.scene().terrain.seed !== seed && window.__cairn.scene(), seed0);
  const h2 = await heights();
  check('randomize: new seed, same preset, new heightmap', s.terrain.seed !== seed0 && s.terrain.preset === 'mesa' && h2 !== h1, {
    seed0,
    seed1: s.terrain.seed,
  });

  // 3. Sculpt: raise tool, drag across the viewport.
  await tid('tool-raise').click();
  const before = await heights();
  await page.mouse.move(cx - 90, cy + 30);
  await page.waitForTimeout(50);
  await page.mouse.down();
  for (let i = 1; i <= 30; i++) await page.mouse.move(cx - 90 + i * 6, cy + 30 + Math.sin(i / 4) * 14);
  await page.mouse.up();
  s = await until(page, () => window.__cairn.scene().terrain.strokes.length === 1 && window.__cairn.scene());
  const afterSculpt = await heights();
  const stroke = s.terrain.strokes[0];
  check('sculpt: one raise stroke recorded and the heightmap changed', s.terrain.strokes.length === 1 && afterSculpt !== before, {
    strokes: s.terrain.strokes.length,
    mode: stroke?.mode,
    dabs: stroke ? stroke.points.length / 2 : 0,
    checksumDelta: Math.round((afterSculpt - before) * 1000) / 1000,
  });
  check('sculpt: raise added material', afterSculpt > before && stroke?.mode === 'raise');
  await page.mouse.move(cx + 40, cy - 20);
  await page.waitForTimeout(100);
  await shot(page, 'sculpt');

  // 4. Undo and redo (buttons and keyboard): the heightmap follows exactly.
  await tid('undo').click();
  s = await until(page, () => window.__cairn.scene().terrain.strokes.length === 0 && window.__cairn.scene());
  const undone = await heights();
  check('undo removes the stroke and restores the heightmap', s.terrain.strokes.length === 0 && undone === before);
  await tid('redo').click();
  s = await until(page, () => window.__cairn.scene().terrain.strokes.length === 1 && window.__cairn.scene());
  check('redo brings the stroke back exactly', s.terrain.strokes.length === 1 && (await heights()) === afterSculpt);
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('Control+z');
  const kUndo = await until(page, () => window.__cairn.scene().terrain.strokes.length === 0);
  await page.keyboard.press('Control+y');
  const kRedo = await until(page, () => window.__cairn.scene().terrain.strokes.length === 1);
  check('keyboard undo (Ctrl+Z) and redo (Ctrl+Y)', kUndo === true && kRedo === true);

  // 5. Live preview frame rate while orbiting at 1440 x 900.
  await tid('tool-orbit').click();
  const cam0 = (await scene()).camera;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const f0 = await frames();
  const p0 = await page.evaluate(() => performance.now());
  for (let i = 0; i < 150; i++) await page.mouse.move(cx + Math.sin(i / 18) * 180, cy + Math.cos(i / 23) * 40);
  const f1 = await frames();
  const p1 = await page.evaluate(() => performance.now());
  await page.mouse.up();
  const cam1 = (await scene()).camera;
  const orbitFps = ((f1 - f0) * 1000) / (p1 - p0);
  const gpuMs = await page.evaluate(() => window.__cairn.previewMs());
  metrics.previewOrbitFps = Math.round(orbitFps * 10) / 10;
  metrics.previewGpuMs = Math.round(gpuMs * 100) / 100;
  metrics.previewCanvas = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    return { width: c.width, height: c.height, cssWidth: c.clientWidth, cssHeight: c.clientHeight };
  });
  check('orbit drag moves the camera', cam1.yaw !== cam0.yaw || cam1.pitch !== cam0.pitch, { cam0, cam1 });
  check(`preview keeps >= ${PREVIEW_FPS_BUDGET} fps while orbiting`, orbitFps >= PREVIEW_FPS_BUDGET, {
    fps: metrics.previewOrbitFps,
    gpuMs: metrics.previewGpuMs,
  });
  await tid('reset-view').click();

  // 6. Sky: drag the sun on the dome, then the three PRD presets.
  const sun0 = (await scene()).sky.sun;
  const dome = await tid('sky-dome').boundingBox();
  const dx = dome.x + dome.width / 2;
  const dy = dome.y + dome.height / 2;
  await page.mouse.move(dx + dome.width * 0.15, dy + dome.height * 0.1);
  await page.mouse.down();
  await page.mouse.move(dx - dome.width * 0.2, dy - dome.height * 0.18, { steps: 8 });
  await page.mouse.up();
  const sun1 = (await scene()).sky.sun;
  check('sky dome drag moves the sun', sun1.azimuth !== sun0.azimuth || sun1.elevation !== sun0.elevation, { sun0, sun1 });

  // A preset's suggested sun is composed for the default view and follows the camera.
  const suggested = await page.evaluate(async () => {
    const presets = await import('/src/sky/presets.ts');
    const { suggestedSun } = await import('/src/app/skySun.ts');
    const camera = window.__cairn.scene().camera;
    return Object.fromEntries(
      Object.entries(presets.SKY_PRESETS).map(([k, v]) => [k, { sun: suggestedSun(k, camera), haze: v.suggested.haze }]),
    );
  });
  for (const id of ['dusk', 'storm', 'bloodMoon']) {
    await tid(`sky-preset-${id}`).click();
    const sky = await until(page, (want) => window.__cairn.scene().sky.preset === want && window.__cairn.scene().sky, id);
    check(`sky preset ${id} applies its sun and haze`, sky.preset === id && deepEqual(sky.sun, suggested[id].sun) && sky.haze === suggested[id].haze, sky);
    await page.waitForTimeout(120);
    await shot(page, `sky-${id}`);
  }

  // 7. Haze slider: click near 70 % of the track.
  const hazeBox = await tid('haze').boundingBox();
  await tid('haze').click({ position: { x: hazeBox.width * 0.7, y: hazeBox.height / 2 } });
  const haze = (await scene()).sky.haze;
  check('haze slider sets the haze', Math.abs(haze - 0.7) < 0.08 && haze !== suggested.bloodMoon.haze, { haze });

  // 8. Material.
  const prevMaterial = (await scene()).material.id;
  await tid('material-sandstone').click();
  check('material sandstone selected', (await scene()).material.id === 'sandstone');
  await tid('undo').click();
  const mUndo = (await scene()).material.id;
  await tid('redo').click();
  const mRedo = (await scene()).material.id;
  check('undo and redo a material change', mUndo === prevMaterial && mRedo === 'sandstone', { prevMaterial, mUndo, mRedo });

  // 9. Water: toggle, then set the level (which also switches it on).
  const w0 = (await scene()).water;
  await tid('water-toggle').click();
  const w1 = (await scene()).water;
  check('water toggle flips the water plane', w1.enabled === !w0.enabled, { w0, w1 });
  if (w1.enabled) {
    await tid('water-toggle').click();
  }
  const levelBox = await tid('water-level').boundingBox();
  await tid('water-level').click({ position: { x: levelBox.width * 0.3, y: levelBox.height / 2 } });
  const w2 = (await scene()).water;
  check('water level slider sets the level and turns water on', w2.enabled === true && Math.abs(w2.level - 0.3) < 0.06 && w2.level !== w0.level, w2);
  await page.waitForTimeout(150);
  await shot(page, 'edited');

  // 10. Render: coarse blocks to a clean frame, 1280 x 720, under 20 s.
  await page.evaluate(() => {
    const log = [];
    window.__stageLog = log;
    const tick = () => {
      const st = window.__cairn.status();
      const key = st.phase === 'rendering' ? st.stage : st.phase;
      if (log.length === 0 || log[log.length - 1].stage !== key) log.push({ stage: key, t: Math.round(performance.now()) });
      if (st.phase !== 'result' && log.length < 64) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const tRender = Date.now();
  await tid('render').click();
  await page.waitForTimeout(1200);
  const midText = await tid('render-status').textContent().catch(() => null);
  await shot(page, 'rendering');
  await page.waitForFunction(() => window.__cairn.status().phase !== 'rendering', null, { timeout: 60_000, polling: 50 });
  const renderWallMs = Date.now() - tRender;
  const done = await status();
  const stageLog = await page.evaluate(() => window.__stageLog);
  const stages = stageLog.map((e) => e.stage);
  metrics.finalRender = { wallMs: renderWallMs, ...done, stages: stageLog.map((e) => `${e.stage}@${e.t - stageLog[0].t}`) };
  check('render finishes with a 1280 x 720 result', done.phase === 'result' && done.width === 1280 && done.height === 720, done);
  check(`render takes under ${RENDER_BUDGET_MS / 1000} s`, done.elapsedMs < RENDER_BUDGET_MS && renderWallMs < RENDER_BUDGET_MS, {
    elapsedMs: done.elapsedMs,
    wallMs: renderWallMs,
  });
  const order = ['coarse', 'medium', 'full'].map((st) => stages.indexOf(st));
  check('render passes coarse -> medium -> full before finishing', order.every((i) => i >= 0) && order[0] < order[1] && order[1] < order[2], {
    stages,
    midText,
  });
  await shot(page, 'result');

  // 11. Download the PNG.
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), tid('download-png').click()]);
  const pngPath = await download.path();
  const png = readFileSync(pngPath);
  const decoded = decodePng(png);
  const seed = (await scene()).terrain.seed;
  check('PNG download named cairn-<seed>.png', download.suggestedFilename() === `cairn-${seed}.png`, download.suggestedFilename());
  check('PNG has a valid signature and is 1280 x 720', decoded.width === 1280 && decoded.height === 720, {
    width: decoded.width,
    height: decoded.height,
    bytes: png.length,
  });
  const pngStats = imageStats(decoded);
  check('PNG is a real picture (not blank)', pngStats === null || pngStats.std > 10, pngStats);
  metrics.pngBytes = png.length;

  // 12. Copy the link and reopen it in a new page.
  const sceneAtCopy = await scene();
  await tid('copy-link').click();
  await page.waitForTimeout(200);
  let link = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  if (!link.includes('#scene=')) link = (await tid('link-fallback').inputValue().catch(() => '')) || link;
  check('copy link yields a #scene= URL', link.includes('#scene='), { length: link.length });
  check('copying the link leaves the finished render on screen', (await status()).phase === 'result');
  const p2 = await ctx.newPage();
  watchConsole(p2, 'link');
  await p2.goto(link, { waitUntil: 'load' });
  await p2.waitForFunction(() => window.__cairn?.ready === true, null, { timeout: 45_000, polling: 50 });
  const reopened = await p2.evaluate(() => window.__cairn.scene());
  check('the link reopens exactly the same scene (strokes included)', deepEqual(reopened, sceneAtCopy), {
    strokes: reopened.terrain.strokes.length,
    linkLength: link.length,
  });
  check('the reopened link rebuilds the same heightmap', (await p2.evaluate(() => window.__cairn.heights())) === (await heights()));
  await p2.close();

  // 13. Back to editing, then cancel a render midway.
  await tid('back-to-edit').click();
  check('back to editing returns to the live preview', (await status()).phase === 'idle');
  await tid('render').click();
  const midStage = await until(page, () => {
    const st = window.__cairn.status();
    return st.phase === 'rendering' && (st.stage === 'medium' || st.stage === 'full') && st.stage;
  }, undefined, 10_000);
  await tid('render-cancel').click();
  const afterCancel = await until(page, () => window.__cairn.status().phase === 'idle' && 'idle', undefined, 2000);
  const fa = await frames();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy + 10, { steps: 6 });
  await page.mouse.up();
  const fb = await until(page, (n) => window.__cairn.frames() > n && window.__cairn.frames(), fa, 3000);
  check('cancel mid-render returns to a live preview', afterCancel === 'idle' && fb > fa, { cancelledDuring: midStage, framesAfter: fb - fa });
  await page.keyboard.press('r');
  const rStarted = await until(page, () => window.__cairn.status().phase === 'rendering', undefined, 2000);
  await page.keyboard.press('Escape');
  const escIdle = await until(page, () => window.__cairn.status().phase === 'idle', undefined, 2000);
  check('R starts a render and Esc cancels it', rStarted === true && escIdle === true);

  // 14. The shared link on a phone (390 x 844): view-only layout, rendered preview, render works.
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    acceptDownloads: true,
  });
  const pp = await phone.newPage();
  watchConsole(pp, 'phone');
  await pp.goto(link, { waitUntil: 'load' });
  await pp.waitForFunction(() => window.__cairn?.ready === true, null, { timeout: 45_000, polling: 50 });
  await pp.waitForTimeout(150);
  const phoneScene = await pp.evaluate(() => window.__cairn.scene());
  const phoneLayout = await pp.evaluate(() => ({
    narrow: !!document.querySelector('.studio--narrow'),
    scrollWidth: document.documentElement.scrollWidth,
    canvas: (() => {
      const c = document.querySelector('canvas');
      return c ? { w: c.clientWidth, h: c.clientHeight } : null;
    })(),
  }));
  const phoneFrame = imageStats(decodePng(await pp.locator('canvas').first().screenshot()));
  check('phone: shared link opens the same scene', deepEqual(phoneScene, sceneAtCopy));
  check(
    'phone: view-only layout with a drawn preview and no sideways scroll',
    phoneLayout.narrow && phoneLayout.canvas && phoneLayout.canvas.w > 300 && phoneLayout.scrollWidth <= 390 && phoneFrame && phoneFrame.std > 12,
    { ...phoneLayout, ...phoneFrame },
  );
  if (SHOTS) await pp.screenshot({ path: resolve(root, 'shots', 'e2e-phone.png') });
  await pp.getByTestId('render').tap();
  const phoneDone = await until(pp, () => window.__cairn.status().phase === 'result' && window.__cairn.status(), undefined, 40_000);
  check('phone: Render finishes', phoneDone && phoneDone.phase === 'result', phoneDone);
  if (SHOTS) await pp.screenshot({ path: resolve(root, 'shots', 'e2e-phone-result.png') });
  await phone.close();
  await ctx.close();
}

async function main() {
  const { chromium } = await import('playwright-core');
  const { createServer } = await import('vite');
  const server = await createServer({
    root,
    logLevel: 'error',
    server: { port: 0, strictPort: false, host: '127.0.0.1', hmr: false, watch: null },
  });
  await server.listen();
  const base = server.resolvedUrls?.local?.[0];
  const t0 = Date.now();
  let browser;
  let fatal = null;
  let channel = null;
  try {
    if (!base) throw new Error('Vite did not report a local URL');
    const launched = await launchBrowser(chromium);
    browser = launched.browser;
    channel = launched.channel;
    await run(browser, base);
  } catch (e) {
    fatal = String(e.stack || e.message || e);
  } finally {
    if (browser) await browser.close().catch(() => {});
    await server.close().catch(() => {});
  }
  check('no console errors on any page', consoleErrors.length === 0, consoleErrors.slice(0, 10));
  const failed = checks.filter((c) => !c.ok);
  const summary = {
    ok: !fatal && failed.length === 0,
    browser: channel,
    elapsedMs: Date.now() - t0,
    passed: checks.length - failed.length,
    failed: failed.length,
    metrics,
    checks,
    ...(fatal ? { fatal } : {}),
  };
  console.log(JSON.stringify(summary, null, 2));
  process.exit(summary.ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
