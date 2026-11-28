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
 * Then, on fresh pages, the fixes from the review: the preview's frame guides match the
 * letterboxed render exactly (desktop and phone); undo leaves the camera alone and splits
 * separate sun drags; R works right after choosing a Preview quality; the water Level slider
 * at both ends (no tile-border moat in the preview or the PNG, the eye stays above the water);
 * Dunes brings Sandstone with the water off in one undo step, and switching the water back on
 * floods its troughs instead of drowning it; a garbage link, a link with a
 * trailing '.', and a pasted unreadable link; a scene at the share link's sculpt cap refuses a
 * new stroke with a notice; a phone on its side gets the viewer; a 1280 x 630 window shows the
 * Water and View controls unobstructed; a 700 px fine-pointer window gets the stacked editor.
 * Image checks live in scripts/e2e-image.mjs.
 *
 * Usage: node scripts/e2e.mjs [--headed] [--shots]   (--shots saves screenshots to shots/e2e-*.png)
 * Prints a JSON summary; exit code 0 only when every check passed.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, imageStats, letterboxBox, noTileMoat, tileEdgeContrast } from './e2e-image.mjs';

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

async function waitReady(page) {
  await page.waitForFunction(() => window.__cairn && (window.__cairn.ready === true || window.__cairn.error), null, {
    timeout: 45_000,
    polling: 50,
  });
  return page.evaluate(() => window.__cairn.ready === true);
}

/** The constants and messages the checks compare against, read from the app's own modules. */
async function appConstants(page) {
  return page.evaluate(async () => {
    const c = await import('/src/scene/constants.ts');
    const d = await import('/src/scene/defaults.ts');
    const w = await import('/src/app/waterGuard.ts');
    const l = await import('/src/app/linkNotice.ts');
    return {
      WATER_LEVEL_MIN: c.WATER_LEVEL_MIN,
      WATER_LEVEL_MAX: c.WATER_LEVEL_MAX,
      HEIGHT_SCALE: c.HEIGHT_SCALE,
      CAMERA_TARGET_Y: c.CAMERA_TARGET_Y,
      WORLD_HALF: c.WORLD_HALF,
      EYE_WATER_MARGIN: w.EYE_WATER_MARGIN,
      BAD_LINK_AT_BOOT: l.BAD_LINK_AT_BOOT,
      BAD_LINK_PASTED: l.BAD_LINK_PASTED,
      DEFAULT_SCENE: JSON.parse(JSON.stringify(d.DEFAULT_SCENE)),
    };
  });
}

/** World height of the orbit camera's eye (src/app/waterGuard.ts eyeHeight). */
function eyeHeight(camera, K) {
  return K.CAMERA_TARGET_Y + camera.distance * Math.sin((camera.pitch * Math.PI) / 180);
}

const roundBox = (b) => (b ? { x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, w: Math.round(b.w * 10) / 10, h: Math.round(b.h * 10) / 10 } : b);

function boxesNear(a, b, tol) {
  return !!a && !!b && ['x', 'y', 'w', 'h'].every((k) => Math.abs(a[k] - b[k]) <= tol);
}

/** The frame guides' rectangle in page CSS px (null when they are not shown). */
async function guidesInPage(page) {
  // Guides follow the canvas size through a ResizeObserver: wait until they match the engine's rect.
  await until(
    page,
    () => {
      const el = document.querySelector('[data-testid="frame-guides"] .frame-guides__rect');
      const f = window.__cairn.frame?.();
      if (!el || !f) return false;
      const r = el.getBoundingClientRect();
      const c = document.querySelector('canvas').getBoundingClientRect();
      return Math.abs(r.left - c.left - f.x) < 0.6 && Math.abs(r.top - c.top - f.y) < 0.6 && Math.abs(r.width - f.w) < 0.6;
    },
    undefined,
    3000,
  );
  const box = await page.locator('[data-testid="frame-guides"] .frame-guides__rect').boundingBox().catch(() => null);
  return box ? { x: box.x, y: box.y, w: box.width, h: box.height } : null;
}

/** Where the letterboxed render is drawn on the canvas right now, in page CSS px. */
async function renderBoxInPage(page) {
  const canvas = page.locator('canvas').first();
  const cb = await canvas.boundingBox();
  const png = decodePng(await canvas.screenshot());
  const box = letterboxBox(png);
  if (!cb || !box) return null;
  const k = png.width / cb.width; // device pixels per CSS px
  return { x: cb.x + box.x / k, y: cb.y + box.y / k, w: box.w / k, h: box.h / k };
}

/** Lets the preview settle (it sharpens to full resolution once the view rests). */
async function settle(page, ms = 450) {
  await page.waitForTimeout(ms);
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
  const awaitedFps = ((f1 - f0) * 1000) / (p1 - p0);
  // The loop above waits for the browser to acknowledge every move before sending the next, so
  // it cannot count more frames than moves acknowledged: on a loaded machine about one move per
  // two display frames (~30/s), whatever the app does. A person's mouse does not wait. So the
  // frame rate is measured with trusted mouse moves streamed faster than the display refreshes,
  // not awaited one by one, counting the preview frames actually drawn during the drag.
  const cdp = await page.context().newCDPSession(page);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const s0 = await page.evaluate(() => ({ f: window.__cairn.frames(), t: performance.now() }));
  const sent = [];
  const streamEnd = Date.now() + 2500;
  for (let i = 0; Date.now() < streamEnd; i++) {
    sent.push(
      cdp
        .send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: cx + Math.sin(i / 30) * 180,
          y: cy + Math.cos(i / 37) * 40,
          button: 'left',
          buttons: 1,
        })
        .catch(() => {}),
    );
    await new Promise((r) => setTimeout(r, 4));
  }
  const s1 = await page.evaluate(() => ({ f: window.__cairn.frames(), t: performance.now() }));
  await Promise.all(sent);
  await page.mouse.up();
  await cdp.detach().catch(() => {});
  const orbitFps = ((s1.f - s0.f) * 1000) / (s1.t - s0.t);
  const gpuMs = await page.evaluate(() => window.__cairn.previewMs());
  metrics.previewOrbitFps = Math.round(orbitFps * 10) / 10;
  metrics.previewOrbitFpsAwaitedMoves = Math.round(awaitedFps * 10) / 10;
  metrics.previewGpuMs = Math.round(gpuMs * 100) / 100;
  metrics.previewCanvas = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    return { width: c.width, height: c.height, cssWidth: c.clientWidth, cssHeight: c.clientHeight };
  });
  check('orbit drag moves the camera', cam1.yaw !== cam0.yaw || cam1.pitch !== cam0.pitch, { cam0, cam1 });
  check(`preview keeps >= ${PREVIEW_FPS_BUDGET} fps while orbiting`, orbitFps >= PREVIEW_FPS_BUDGET, {
    fps: metrics.previewOrbitFps,
    fpsWithAwaitedMoves: metrics.previewOrbitFpsAwaitedMoves,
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
  // The slider spans the safe water range (WATER_LEVEL_MIN to WATER_LEVEL_MAX), not 0 to 1.
  const K = await appConstants(page);
  const wantLevel = K.WATER_LEVEL_MIN + 0.3 * (K.WATER_LEVEL_MAX - K.WATER_LEVEL_MIN);
  check('water level slider sets the level and turns water on', w2.enabled === true && Math.abs(w2.level - wantLevel) < 0.06 && w2.level !== w0.level, {
    ...w2,
    want: Math.round(wantLevel * 1000) / 1000,
  });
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
  const phoneGuides = await guidesInPage(pp);
  await pp.getByTestId('render').tap();
  const phoneDone = await until(pp, () => window.__cairn.status().phase === 'result' && window.__cairn.status(), undefined, 40_000);
  check('phone: Render finishes', phoneDone && phoneDone.phase === 'result', phoneDone);
  await pp.waitForTimeout(150);
  const phoneResult = await renderBoxInPage(pp);
  check("phone: the render lands exactly on the preview's frame guides (within 2 px)", boxesNear(phoneGuides, phoneResult, 2), {
    guides: roundBox(phoneGuides),
    result: roundBox(phoneResult),
  });
  if (SHOTS) await pp.screenshot({ path: resolve(root, 'shots', 'e2e-phone-result.png') });
  await phone.close();
  await ctx.close();
  return { link, sceneAtCopy };
}

// ------------------------------------------------------------------ the review fixes

/** A fresh page in its own browser context, opened on the app and ready. */
async function openApp(browser, url, label, contextOptions) {
  const ctx = await browser.newContext({ acceptDownloads: true, ...contextOptions });
  const page = await ctx.newPage();
  watchConsole(page, label);
  await page.goto(url, { waitUntil: 'load' });
  const ok = await waitReady(page);
  return { ctx, page, ok };
}

/** Clicks an empty corner so keyboard shortcuts go to the page, not to the last control used. */
async function focusPage(page) {
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
}

/** Waits until the camera has stopped changing (input is applied once per frame). */
async function stableCamera(page) {
  let prev = null;
  for (let i = 0; i < 20; i++) {
    const cam = await page.evaluate(() => window.__cairn.scene().camera);
    if (prev && deepEqual(prev, cam)) return cam;
    prev = cam;
    await page.waitForTimeout(80);
  }
  return prev;
}

/**
 * 15-19 on a fresh desktop studio (1440 x 900, default scene): the frame guides match the
 * render, undo leaves the camera alone and splits separate sun drags, R works after the
 * Preview select, the water slider is sound at both ends, and Dunes brings its own look.
 */
async function studioChecks(browser, base) {
  const { ctx, page, ok } = await openApp(browser, base, 'studio', { viewport: { width: 1440, height: 900 } });
  if (!check('fresh studio becomes ready', ok)) return ctx.close();
  const tid = (id) => page.getByTestId(id);
  const scene = () => page.evaluate(() => window.__cairn.scene());
  const K = await appConstants(page);
  const canvas = page.locator('canvas').first();
  await page.mouse.move(5, 5);
  await settle(page);

  // 15. The preview marks the 1280 x 720 frame, and Render resolves exactly inside it.
  const guides = await guidesInPage(page);
  const fit = await page.evaluate(() => window.__cairn.frame());
  const cb = await canvas.boundingBox();
  const fitInPage = fit && { x: cb.x + fit.x, y: cb.y + fit.y, w: fit.w, h: fit.h };
  check(
    'frame guides mark the final 16:9 frame on the preview',
    boxesNear(guides, fitInPage, 1) && Math.abs(guides.w / guides.h - 1280 / 720) < 0.01,
    { guides: roundBox(guides), engine: roundBox(fitInPage), fovScale: fit && Math.round(fit.fovScale * 1000) / 1000 },
  );
  await shot(page, 'frame-idle');
  await tid('render').click();
  // Once the coarse pass has covered the frame, the drawn image shows where the render sits.
  await until(
    page,
    () => {
      const st = window.__cairn.status();
      return st.phase === 'result' || (st.phase === 'rendering' && st.stage !== 'coarse');
    },
    undefined,
    20_000,
  );
  const startStage = await page.evaluate(() => window.__cairn.status().stage ?? window.__cairn.status().phase);
  const startBox = await renderBoxInPage(page);
  check('Render starts in exactly the previewed frame (same CSS box within 2 px)', boxesNear(guides, startBox, 2), {
    guides: roundBox(guides),
    render: roundBox(startBox),
    stage: startStage,
  });
  await page.waitForFunction(() => window.__cairn.status().phase !== 'rendering', null, { timeout: 60_000, polling: 50 });
  await page.waitForTimeout(150);
  const resultBox = await renderBoxInPage(page);
  check('the finished render stays in that frame', boxesNear(guides, resultBox, 2), {
    guides: roundBox(guides),
    result: roundBox(resultBox),
  });
  await shot(page, 'frame-result');
  await tid('back-to-edit').click();
  await until(page, () => window.__cairn.status().phase === 'idle');

  // 16. Undo leaves the camera where the user put it; separate sun drags are separate steps.
  const vp = await tid('viewport').boundingBox();
  const cx = vp.x + vp.width / 2;
  const cy = vp.y + vp.height / 2;
  await tid('tool-raise').click();
  const strokes0 = (await scene()).terrain.strokes.length;
  await page.mouse.move(cx - 70, cy + 20);
  await page.waitForTimeout(50);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(cx - 70 + i * 6, cy + 20 + Math.sin(i / 3) * 8);
  await page.mouse.up();
  await until(page, (n) => window.__cairn.scene().terrain.strokes.length === n + 1, strokes0);
  const camBefore = await stableCamera(page);
  await tid('tool-orbit').click();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy - 25, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  await page.mouse.wheel(0, -240);
  await page.waitForTimeout(200);
  const camMoved = await stableCamera(page);
  await focusPage(page);
  await page.keyboard.press('Control+z');
  const undone = await until(page, (n) => window.__cairn.scene().terrain.strokes.length === n && window.__cairn.scene(), strokes0);
  await page.waitForTimeout(100);
  const camAfterUndo = (await scene()).camera;
  check(
    'undo removes the stroke and leaves the camera where it is',
    !!undone && undone.terrain.strokes.length === strokes0 && !deepEqual(camMoved, camBefore) && deepEqual(camAfterUndo, camMoved),
    { camBefore, camMoved, camAfterUndo },
  );

  const sun0 = (await scene()).sky.sun;
  const dome = await tid('sky-dome').boundingBox();
  const dragSun = async (from, to) => {
    await page.mouse.move(dome.x + dome.width * (0.5 + from[0]), dome.y + dome.height * (0.5 + from[1]));
    await page.mouse.down();
    await page.mouse.move(dome.x + dome.width * (0.5 + to[0]), dome.y + dome.height * (0.5 + to[1]), { steps: 8 });
    await page.mouse.up();
  };
  await dragSun([0.15, 0.1], [-0.2, -0.15]);
  const sun1 = (await scene()).sky.sun;
  await page.waitForTimeout(300);
  await dragSun([-0.2, -0.15], [0.05, -0.3]);
  const sun2 = (await scene()).sky.sun;
  await focusPage(page);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(100);
  const sunUndo1 = (await scene()).sky.sun;
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(100);
  const sunUndo2 = (await scene()).sky.sun;
  check(
    'two separate sun drags 300 ms apart are two undo steps',
    !deepEqual(sun0, sun1) && !deepEqual(sun1, sun2) && deepEqual(sunUndo1, sun1) && deepEqual(sunUndo2, sun0),
    { sun0, sun1, sun2, sunUndo1, sunUndo2 },
  );

  // 17. R right after choosing a Preview quality with the mouse (focus stays on the select).
  const sel = tid('preview-scale');
  const scale0 = await sel.inputValue();
  await sel.click();
  await page.keyboard.press(scale0 === '1' ? 'ArrowUp' : 'ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  const selState = await page.evaluate(() => ({
    focused: document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName,
    value: document.querySelector('[data-testid="preview-scale"]').value,
  }));
  await page.keyboard.press('r');
  const rAfterSelect = await until(page, () => window.__cairn.status().phase === 'rendering', undefined, 2000);
  await page.keyboard.press('Escape');
  const escAfterSelect = await until(page, () => window.__cairn.status().phase === 'idle', undefined, 2000);
  check(
    'R starts a render right after choosing a Preview quality, and Esc cancels it',
    selState.focused === 'preview-scale' && selState.value !== scale0 && rAfterSelect === true && escAfterSelect === true,
    { scale0, ...selState, rAfterSelect, escAfterSelect },
  );
  await sel.selectOption(scale0);

  // 18. The water Level slider at both ends: no tile-border moat, no underwater camera.
  const levelSlider = tid('water-level');
  const dragLevel = async (toRight) => {
    const b = await levelSlider.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(toRight ? b.x + b.width + 80 : b.x - 80, b.y + b.height / 2, { steps: 12 });
    await page.mouse.up();
  };
  /** The final frame's rect inside a canvas screenshot, in its pixels. */
  const frameBox = async (png) => {
    const f = await page.evaluate(() => window.__cairn.frame());
    const c = await canvas.boundingBox();
    const k = png.width / c.width;
    return { x: f.x * k, y: f.y * k, w: f.w * k, h: f.h * k };
  };
  await dragLevel(false);
  let s = await scene();
  await page.mouse.move(5, 5);
  await settle(page, 600);
  const lowPreview = decodePng(await canvas.screenshot());
  const lowBox = await frameBox(lowPreview);
  const lowEdge = tileEdgeContrast(lowPreview, lowBox, s.camera, { targetY: K.CAMERA_TARGET_Y, worldHalf: K.WORLD_HALF });
  const lowStats = imageStats(lowPreview, lowBox);
  check(
    'water slider at its left end: lowest safe level, and the preview shows no tile-border moat',
    s.water.enabled && s.water.level === K.WATER_LEVEL_MIN && noTileMoat(lowEdge) && lowStats.std > 12,
    { water: s.water, edge: lowEdge, ...lowStats },
  );
  await shot(page, 'water-min');
  await tid('render').click();
  await page.waitForFunction(() => window.__cairn.status().phase !== 'rendering', null, { timeout: 60_000, polling: 50 });
  const [lowDownload] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), tid('download-png').click()]);
  const lowPngBytes = readFileSync(await lowDownload.path());
  const lowPng = decodePng(lowPngBytes);
  const lowFinalEdge = tileEdgeContrast(lowPng, { x: 0, y: 0, w: lowPng.width, h: lowPng.height }, s.camera, {
    targetY: K.CAMERA_TARGET_Y,
    worldHalf: K.WORLD_HALF,
  });
  check(
    'water at the lowest level: the downloaded 1280 x 720 PNG shows no tile-border moat',
    lowPng.width === 1280 && noTileMoat(lowFinalEdge),
    lowFinalEdge,
  );
  if (SHOTS) writeFileSync(resolve(root, 'shots', 'e2e-water-min-final.png'), lowPngBytes);
  await tid('back-to-edit').click();
  await until(page, () => window.__cairn.status().phase === 'idle');

  await dragLevel(true);
  s = await scene();
  const eyeHigh = eyeHeight(s.camera, K);
  const needHigh = s.water.level * K.HEIGHT_SCALE + K.EYE_WATER_MARGIN;
  // Then push the camera down into the water: tilt down with the keys and zoom right in.
  await canvas.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowDown');
  await page.mouse.move(cx, cy);
  for (let i = 0; i < 12; i++) {
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(20);
  }
  await page.waitForTimeout(150);
  const camLow = await stableCamera(page);
  await page.mouse.move(5, 5);
  await settle(page, 600);
  const highPreview = decodePng(await canvas.screenshot());
  const highStats = imageStats(highPreview, await frameBox(highPreview));
  const eyeLow = eyeHeight(camLow, K);
  check(
    'water slider at its right end: highest safe level, and tilting and zooming down keeps the eye above the water',
    s.water.level === K.WATER_LEVEL_MAX && eyeHigh >= needHigh - 1e-6 && eyeLow >= needHigh - 1e-6 && highStats.std > 12,
    {
      level: s.water.level,
      eyeAtDefaultView: Math.round(eyeHigh * 1000) / 1000,
      eyeAfterPushingDown: Math.round(eyeLow * 1000) / 1000,
      waterPlusMargin: Math.round(needHigh * 1000) / 1000,
      camera: camLow,
      ...highStats,
    },
  );
  await shot(page, 'water-max');

  // 19. Dunes brings Sandstone with the water off, and one undo takes all of it back.
  const beforeDunes = await scene();
  await tid('terrain-preset-dunes').click();
  const dunes = await until(page, () => window.__cairn.scene().terrain.preset === 'dunes' && window.__cairn.scene());
  await settle(page, 300);
  await shot(page, 'dunes');
  await tid('undo').click();
  const afterUndo = await until(page, () => window.__cairn.scene().terrain.preset !== 'dunes' && window.__cairn.scene());
  check(
    'Dunes applies Sandstone with the water off, in one undo step',
    beforeDunes.material.id !== 'sandstone' &&
      beforeDunes.water.enabled &&
      !!dunes &&
      dunes.material.id === 'sandstone' &&
      dunes.water.enabled === false &&
      afterUndo.terrain.preset === beforeDunes.terrain.preset &&
      afterUndo.material.id === beforeDunes.material.id &&
      deepEqual(afterUndo.water, beforeDunes.water),
    {
      before: { preset: beforeDunes.terrain.preset, material: beforeDunes.material.id, water: beforeDunes.water },
      dunes: dunes && { material: dunes.material.id, water: dunes.water },
      afterOneUndo: { preset: afterUndo.terrain.preset, material: afterUndo.material.id, water: afterUndo.water },
    },
  );

  // Switching the water back on over the dunes (the level is still at the top of the slider)
  // floods the troughs into lagoons instead of drowning the whole low sand sea.
  await tid('redo').click();
  await until(page, () => window.__cairn.scene().terrain.preset === 'dunes');
  const lagoonLevel = await page.evaluate(async () => (await import('/src/app/presetViews.ts')).PRESET_LOOKS.dunes.waterLevel);
  await tid('water-toggle').click();
  const wet = await until(page, () => window.__cairn.scene().water.enabled && window.__cairn.scene());
  await page.mouse.move(5, 5);
  await settle(page, 600);
  const lagoonPng = decodePng(await canvas.screenshot());
  const lagoonBox = await frameBox(lagoonPng);
  // Sand shows in the frame: count clearly warm pixels (red well above blue), which open water never has.
  let sand = 0;
  let total = 0;
  for (let y = Math.round(lagoonBox.y); y < lagoonBox.y + lagoonBox.h; y += 4) {
    for (let x = Math.round(lagoonBox.x); x < lagoonBox.x + lagoonBox.w; x += 4) {
      const i = (y * lagoonPng.width + x) * lagoonPng.channels;
      total++;
      if (lagoonPng.pixels[i] > lagoonPng.pixels[i + 2] + 40) sand++;
    }
  }
  check(
    'switching the water on over Dunes floods the troughs (lagoon level), so the dunes still show',
    !!wet && wet.water.enabled && wet.water.level === lagoonLevel && beforeDunes.water.level > lagoonLevel && sand / total > 0.05,
    { water: wet && wet.water, lagoonLevel, sandShare: Math.round((sand / total) * 1000) / 1000 },
  );
  await shot(page, 'dunes-lagoon');
  await ctx.close();
}

/** 20. Share links that a chat app damaged or decorated. */
async function linkChecks(browser, base, shared) {
  const bad = await openApp(browser, `${base}#scene=garbage`, 'bad-link', { viewport: { width: 1280, height: 800 } });
  if (!check('a page opened on a garbage link becomes ready', bad.ok)) return bad.ctx.close();
  const K = await appConstants(bad.page);
  const bootToast = await until(bad.page, (t) => window.__cairn.lastToast() === t && window.__cairn.lastToast(), K.BAD_LINK_AT_BOOT, 5000);
  const shownText = (await bad.page.getByTestId('toast').textContent().catch(() => '')) ?? '';
  const badState = await bad.page.evaluate(() => ({ scene: window.__cairn.scene(), hash: location.hash }));
  check(
    'a garbage #scene= link opens the default scene, says so in a toast, and clears the bad hash',
    deepEqual(badState.scene, K.DEFAULT_SCENE) && bootToast === K.BAD_LINK_AT_BOOT && shownText.includes(K.BAD_LINK_AT_BOOT) && badState.hash === '',
    { toast: bootToast, shown: shownText, hash: badState.hash, preset: badState.scene.terrain.preset, seed: badState.scene.terrain.seed },
  );
  if (SHOTS) await bad.page.screenshot({ path: resolve(root, 'shots', 'e2e-bad-link.png') });
  await bad.ctx.close();
  if (!shared?.link) return;

  const dotted = await openApp(browser, `${shared.link}.`, 'dotted-link', { viewport: { width: 1280, height: 800 } });
  if (!check('a page opened on a link with a trailing "." becomes ready', dotted.ok)) return dotted.ctx.close();
  const dottedScene = await dotted.page.evaluate(() => window.__cairn.scene());
  const dottedToast = await dotted.page.evaluate(() => window.__cairn.lastToast());
  const dottedHash = await dotted.page.evaluate(() => location.hash);
  check(
    'a share link with a trailing "." (as chat apps add) opens its own scene with no warning, and the address bar drops the "."',
    deepEqual(dottedScene, shared.sceneAtCopy) && dottedToast !== K.BAD_LINK_AT_BOOT && dottedHash === `#${shared.link.split('#')[1]}`,
    {
      preset: dottedScene.terrain.preset,
      seed: dottedScene.terrain.seed,
      strokes: dottedScene.terrain.strokes.length,
      toast: dottedToast,
      addressBarCleaned: dottedHash === `#${shared.link.split('#')[1]}`,
    },
  );
  await dotted.page.evaluate(() => {
    location.hash = '#scene=garbage';
  });
  const pastedToast = await until(dotted.page, (t) => window.__cairn.lastToast() === t && window.__cairn.lastToast(), K.BAD_LINK_PASTED, 5000);
  const afterPaste = await dotted.page.evaluate(() => window.__cairn.scene());
  check(
    'pasting an unreadable link into an open tab keeps the scene and says so',
    pastedToast === K.BAD_LINK_PASTED && deepEqual(afterPaste, shared.sceneAtCopy),
    { toast: pastedToast },
  );
  await dotted.ctx.close();
}

/**
 * 20b. A scene already holding as much sculpting as a share link carries: a new stroke is
 * refused with a notice, so the session never holds more than its own link.
 */
async function sculptCapCheck(browser, base) {
  const probe = await openApp(browser, base, 'sculpt-cap-probe', { viewport: { width: 1440, height: 900 } });
  if (!check('a page for building the sculpt-cap link becomes ready', probe.ok)) return probe.ctx.close();
  const { hash, notice } = await probe.page.evaluate(async () => {
    const s = await import('/src/scene/serialize.ts');
    const v = await import('/src/scene/validate.ts');
    const t = await import('/src/terrain/index.ts');
    const d = await import('/src/scene/defaults.ts');
    const e = await import('/src/app/engine.ts');
    // Large smooth dabs up to the replay-work cap, then the cheapest dabs for what is left,
    // so not even one dab of the default raise brush fits.
    const per = t.dabWork('smooth', 48);
    const n = Math.floor(v.MAX_STROKE_WORK / per);
    const small = t.dabWork('raise', 2);
    const m = Math.floor((v.MAX_STROKE_WORK - n * per) / small);
    const pts = (count, x) => Array.from({ length: count * 2 }, () => x);
    const strokes = [
      { mode: 'smooth', radius: 48, strength: 0.01, points: pts(n, 128) },
      { mode: 'raise', radius: 2, strength: 0.01, points: pts(m, 3) },
    ];
    const scene = { ...d.DEFAULT_SCENE, terrain: { ...d.DEFAULT_SCENE.terrain, strokes } };
    return { hash: `#scene=${s.encodeScene(scene)}`, notice: e.SCULPT_LIMIT_NOTICE };
  });
  await probe.ctx.close();
  const { ctx, page, ok } = await openApp(browser, `${base}${hash}`, 'sculpt-cap', { viewport: { width: 1440, height: 900 } });
  if (!check('a page opened on a link at the sculpt cap becomes ready', ok)) return ctx.close();
  const strokes0 = await page.evaluate(() => window.__cairn.scene().terrain.strokes.length);
  const h0 = await page.evaluate(() => window.__cairn.heights());
  await page.getByTestId('tool-raise').click();
  const vp = await page.getByTestId('viewport').boundingBox();
  await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height * 0.6);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(vp.x + vp.width / 2 + i * 8, vp.y + vp.height * 0.6);
  await page.mouse.up();
  const toast = await until(page, (t) => window.__cairn.lastToast() === t && window.__cairn.lastToast(), notice, 3000);
  const after = await page.evaluate(() => ({ strokes: window.__cairn.scene().terrain.strokes.length, heights: window.__cairn.heights() }));
  check(
    'at the share link sculpt cap a new stroke is refused with a notice, so the link still carries the whole session',
    strokes0 === 2 && after.strokes === strokes0 && after.heights === h0 && toast === notice,
    { strokes0, strokesAfter: after.strokes, heightsUnchanged: after.heights === h0, toast },
  );
  await ctx.close();
}

/** 21. Layouts: a phone on its side, a short laptop window, a narrow desktop window. */
async function layoutChecks(browser, base) {
  // A phone held sideways gets the view-only phone viewer, not a cramped editor.
  {
    const { ctx, page, ok } = await openApp(browser, base, 'phone-landscape', {
      viewport: { width: 844, height: 390 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    });
    if (ok) {
      await page.waitForTimeout(200);
      const lay = await page.evaluate(() => {
        const btn = document.querySelector('[data-testid="render"]');
        const r = btn?.getBoundingClientRect();
        const top = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        const c = document.querySelector('canvas');
        return {
          viewer: !!document.querySelector('.studio--narrow'),
          sculptTools: !!document.querySelector('[data-testid="tool-raise"]'),
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          canvas: c ? { w: c.clientWidth, h: c.clientHeight } : null,
          renderReachable: !!top && !!top.closest('[data-testid="render"]'),
        };
      });
      const stats = imageStats(decodePng(await page.locator('canvas').first().screenshot()));
      check(
        '844 x 390 touch (a phone on its side) gets the phone viewer',
        lay.viewer &&
          !lay.sculptTools &&
          lay.scrollWidth <= 844 &&
          lay.scrollHeight <= 390 &&
          !!lay.canvas &&
          lay.canvas.w >= 480 &&
          lay.canvas.h >= 300 &&
          lay.renderReachable &&
          stats.std > 12,
        { ...lay, ...stats },
      );
      if (SHOTS) await page.screenshot({ path: resolve(root, 'shots', 'e2e-phone-landscape.png') });
    } else check('844 x 390 touch page becomes ready', false);
    await ctx.close();
  }

  // A short laptop window (1080p at 150 % minus the browser's own bars): nothing hidden or covered.
  {
    const { ctx, page, ok } = await openApp(browser, base, 'short-desktop', { viewport: { width: 1280, height: 630 } });
    if (ok) {
      await page.waitForTimeout(200);
      const probe = await page.evaluate(() => {
        const status = (el) => {
          if (!el) return 'missing';
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return 'hidden';
          if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) return 'off screen';
          const rack = el.closest('.rack');
          if (rack) {
            const rr = rack.getBoundingClientRect();
            if (r.top < rr.top - 1 || r.bottom > rr.bottom + 1) return 'clipped by its rack';
          }
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          if (!top || !(top === el || el.contains(top))) {
            return `covered by ${top ? String(top.className?.baseVal ?? top.className ?? top.tagName).slice(0, 40) : 'nothing'}`;
          }
          return 'ok';
        };
        const q = (selector) => document.querySelector(selector);
        return {
          viewer: !!q('.studio--narrow'),
          rackScroll: [...document.querySelectorAll('.rack')].map((r) => r.scrollTop),
          controls: {
            waterLevel: status(q('[data-testid="water-level"]')),
            waterToggle: status(q('[data-testid="water-toggle"]')),
            trackball: status(q('.trackball')),
            resetView: status(q('[data-testid="reset-view"]')),
            previewScale: status(q('[data-testid="preview-scale"]')),
            render: status(q('[data-testid="render"]')),
          },
        };
      });
      check(
        '1280 x 630 desktop: the water Level slider and the View controls are on screen and unobstructed',
        !probe.viewer && Object.values(probe.controls).every((v) => v === 'ok') && probe.rackScroll.every((t) => t === 0),
        probe,
      );
      if (SHOTS) await page.screenshot({ path: resolve(root, 'shots', 'e2e-1280x630.png') });
    } else check('1280 x 630 page becomes ready', false);
    await ctx.close();
  }

  // A narrow desktop window (mouse, 700 px wide): the full editor, stacked, never the phone viewer.
  {
    const { ctx, page, ok } = await openApp(browser, base, 'narrow-desktop', { viewport: { width: 700, height: 900 } });
    if (ok) {
      await page.waitForTimeout(200);
      const lay = await page.evaluate(() => {
        const studio = document.querySelector('.studio');
        const screen = document.querySelector('.screen')?.getBoundingClientRect();
        return {
          viewer: !!document.querySelector('.studio--narrow'),
          sculptTools: !!document.querySelector('[data-testid="tool-raise"]'),
          pageScrolls: /auto|scroll/.test(getComputedStyle(studio).overflowY),
          scrollWidth: Math.max(document.documentElement.scrollWidth, studio.scrollWidth),
          screenWidth: screen ? Math.round(screen.width) : 0,
          screenBottom: screen ? Math.round(screen.bottom) : 0,
          rackTops: [...document.querySelectorAll('.rack')].map((r) => Math.round(r.getBoundingClientRect().top)),
        };
      });
      const reach = {};
      const ids = ['terrain-preset-mesa', 'tool-raise', 'material-sandstone', 'water-level', 'sky-dome', 'haze', 'reset-view', 'preview-scale', 'render'];
      for (const id of ids) {
        reach[id] = await page.evaluate((testId) => {
          const el = document.querySelector(`[data-testid="${testId}"]`);
          if (!el) return 'missing';
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
          const r = el.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          if (top && (top === el || el.contains(top))) return 'ok';
          return `covered by ${top ? String(top.className?.baseVal ?? top.className ?? top.tagName).slice(0, 40) : 'nothing'}`;
        }, id);
      }
      check(
        '700 x 900 desktop window (fine pointer) gets the stacked editor with every control reachable',
        !lay.viewer &&
          lay.sculptTools &&
          lay.pageScrolls &&
          lay.scrollWidth <= 700 &&
          lay.screenWidth >= 600 &&
          lay.rackTops.length > 0 &&
          lay.rackTops.every((t) => t >= lay.screenBottom - 1) &&
          Object.values(reach).every((v) => v === 'ok'),
        { ...lay, reach },
      );
      if (SHOTS) {
        await page.evaluate(() => document.querySelector('.studio').scrollTo({ top: 0, behavior: 'instant' }));
        await page.screenshot({ path: resolve(root, 'shots', 'e2e-700x900.png') });
      }
    } else check('700 x 900 page becomes ready', false);
    await ctx.close();
  }
}

/** Runs one group of checks; an exception fails that group without skipping the others. */
async function section(name, fn) {
  try {
    return await fn();
  } catch (e) {
    check(`${name} ran to completion`, false, String(e.stack || e.message || e).split('\n').slice(0, 4).join(' | '));
    return undefined;
  }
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
    const shared = await run(browser, base);
    await section('studio checks', () => studioChecks(browser, base));
    await section('link checks', () => linkChecks(browser, base, shared));
    await section('sculpt cap check', () => sculptCapCheck(browser, base));
    await section('layout checks', () => layoutChecks(browser, base));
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
