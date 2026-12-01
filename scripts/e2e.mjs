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
 *
 * And the atmosphere spec: the Sky & light Sun and Air pages (as tabs on the desktop, as named
 * groups in the stacked editor), a preset's clouds and fog on the Air sliders, Fog and Clouds
 * changing the preview where they should, one undo step per slider drag, a link that carries
 * clouds and fog (on the desktop and in the phone viewer), and both pages fitting their rack at
 * six laptop sizes with the core controls and Render on screen and every slab title on one line.
 *
 * And the objects spec: the Land | Objects switch, Add at the frame centre (its preview, its
 * render, one undo step), the selected object's Size, Lift, finish and Duplicate (one undo step
 * each), picking an object by its projected centre, dragging it, a click on empty ground, Delete,
 * Escape (the render first, then the selection), a tool key back to Land, a drag on the Land page
 * that orbits, sculpting under an object, a link that carries objects (desktop and phone viewer),
 * the worst-case link (orbit at 30 fps, a 1280 x 720 render with all 32 samples in under 20 s,
 * built in Node with the app's encoder), the objects showing within 3 s on a second load, and the
 * Objects page fitting its rack at four laptop sizes and the stacked editor at two. And the
 * objects verification round: a drag and a slider held still are one undo step each, Delete and
 * Escape during a drag end it, the keyboard focus stays in the Objects slab, picking agrees with
 * the silhouettes the GPU draws, an objects program that cannot be built leaves the preview at
 * rest, and a render that waits for its program shows the frozen preview with its clock running.
 *
 * And the terrain-shaping spec: the Sculpt slab's Brush | Shape switch, a Roughness drag that is
 * one undo step (Undo restores the heightmap exactly), a shaped, eroded and sculpted link
 * reopening the same heightmap within 3 s (and in the phone viewer, which has no Shape controls),
 * a link with every Shape control at its maximum ready within 3 s, a preset pick resetting the
 * shape, Randomize keeping it, Flatten waiting for Terraces, a tool key bringing the Brush page
 * back, the preview frame rate while Roughness (30 fps) and Erosion (20 fps) are dragged, and
 * both Sculpt pages fitting the rack at seven sizes with the Shape labels clear of their readouts.
 * And the sample gallery, last (every earlier context is a returning visitor with the strip hidden,
 * asReturningVisitors): the Samples button and the strip, opening a sample (one undo step, its name,
 * the lit tile), Undo, Redo and reopening, Escape's order with a render, the strip at five laptop
 * sizes and seven stacked ones, the first visit and its key, Dismiss, link arrivals, a storage that
 * throws, the phone viewer and a sample's link on a phone, the six thumbnails (distinct stills, the
 * live canvas untouched), an orbit at 30 fps with no still drawn, and no request off the origin.
 * And the gallery's verification round: opening a sample clears the object selection, what a
 * screen reader meets in the strip, the keyboard focus ring inside the tile row, whole captions,
 * a switch to the phone viewer and back, a render pressed at once on a first visit, and on a cold
 * shader cache (a browser of its own) every tile showing a still within 5 s of the first lit frame.
 * Image checks live in scripts/e2e-image.mjs.
 *
 * Usage: node scripts/e2e.mjs [--headed] [--shots]   (--shots saves screenshots to shots/e2e-*.png)
 * Prints a JSON summary; exit code 0 only when every check passed.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cameraBasis, decodePng, diffStats, imageDiff, imageStats, letterboxBox, noTileMoat, project, tileEdgeContrast } from './e2e-image.mjs';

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
      Object.entries(presets.SKY_PRESETS).map(([k, v]) => [
        k,
        { sun: suggestedSun(k, camera), haze: v.suggested.haze, atmosphere: v.suggested.atmosphere },
      ]),
    );
  });
  for (const id of ['dusk', 'storm', 'bloodMoon']) {
    await tid(`sky-preset-${id}`).click();
    const sky = await until(page, (want) => window.__cairn.scene().sky.preset === want && window.__cairn.scene().sky, id);
    check(
      `sky preset ${id} applies its sun, haze, clouds and fog`,
      sky.preset === id &&
        deepEqual(sky.sun, suggested[id].sun) &&
        sky.haze === suggested[id].haze &&
        deepEqual(sky.atmosphere, suggested[id].atmosphere),
      sky,
    );
    await page.waitForTimeout(120);
    await shot(page, `sky-${id}`);
  }

  // 7. Haze slider, on the Sky & light Air page: click near 70 % of the track.
  await tid('sky-tab-air').click();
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
      return st.phase === 'result' || (st.phase === 'rendering' && st.stage !== 'coarse' && st.stage !== 'preparing');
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
      const ids = [
        'terrain-preset-mesa',
        'tool-raise',
        'shape-roughness',
        'shape-erosion',
        'shape-terraces',
        'shape-terrace-strength',
        'material-sandstone',
        'water-level',
        'sky-dome',
        'haze',
        'reset-view',
        'preview-scale',
        'render',
      ];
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
      // The stacked editor shows both Sky & light pages without their switch, so a screen
      // reader must meet two named groups there, never tab panels whose tabs are missing. The
      // Sculpt slab is paged too (terrain-shaping): the same holds for its Brush and Shape pages.
      const pagedAria = async (slab) => {
        const aria = await page.locator(slab).ariaSnapshot();
        const refs = await page.evaluate(
          (sel) => [...document.querySelectorAll(`${sel} [aria-labelledby], ${sel} [aria-controls]`)].map((el) => el.getAttribute('role')),
          slab,
        );
        return { aria, refs };
      };
      const sky = await pagedAria('.rack--right .slab--paged');
      check(
        '700 x 900 stacked editor: Sky & light shows its Sun and Air pages as named groups, with no tabs or tab panels',
        /group "Sun"/.test(sky.aria) && /group "Air"/.test(sky.aria) && !/- tab(list|panel)?\b/.test(sky.aria) && sky.refs.length === 0,
        sky,
      );
      const sculpt = await pagedAria('.slab--sculpt');
      check(
        '700 x 900 stacked editor: Sculpt shows its Brush and Shape pages as named groups, with no tabs or tab panels',
        /group "Brush"/.test(sculpt.aria) && /group "Shape"/.test(sculpt.aria) && !/- tab(list|panel)?\b/.test(sculpt.aria) && sculpt.refs.length === 0,
        sculpt,
      );
      if (SHOTS) {
        await page.evaluate(() => document.querySelector('.studio').scrollTo({ top: 0, behavior: 'instant' }));
        await page.screenshot({ path: resolve(root, 'shots', 'e2e-700x900.png') });
      }
    } else check('700 x 900 page becomes ready', false);
    await ctx.close();
  }
}

/** Every control a user needs for the core flow, in both racks (decisions.md item 4). */
const CORE_IDS = [
  'terrain-preset-peaks',
  'terrain-preset-canyon',
  'randomize',
  'tool-orbit',
  'tool-smooth',
  'material-alpine',
  'material-moonstone',
  'water-toggle',
  'water-level',
  'sky-tab-sun',
  'sky-tab-air',
  'sky-preset-clear',
  'sky-preset-bloodMoon',
  'render',
];

/**
 * In the page: whether each control is on screen, inside its rack and on top where a click
 * lands, and how far each rack scrolls or overflows.
 */
function probeLayout(ids) {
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
  const controls = Object.fromEntries(ids.map((id) => [id, status(document.querySelector(`[data-testid="${id}"]`))]));
  const racks = [...document.querySelectorAll('.rack')].map((r) => ({ scrollTop: r.scrollTop, over: r.scrollHeight - r.clientHeight }));
  return { viewer: !!document.querySelector('.studio--narrow'), controls, racks };
}

/**
 * In the page: every slab head that is shown, with its title's line count and how far its
 * contents reach past the head's padding box (a title wrapping under a page switch, or a
 * switch pushed out of its head, is a layout bug).
 */
function probeHeads() {
  return [...document.querySelectorAll('.slab__head')]
    .filter((head) => head.getBoundingClientRect().width > 0)
    .map((head) => {
      const h = head.querySelector('h2');
      const lineHeight = parseFloat(getComputedStyle(h).lineHeight) || parseFloat(getComputedStyle(h).fontSize);
      const box = head.getBoundingClientRect();
      const parts = [...head.children].filter((c) => c.getBoundingClientRect().width > 0);
      // The page switch tucks 6 px into the head's right padding by design (.pager margin).
      const reach = Math.max(...parts.map((c) => c.getBoundingClientRect().right)) - box.right;
      return { title: h.textContent, lines: Math.round(h.getBoundingClientRect().height / lineHeight), spill: Math.max(0, Math.round(reach)) };
    });
}

/**
 * In the page: the Sculpt slab's height, and for each Shape slider how far its label reaches
 * past the left edge of its readout (positive means they overlap).
 */
function probeSculpt() {
  const slab = document.querySelector('.slab--sculpt');
  const overlap = Object.fromEntries(
    [...document.querySelectorAll('.slab--sculpt .page[data-page="shape"] .slider')].map((el) => {
      const label = el.querySelector('label').getBoundingClientRect();
      const value = el.querySelector('.slider__value').getBoundingClientRect();
      return [el.querySelector('input').dataset.testid, Math.round(label.right - value.left)];
    }),
  );
  return { height: slab ? slab.getBoundingClientRect().height : 0, overlap };
}

const SCULPT_TABS = ['sculpt-tab-brush', 'sculpt-tab-shape'];
const SHAPE_IDS = ['shape-roughness', 'shape-erosion', 'shape-terraces', 'shape-terrace-strength'];

/**
 * 23. Both Sky & light pages (atmosphere spec R3.2) and both Sculpt pages (terrain-shaping
 * R4.5) fit the rack at seven sizes, with the Sculpt slab as tall on either page and every Shape
 * label clear of its readout, and every slab title stays on one line in its head (the 244 px
 * racks at 1100 px wide and under).
 */
async function rackPageChecks(browser, base) {
  // The tools are on the Brush page, so they leave the probe while the Shape page shows.
  const coreOnShape = CORE_IDS.filter((id) => !id.startsWith('tool-'));
  const pages = [
    ['sky-tab-sun', ['sky-dome', 'sun-readout']],
    ['sky-tab-air', ['haze', 'clouds', 'cloud-height', 'fog', 'fog-height']],
    ['sculpt-tab-brush', [...SCULPT_TABS, 'tool-raise', 'brush-size', 'brush-strength']],
    ['sculpt-tab-shape', [...SCULPT_TABS, ...SHAPE_IDS]],
  ];
  for (const [width, height] of [
    [1280, 900],
    [1280, 720],
    [1280, 630],
    [1280, 541],
    [1093, 551],
    [1024, 768],
    [1440, 900],
  ]) {
    const { ctx, page, ok } = await openApp(browser, base, `rack-${width}x${height}`, { viewport: { width, height } });
    if (ok) {
      await page.waitForTimeout(200);
      const result = {};
      const heads = {};
      const sculpt = {};
      for (const [tab, ids] of pages) {
        await page.getByTestId(tab).click();
        await page.mouse.move(5, 5);
        result[tab] = await page.evaluate(probeLayout, [...(tab === 'sculpt-tab-shape' ? coreOnShape : CORE_IDS), ...ids]);
        heads[tab] = await page.evaluate(probeHeads);
        if (tab.startsWith('sculpt-')) sculpt[tab] = await page.evaluate(probeSculpt);
      }
      const bad = Object.values(result).flatMap((r) => [
        ...(r.viewer ? ['phone viewer'] : []),
        ...Object.entries(r.controls)
          .filter(([, v]) => v !== 'ok')
          .map(([k, v]) => `${k}: ${v}`),
        ...r.racks.filter((k) => k.scrollTop !== 0 || k.over > 0).map((k) => `rack overflow ${JSON.stringify(k)}`),
      ]);
      const badHeads = Object.values(heads)
        .flat()
        .filter((h) => h.lines !== 1 || h.spill > 0)
        .map((h) => `${h.title}: ${h.lines} lines, ${h.spill} px out of its head`);
      if (badHeads.length) bad.push(...new Set(badHeads));
      const [brushSlab, shapeSlab] = [sculpt['sculpt-tab-brush'], sculpt['sculpt-tab-shape']];
      if (!brushSlab || !shapeSlab || Math.abs(brushSlab.height - shapeSlab.height) > 1) {
        bad.push(`Sculpt slab ${brushSlab?.height} px on Brush, ${shapeSlab?.height} px on Shape`);
      }
      for (const [id, over] of Object.entries(shapeSlab?.overlap ?? {})) if (over > -2) bad.push(`${id}: label reaches its readout (${over} px)`);
      check(
        `${width} x ${height}: both Sky & light pages and both Sculpt pages fit the rack, with the core controls and Render on screen and unobstructed, the Sculpt slab as tall on either page, the Shape labels clear of their readouts, and every slab title on one line`,
        bad.length === 0,
        bad.length ? { bad } : { racks: result['sky-tab-air'].racks },
      );
      if (SHOTS && width === 1280 && height === 630) await page.screenshot({ path: resolve(root, 'shots', 'e2e-1280x630-air.png') });
    } else check(`${width} x ${height} page becomes ready`, false);
    await ctx.close();
  }
}

// ------------------------------------------------------------------ atmosphere

/** Sets a range slider to an end of its track from the keyboard (Home or End): one gesture. */
async function sliderKey(page, testId, key) {
  await page.getByTestId(testId).focus();
  await page.keyboard.press(key);
}

/** Clicks a range slider at a fraction of its track, as a user would. */
async function sliderClick(page, testId, fraction) {
  const box = await page.getByTestId(testId).boundingBox();
  await page.getByTestId(testId).click({ position: { x: box.width * fraction, y: box.height / 2 } });
}

/** The live preview once it has settled at full resolution, decoded. */
async function previewFrame(page) {
  await page.mouse.move(5, 5);
  await settle(page, 600);
  return decodePng(await page.locator('canvas').first().screenshot());
}

const AIR_IDS = ['haze', 'clouds', 'cloud-height', 'fog', 'fog-height'];

/** In the page: the Air sliders' values as numbers. */
function airValues() {
  const v = (id) => Number(document.querySelector(`[data-testid="${id}"]`)?.value);
  return { coverage: v('clouds'), altitude: v('cloud-height'), density: v('fog'), height: v('fog-height') };
}

const sameAsSliders = (a, v) =>
  !!a && v.coverage === a.clouds.coverage && v.altitude === a.clouds.altitude && v.density === a.fog.density && v.height === a.fog.height;

/**
 * 22. The atmosphere through the interface (1440 x 900): the Air page, a preset's clouds and
 * fog on its sliders, Fog and Clouds changing the preview where they should, one undo step per
 * slider drag, a link that carries clouds and fog, and that link in the phone viewer.
 */
async function atmosphereChecks(browser, base) {
  const origin = base.replace(/\/$/, '');
  const { ctx, page, ok } = await openApp(browser, base, 'atmosphere', { viewport: { width: 1440, height: 900 } });
  if (!check('atmosphere: a fresh studio becomes ready', ok)) return ctx.close();
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const tid = (id) => page.getByTestId(id);
  const atm = () => page.evaluate(() => window.__cairn.scene().sky.atmosphere);
  const shown = (ids) =>
    page.evaluate(
      (list) =>
        Object.fromEntries(
          list.map((id) => {
            const el = document.querySelector(`[data-testid="${id}"]`);
            if (!el) return [id, 'missing'];
            const r = el.getBoundingClientRect();
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return [id, top && (top === el || el.contains(top)) ? 'shown' : 'hidden'];
          }),
        ),
      ids,
    );
  await page.mouse.move(5, 5);

  // The Sun page comes first; the Air switch swaps the dome for the five air sliders.
  const sunPage = await shown(['sky-dome', ...AIR_IDS]);
  await tid('sky-tab-air').click();
  const airPage = await shown(['sky-dome', ...AIR_IDS]);
  const selected = await page.evaluate(() =>
    [...document.querySelectorAll('.rack--right .slab--paged [role="tab"]')].map((t) => `${t.dataset.testid}:${t.getAttribute('aria-selected')}`),
  );
  // What a screen reader meets: a tab list with Air selected and exactly one panel, Air's.
  const aria = await page.locator('.rack--right .slab--paged').ariaSnapshot();
  const panels = aria.match(/tabpanel "[^"]*"/g) ?? [];
  check(
    'Sky & light opens on the Sun page; the Air switch shows Haze, Clouds, Cloud height, Fog and Fog height instead of the dome',
    sunPage['sky-dome'] === 'shown' &&
      AIR_IDS.every((id) => sunPage[id] === 'hidden') &&
      airPage['sky-dome'] === 'hidden' &&
      AIR_IDS.every((id) => airPage[id] === 'shown') &&
      deepEqual(selected, ['sky-tab-sun:false', 'sky-tab-air:true']) &&
      /tablist "Sky & light pages"/.test(aria) &&
      /tab "Air" \[selected\]/.test(aria) &&
      deepEqual(panels, ['tabpanel "Air"']),
    { sunPage, airPage, selected, panels },
  );

  // Storm brings its own clouds and fog, and the Air sliders show them.
  const stormAtm = await page.evaluate(async () => (await import('/src/sky/presets.ts')).SKY_PRESETS.storm.suggested.atmosphere);
  await tid('sky-preset-storm').click();
  await until(page, () => window.__cairn.scene().sky.preset === 'storm');
  const stormNow = await atm();
  const stormSliders = await page.evaluate(airValues);
  check(
    'picking Storm sets its clouds and fog, and the Air sliders show them',
    deepEqual(stormNow, stormAtm) && sameAsSliders(stormAtm, stormSliders),
    { atmosphere: stormNow, sliders: stormSliders },
  );

  // Fog: none against half on Storm. It fills the low frame (water, valleys) and leaves the sky.
  await sliderKey(page, 'fog', 'Home');
  const noFog = await previewFrame(page);
  const fog0 = (await atm()).fog.density;
  await sliderClick(page, 'fog', 0.5);
  const halfFog = await previewFrame(page);
  const fog1 = (await atm()).fog.density;
  const fogLow = imageDiff(noFog, halfFog, [0.6, 1]);
  const fogSky = imageDiff(noFog, halfFog, [0, 0.2]);
  metrics.fogDiff = { low: fogLow, sky: fogSky };
  check(
    'Fog from 0 to 50% on Storm changes the preview low in the frame, not the sky above',
    fog0 === 0 && Math.abs(fog1 - 0.5) < 0.08 && fogLow?.mean > 4 && fogLow.changed > 0.3 && fogSky?.mean < fogLow.mean / 4,
    { fog0, fog1, fogLow, fogSky },
  );

  // Cloud height: a low deck against a high one changes the sky.
  await sliderKey(page, 'cloud-height', 'Home');
  const lowDeck = await previewFrame(page);
  await sliderKey(page, 'cloud-height', 'End');
  const highDeck = await previewFrame(page);
  const heights = [stormAtm.clouds.altitude, (await atm()).clouds.altitude];
  const deckDiff = imageDiff(lowDeck, highDeck, [0, 0.25]);
  check('Cloud height from 0 to 100% changes the cloud deck in the preview', heights[1] === 1 && deckDiff?.mean > 3 && deckDiff.changed > 0.2, {
    heights,
    deckDiff,
  });

  // Clouds: a clear sky against overcast.
  await sliderKey(page, 'clouds', 'Home');
  const clearSky = await previewFrame(page);
  const c0 = (await atm()).clouds.coverage;
  await sliderKey(page, 'clouds', 'End');
  const overcast = await previewFrame(page);
  const c1 = (await atm()).clouds.coverage;
  const skyDiff = imageDiff(clearSky, overcast, [0, 0.25]);
  metrics.cloudDiff = skyDiff;
  check('Clouds from 0 to 100% changes the sky in the preview', c0 === 0 && c1 === 1 && skyDiff?.mean > 6 && skyDiff.changed > 0.3, {
    c0,
    c1,
    skyDiff,
  });

  // One drag on an Air slider is one undo step, and the step before it stays.
  const beforeDrag = await atm();
  const fogBox = await tid('fog').boundingBox();
  const y = fogBox.y + fogBox.height / 2;
  await page.mouse.move(fogBox.x + fogBox.width * 0.5, y);
  await page.mouse.down();
  await page.mouse.move(fogBox.x + fogBox.width * 0.85, y, { steps: 10 });
  await page.mouse.up();
  const dragged = await atm();
  await tid('undo').click();
  const undone = await atm();
  await tid('redo').click();
  const redone = await atm();
  check(
    'one drag on the Fog slider is one undo step (undo and redo)',
    dragged.fog.density > beforeDrag.fog.density + 0.15 && deepEqual(undone, beforeDrag) && deepEqual(redone, dragged),
    { beforeDrag: beforeDrag.fog, dragged: dragged.fog, undone: undone.fog, redone: redone.fog },
  );

  // Fog height too, then copy the link and reopen it: the same scene and the same Air sliders.
  await sliderClick(page, 'fog-height', 0.42);
  await page.waitForTimeout(100);
  const sceneAtCopy = await page.evaluate(() => window.__cairn.scene());
  await tid('copy-link').click();
  await page.waitForTimeout(200);
  let link = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  if (!link.includes('#scene=')) link = await page.evaluate(() => location.href);
  const p2 = await ctx.newPage();
  watchConsole(p2, 'atmosphere-link');
  await p2.goto(link, { waitUntil: 'load' });
  await waitReady(p2);
  const reopened = await p2.evaluate(() => window.__cairn.scene());
  await p2.getByTestId('sky-tab-air').click();
  const reopenedSliders = await p2.evaluate(airValues);
  const DEFAULT_ATM = await page.evaluate(async () => JSON.parse(JSON.stringify((await import('/src/scene/defaults.ts')).DEFAULT_ATMOSPHERE)));
  check(
    'a link with clouds and fog reopens exactly the same scene, with the Air sliders where they were',
    deepEqual(reopened, sceneAtCopy) && !deepEqual(reopened.sky.atmosphere, DEFAULT_ATM) && sameAsSliders(sceneAtCopy.sky.atmosphere, reopenedSliders),
    { atmosphere: reopened.sky.atmosphere, sliders: reopenedSliders, linkLength: link.length },
  );
  await p2.close();

  // The phone viewer opens the fogged link: the same scene, no Air controls, the fog in its
  // preview (compared with the same link without fog, built by the app's own encoder).
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const openPhone = async (url, label) => {
    const pp = await phone.newPage();
    watchConsole(pp, label);
    await pp.goto(url, { waitUntil: 'load' });
    await waitReady(pp);
    await settle(pp, 600);
    return pp;
  };
  const pf = await openPhone(link, 'atmosphere-phone');
  const phoneScene = await pf.evaluate(() => window.__cairn.scene());
  const phoneLayout = await pf.evaluate(() => ({
    viewer: !!document.querySelector('.studio--narrow'),
    airControls: document.querySelectorAll('[data-testid="fog"], [data-testid="clouds"], [data-testid="sky-tab-air"]').length,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  const fogged = decodePng(await pf.locator('canvas').first().screenshot());
  const clearLink = await pf.evaluate(async () => {
    const { sceneToUrl } = await import('/src/scene/serialize.ts');
    const s = window.__cairn.scene();
    return sceneToUrl({ ...s, sky: { ...s.sky, atmosphere: { ...s.sky.atmosphere, fog: { ...s.sky.atmosphere.fog, density: 0 } } } });
  });
  if (SHOTS) await pf.screenshot({ path: resolve(root, 'shots', 'e2e-phone-fog.png') });
  const pc = await openPhone(clearLink, 'atmosphere-phone-clear');
  const unfogged = decodePng(await pc.locator('canvas').first().screenshot());
  const phoneFog = imageDiff(unfogged, fogged);
  check(
    'phone: a fogged link opens in the viewer, same scene, no Air controls, and its fog shows in the preview',
    deepEqual(phoneScene, sceneAtCopy) && phoneLayout.viewer && phoneLayout.airControls === 0 && phoneLayout.scrollWidth <= 390 && phoneFog?.mean > 2,
    { ...phoneLayout, phoneFog },
  );
  await phone.close();
  await ctx.close();
}

// ------------------------------------------------------------------ objects

const OBJECT_KIND_IDS = ['sphere', 'cube', 'cylinder', 'cone', 'torus', 'cairn'];
const OBJECT_FINISH_IDS = ['mirrorChrome', 'clearGlass', 'gold', 'polishedStone', 'matteClay', 'checker'];

/** Every Objects page control while object `chip` is selected (objects spec R6.5). */
const objectControlIds = (chip) => [
  'rack-page-land',
  'rack-page-objects',
  ...OBJECT_KIND_IDS.map((k) => `object-add-${k}`),
  `object-chip-${chip}`,
  'object-duplicate',
  'object-delete',
  ...OBJECT_FINISH_IDS.map((m) => `object-material-${m}`),
  'object-size',
  'object-lift',
  'object-turn',
];

/** #scene= links built in Node with the app's own encoder and the bench objects (task 7.1), never by clicking Add. */
async function objectLinks(server, base) {
  const { encodeScene } = await server.ssrLoadModule('/src/scene/serialize.ts');
  const { DEFAULT_SCENE } = await server.ssrLoadModule('/src/scene/defaults.ts');
  const { BENCH_OBJECTS } = await server.ssrLoadModule('/src/objects/benchScenes.ts');
  const link = (objects) => `${base}#scene=${encodeScene({ ...DEFAULT_SCENE, objects })}`;
  // Three demo objects in two matte finishes, on dry land (no reflections), for the pick masks.
  const [sphere, , , , ring, cairn] = BENCH_OBJECTS.demo;
  const dry = { ...DEFAULT_SCENE, water: { ...DEFAULT_SCENE.water, enabled: false } };
  const pickSet = (material) => [sphere, ring, cairn].map((o) => ({ ...o, material }));
  // Three objects in a row along the shore, for the drag and keyboard checks.
  const row = BENCH_OBJECTS.demo.slice(0, 3).map((o, i) => (i === 0 ? { ...o, material: 'matteClay' } : o));
  return {
    worst: link(BENCH_OBJECTS.worst),
    demo: link(BENCH_OBJECTS.demo),
    demoScene: { ...DEFAULT_SCENE, objects: BENCH_OBJECTS.demo },
    row: link(row),
    pickMatte: `${base}#scene=${encodeScene({ ...dry, objects: pickSet('matteClay') })}`,
    pickCheckerHash: `scene=${encodeScene({ ...dry, objects: pickSet('checker') })}`,
  };
}

/**
 * Waits until the preview draws the scene's objects (their program has compiled); how long that
 * took. objectsPending() says whether the latest preview frame lacked them, so after an edit pass
 * the frame count from before it: the wait starts once a frame has been drawn since.
 */
async function objectsShown(page, timeout = 30_000, framesBefore = null) {
  const t0 = Date.now();
  if (framesBefore !== null) {
    await page.waitForFunction((f) => window.__cairn.frames() > f, framesBefore, { timeout, polling: 16 }).catch(() => {});
  }
  await page.waitForFunction(() => !window.__cairn.objectsPending(), null, { timeout, polling: 50 }).catch(() => {});
  return { ms: Date.now() - t0, pending: await page.evaluate(() => window.__cairn.objectsPending()) };
}

/** A world point on the page (CSS px), through the preview's lens; null behind the eye. */
async function onScreen(page, p, K) {
  const st = await page.evaluate(() => ({ cam: window.__cairn.scene().camera, fit: window.__cairn.frame() }));
  const cb = await page.locator('canvas').first().boundingBox();
  if (!p || !cb || !st.fit) return null;
  return project(cameraBasis(st.cam, K.CAMERA_TARGET_Y), p, { x: cb.x, y: cb.y, w: cb.width, h: cb.height }, st.fit.fovScale);
}

const centres = (page) => page.evaluate(() => window.__cairn.objectCentres());

/** In the page: each object's bound centre on a heightmap rebuilt from the scene, as the engine should seat it. */
function seatedCentres() {
  return Promise.all([import('/src/terrain/index.ts'), import('/src/objects/index.ts')]).then(([t, o]) => {
    const s = window.__cairn.scene();
    const h = t.buildHeightmap(s.terrain);
    return s.objects.map((obj) => o.objectBound(obj, o.objectOrigin(h, obj)).centre);
  });
}

const sameCentres = (a, b) => a.length === b.length && a.every((c, i) => c.every((v, j) => Math.abs(v - b[i][j]) < 1e-6));

/** Render, wait for the result, download the PNG and decode it. */
async function renderPng(page) {
  const t0 = Date.now();
  await page.getByTestId('render').click();
  await page.waitForFunction(() => window.__cairn.status().phase !== 'rendering', null, { timeout: 60_000, polling: 50 });
  const wallMs = Date.now() - t0;
  const status = await page.evaluate(() => window.__cairn.status());
  if (status.phase !== 'result') return { status, wallMs, png: null };
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), page.getByTestId('download-png').click()]);
  return { status, wallMs, png: decodePng(readFileSync(await download.path())) };
}

/**
 * Preview frames drawn per second while trusted mouse moves stream in faster than the display
 * refreshes (the method of the core flow's orbit check, which explains why it is not awaited).
 */
async function streamOrbitFps(page, cx, cy, ms = 2500) {
  const cdp = await page.context().newCDPSession(page);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const s0 = await page.evaluate(() => ({ f: window.__cairn.frames(), t: performance.now() }));
  const sent = [];
  const end = Date.now() + ms;
  for (let i = 0; Date.now() < end; i++) {
    sent.push(
      cdp
        .send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx + Math.sin(i / 30) * 180, y: cy + Math.cos(i / 37) * 40, button: 'left', buttons: 1 })
        .catch(() => {}),
    );
    await new Promise((r) => setTimeout(r, 4));
  }
  const s1 = await page.evaluate(() => ({ f: window.__cairn.frames(), t: performance.now() }));
  await Promise.all(sent);
  await page.mouse.up();
  await cdp.detach().catch(() => {});
  return ((s1.f - s0.f) * 1000) / (s1.t - s0.t);
}

/**
 * 24. Objects through the interface (1440 x 900, the default scene): the Land | Objects switch,
 * Add at the frame centre and the render that shows it, the selected object's controls (one
 * undo step each), picking and dragging in the viewport, Delete, Escape, the tool keys, a drag
 * on the Land page, sculpting under an object, and a link that carries the objects.
 * Returns the default scene's render, which the worst-case render is compared with.
 */
async function objectChecks(browser, base) {
  const origin = base.replace(/\/$/, '');
  const { ctx, page, ok } = await openApp(browser, base, 'objects', { viewport: { width: 1440, height: 900 } });
  if (!check('objects: a fresh studio becomes ready', ok)) return ctx.close();
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const tid = (id) => page.getByTestId(id);
  const K = await appConstants(page);
  const objects = () => page.evaluate(() => window.__cairn.scene().objects);
  const selection = () => page.evaluate(() => window.__cairn.selection());
  const canvas = page.locator('canvas').first();
  await page.mouse.move(5, 5);

  // The default scene's render before any object: what the object renders are compared with.
  const plain = await renderPng(page);
  await page.keyboard.press('Escape');

  // The switch: the Objects slab takes the place of Terrain and Sculpt, the focus stays on the switch.
  await tid('rack-page-objects').click();
  const pageState = await page.evaluate(() => {
    const shown = (sel) => {
      const el = document.querySelector(sel);
      return !!el && getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().height > 0;
    };
    return {
      objects: shown('.slab--objects'),
      terrain: shown('.slab--terrain'),
      sculpt: shown('.slab--sculpt'),
      selected: document.querySelector('[data-testid="rack-page-objects"]')?.getAttribute('aria-selected'),
      focus: document.activeElement?.dataset?.testid ?? document.activeElement?.tagName,
      hint: document.querySelector('[data-testid="object-hint"]')?.textContent ?? null,
      editControls: document.querySelectorAll('[data-testid="object-size"], [data-testid="object-delete"]').length,
      count: document.querySelector('[data-testid="object-count"]')?.textContent ?? null,
    };
  });
  check(
    'objects: the Objects switch shows the Objects slab in place of Terrain and Sculpt, with the count, a hint and no edit controls',
    pageState.objects && !pageState.terrain && !pageState.sculpt && pageState.selected === 'true' && pageState.focus === 'rack-page-objects' && !!pageState.hint && pageState.editControls === 0 && pageState.count === '0/12',
    pageState,
  );

  // Add: a sphere where the frame's centre meets the land, selected, lit, drawn; one undo step.
  const before = await previewFrame(page);
  const framesAtAdd = await page.evaluate(() => window.__cairn.frames());
  await tid('object-add-sphere').click();
  const added = await objects();
  const sel0 = await selection();
  const chipLit = await page.evaluate(() => document.querySelector('[data-testid="object-chip-0"]')?.getAttribute('aria-checked'));
  const shownIn = await objectsShown(page, 30_000, framesAtAdd);
  const after = await previewFrame(page);
  const fit = await page.evaluate(() => window.__cairn.frame());
  const cb = await canvas.boundingBox();
  const k = after.width / cb.width;
  const frameBox = { x: Math.round(fit.x * k), y: Math.round(fit.y * k), w: Math.round(fit.w * k), h: Math.round(fit.h * k) };
  const previewDiff = diffStats(before, after, frameBox);
  const c0 = (await centres(page))[0];
  const base0 = c0 && added[0] ? await onScreen(page, [c0[0], c0[1] - added[0].size, c0[2]], K) : null;
  const centreOff = base0 ? Math.hypot(base0.x - (cb.x + fit.x + fit.w / 2), base0.y - (cb.y + fit.y + fit.h / 2)) : null;
  await focusPage(page);
  await page.keyboard.press('Control+z');
  const undone = await objects();
  await page.keyboard.press('Control+y');
  const redone = await objects();
  metrics.objectsShownAfterAddMs = shownIn.ms;
  check(
    'objects: Add drops a sphere at the frame centre, selected, one undo step',
    added.length === 1 &&
      added[0].kind === 'sphere' &&
      sel0 === 0 &&
      chipLit === 'true' &&
      !shownIn.pending &&
      previewDiff?.differ > 200 &&
      centreOff !== null &&
      centreOff < 3 &&
      undone.length === 0 &&
      deepEqual(redone, added),
    { object: added[0], sel0, chipLit, shownIn, previewDiff, centreOffPx: centreOff && Math.round(centreOff * 10) / 10, undone: undone.length },
  );

  // Its render: the PNG changes where the sphere is, and Escape leaves the render before the selection.
  await tid('object-chip-0').click();
  const withSphere = await renderPng(page);
  const st = await page.evaluate(() => window.__cairn.scene().camera);
  const inRender = project(cameraBasis(st, K.CAMERA_TARGET_Y), c0, { x: 0, y: 0, w: 1280, h: 720 }, 1);
  const sphereBox = inRender && { x: Math.round(inRender.x - 50), y: Math.round(inRender.y - 50), w: 100, h: 100 };
  const pngDiff = plain.png && withSphere.png ? diffStats(plain.png, withSphere.png, sphereBox) : null;
  const pngDiffAll = plain.png && withSphere.png ? diffStats(plain.png, withSphere.png) : null;
  check(
    'objects: a render with the sphere differs from the plain render where the sphere stands, 32 samples',
    withSphere.status.samples === 32 && pngDiff?.max > 40 && pngDiff.differ > 600 && pngDiffAll.differ < 1280 * 720 * 0.2,
    { status: withSphere.status, sphereBox, pngDiff, pngDiffAll },
  );
  await focusPage(page);
  await page.keyboard.press('Escape');
  const esc1 = { phase: (await page.evaluate(() => window.__cairn.status())).phase, selection: await selection() };
  await page.keyboard.press('Escape');
  const esc2 = { phase: (await page.evaluate(() => window.__cairn.status())).phase, selection: await selection() };
  check('objects: Escape leaves a render first, then clears the selection', esc1.phase === 'idle' && esc1.selection === 0 && esc2.selection === null, {
    esc1,
    esc2,
  });

  // The selected object's controls: Size, Lift, a finish and Duplicate, one undo step each.
  await tid('object-chip-0').click();
  const s0 = await objects();
  await sliderKey(page, 'object-size', 'End');
  const s1 = await objects();
  await sliderClick(page, 'object-lift', 0.6);
  const s2 = await objects();
  await tid('object-material-gold').click();
  const s3 = await objects();
  await tid('object-duplicate').click();
  const s4 = await objects();
  const selDup = await selection();
  const undos = [];
  for (let i = 0; i < 4; i++) {
    await tid('undo').click();
    undos.push(await objects());
  }
  const redos = [];
  for (let i = 0; i < 4; i++) {
    await tid('redo').click();
    redos.push(await objects());
  }
  const copy = s4[1];
  check(
    'objects: Size, Lift, a finish and Duplicate edit the selected object, one undo step each',
    s1[0].size === 0.4 &&
      Math.abs(s2[0].lift - (-0.1 + 0.6 * 0.6)) < 0.06 &&
      s3[0].material === 'gold' &&
      s4.length === 2 &&
      !!copy &&
      copy.material === 'gold' &&
      Math.abs(Math.abs(copy.u - s3[0].u) - 0.03) < 1e-9 &&
      Math.abs(Math.abs(copy.v - s3[0].v) - 0.03) < 1e-9 &&
      selDup === 1 &&
      deepEqual(undos, [s3, s2, s1, s0]) &&
      deepEqual(redos, [s1, s2, s3, s4]),
    { s1: s1[0], s2: s2[0], s3: s3[0], s4, selDup, undos: undos.map((o) => o.length) },
  );
  for (let i = 0; i < 4; i++) await tid('undo').click();
  await focusPage(page);
  await page.keyboard.press('Escape');

  // Clicking the projected centre of the object selects it: the CPU and the shader agree (R2.6).
  await settle(page);
  const one = (await objects())[0];
  const p0 = await onScreen(page, (await centres(page))[0], K);
  await page.mouse.click(p0.x, p0.y);
  const picked = await selection();
  check('objects: clicking the projected centre of an object selects it', deepEqual(await objects(), s0) && picked === 0, { p0, picked });

  // A drag on it moves it on the land, as one undo step; the camera stays put.
  const camBefore = await stableCamera(page);
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(p0.x + 90, p0.y + 25, { steps: 12 });
  await page.mouse.up();
  const moved = (await objects())[0];
  const camAfter = await stableCamera(page);
  const seated = sameCentres(await centres(page), await page.evaluate(seatedCentres));
  await focusPage(page);
  await page.keyboard.press('Control+z');
  const back = (await objects())[0];
  const onGrid = (x) => Math.abs(x * 1000 - Math.round(x * 1000)) < 1e-6;
  check(
    'objects: dragging an object moves it on the land as one undo step, and the camera stays',
    (moved.u !== one.u || moved.v !== one.v) && onGrid(moved.u) && onGrid(moved.v) && seated && deepEqual(camAfter, camBefore) && deepEqual(back, one),
    { one, moved, back, seated },
  );

  // A click on empty water clears the selection; an orbit drag from there keeps it.
  const water = { x: cb.x + fit.x + fit.w * 0.12, y: cb.y + fit.y + fit.h * 0.9 };
  await page.mouse.click(water.x, water.y);
  const afterClick = await selection();
  const p1 = await onScreen(page, (await centres(page))[0], K);
  await page.mouse.click(p1.x, p1.y);
  const reselected = await selection();
  const camOrbit0 = await stableCamera(page);
  await page.mouse.move(water.x, water.y);
  await page.mouse.down();
  await page.mouse.move(water.x + 120, water.y - 10, { steps: 8 });
  await page.mouse.up();
  const camOrbit1 = await stableCamera(page);
  const afterOrbit = await selection();
  check(
    'objects: a click on empty ground clears the selection, an orbit drag keeps it',
    afterClick === null && reselected === 0 && afterOrbit === 0 && camOrbit1.yaw !== camOrbit0.yaw && deepEqual((await objects())[0], one),
    { afterClick, reselected, afterOrbit, yaw: [camOrbit0.yaw, camOrbit1.yaw] },
  );
  await tid('reset-view').click();
  await stableCamera(page);

  // Delete removes the selected object (Backspace does too, on a Mac), and Ctrl+Z brings it back.
  const kept = await objects();
  await page.keyboard.press('Delete');
  const afterDelete = { objects: (await objects()).length, selection: await selection() };
  await page.keyboard.press('Control+z');
  const restored = await objects();
  check('objects: Delete removes the selected object and Ctrl+Z restores it', afterDelete.objects === 0 && afterDelete.selection === null && deepEqual(restored, kept), {
    afterDelete,
    restored: restored.length,
  });

  // A tool key brings the Land page back with that tool.
  await tid('object-chip-0').click();
  await focusPage(page);
  await page.keyboard.press('2');
  const toolState = await page.evaluate(() => ({
    land: document.querySelector('[data-testid="rack-page-land"]')?.getAttribute('aria-selected'),
    raise: document.querySelector('[data-testid="tool-raise"]')?.getAttribute('aria-pressed'),
    objectsHidden: getComputedStyle(document.querySelector('.slab--objects')).visibility === 'hidden',
    selection: window.__cairn.selection(),
  }));
  check('objects: a tool key switches back to the Land page', toolState.land === 'true' && toolState.raise === 'true' && toolState.objectsHidden && toolState.selection === null, toolState);

  // On the Land page, with the Orbit tool, a drag that starts on an object orbits.
  await page.keyboard.press('1');
  await settle(page);
  const p2 = await onScreen(page, (await centres(page))[0], K);
  const camLand0 = await stableCamera(page);
  await page.mouse.move(p2.x, p2.y);
  await page.mouse.down();
  await page.mouse.move(p2.x - 100, p2.y + 6, { steps: 8 });
  await page.mouse.up();
  const camLand1 = await stableCamera(page);
  check(
    'objects: on the Land page a drag that starts on an object orbits',
    camLand1.yaw !== camLand0.yaw && deepEqual(await objects(), kept) && (await selection()) === null,
    { yaw: [camLand0.yaw, camLand1.yaw] },
  );
  await tid('reset-view').click();
  await stableCamera(page);

  // Sculpting under the object lifts it while the stroke is drawn, and the preview shows it.
  await page.keyboard.press('2');
  await settle(page);
  const cBefore = (await centres(page))[0];
  const baseAt = await onScreen(page, [cBefore[0], cBefore[1] - kept[0].size, cBefore[2]], K);
  const boxAt = await onScreen(page, cBefore, K);
  const kk = before.width / cb.width;
  const objBox = { x: Math.round((boxAt.x - cb.x - 40) * kk), y: Math.round((boxAt.y - cb.y - 40) * kk), w: Math.round(80 * kk), h: Math.round(80 * kk) };
  const pre = await previewFrame(page);
  await page.mouse.move(baseAt.x, baseAt.y);
  await page.mouse.down();
  for (let i = 0; i < 24; i++) await page.mouse.move(baseAt.x + Math.cos(i / 2) * 14, baseAt.y + Math.sin(i / 2) * 6);
  await page.waitForTimeout(120);
  const cMid = (await centres(page))[0];
  await page.mouse.up();
  const cAfter = (await centres(page))[0];
  const post = await previewFrame(page);
  const sculptDiff = diffStats(pre, post, objBox);
  check(
    'objects: sculpting under an object lifts it during the stroke, and the preview changes there',
    cMid[1] > cBefore[1] + 0.001 && cAfter[1] >= cMid[1] && sculptDiff?.differ > 100 && sameCentres(await centres(page), await page.evaluate(seatedCentres)),
    { y: [cBefore[1], cMid[1], cAfter[1]], sculptDiff },
  );
  await page.keyboard.press('1');

  // The link carries the objects: copy it and reopen it.
  await tid('rack-page-objects').click();
  await tid('object-add-cairn').click();
  await tid('object-material-checker').click();
  const sceneAtCopy = await page.evaluate(() => window.__cairn.scene());
  await tid('copy-link').click();
  await page.waitForTimeout(200);
  let link = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  if (!link.includes('#scene=')) link = await page.evaluate(() => location.href);
  const reopen = await ctx.newPage();
  watchConsole(reopen, 'objects-link');
  await reopen.goto(link, { waitUntil: 'load' });
  await waitReady(reopen);
  const reopened = await reopen.evaluate(() => window.__cairn.scene());
  const reopenShown = await objectsShown(reopen);
  check('objects: copy link reopens the same objects', deepEqual(reopened, sceneAtCopy) && reopened.objects.length === 2 && !reopenShown.pending, {
    objects: reopened.objects,
    linkLength: link.length,
  });
  await reopen.close();
  if (SHOTS) await page.screenshot({ path: resolve(root, 'shots', 'e2e-objects.png') });
  await ctx.close();
  return plain.png;
}

/**
 * 25. The worst case through the real app (task 7.1): twelve of the largest objects from a link
 * keep the orbit at 30 fps and render 1280 x 720 with all 32 samples in under 20 s, and on a
 * second load of an objects link the objects show within 3 s of the first frame.
 */
async function objectLinkChecks(browser, base, links, plainPng) {
  const { ctx, page, ok } = await openApp(browser, links.worst, 'objects-worst', { viewport: { width: 1440, height: 900 } });
  if (!check('objects: the worst-case link becomes ready', ok)) return ctx.close();
  const first = await objectsShown(page, 45_000);
  const n = (await page.evaluate(() => window.__cairn.scene().objects)).length;
  const cb = await page.locator('canvas').first().boundingBox();
  await settle(page);
  const fps = await streamOrbitFps(page, cb.x + cb.width / 2, cb.y + cb.height / 2);
  metrics.objectsWorstOrbitFps = Math.round(fps * 10) / 10;
  metrics.objectsWorstPreviewGpuMs = Math.round((await page.evaluate(() => window.__cairn.previewMs())) * 100) / 100;
  check(`objects: the worst-case link keeps orbiting at >= ${PREVIEW_FPS_BUDGET} fps`, n === 12 && !first.pending && fps >= PREVIEW_FPS_BUDGET, {
    objects: n,
    fps: metrics.objectsWorstOrbitFps,
    gpuMs: metrics.objectsWorstPreviewGpuMs,
  });
  await page.getByTestId('reset-view').click();
  await stableCamera(page);
  await settle(page);
  const worst = await renderPng(page);
  const diff = plainPng && worst.png ? diffStats(plainPng, worst.png) : null;
  metrics.objectsWorstRender = { wallMs: worst.wallMs, ...worst.status };
  check(
    `objects: the worst-case link renders 1280 x 720 with all 32 samples in under ${RENDER_BUDGET_MS / 1000} s`,
    worst.status.phase === 'result' &&
      worst.status.width === 1280 &&
      worst.status.samples === 32 &&
      worst.status.elapsedMs < RENDER_BUDGET_MS &&
      worst.wallMs < RENDER_BUDGET_MS &&
      diff?.differ > 1280 * 720 * 0.25,
    { ...metrics.objectsWorstRender, diffWithoutObjects: diff },
  );
  if (SHOTS) await page.screenshot({ path: resolve(root, 'shots', 'e2e-objects-worst.png') });
  // A second load of an objects link: the objects programs come from the browser's shader cache.
  const again = await ctx.newPage();
  watchConsole(again, 'objects-second-load');
  await again.goto(links.demo, { waitUntil: 'load' });
  await waitReady(again);
  const second = await objectsShown(again);
  metrics.objectsShownMs = { firstLoad: first.ms, secondLoad: second.ms };
  check('objects: on a second load of an objects link the objects show within 3 s of the first frame', !second.pending && second.ms <= 3000, metrics.objectsShownMs);
  await ctx.close();
}

/**
 * In the page: whether each control can be reached by scrolling the page (the stacked editor):
 * scrolled into view, it is on top where a click lands.
 */
function reachControls(ids) {
  return Object.fromEntries(
    ids.map((testId) => {
      const el = document.querySelector(`[data-testid="${testId}"]`);
      if (!el) return [testId, 'missing'];
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      if (top && (top === el || el.contains(top))) return [testId, 'ok'];
      return [testId, `covered by ${top ? String(top.className?.baseVal ?? top.className ?? top.tagName).slice(0, 40) : 'nothing'}`];
    }),
  );
}

/**
 * 26. The Objects page fits (R6.2, R6.3): twelve objects from a link and one selected, every
 * Objects control, Material and Water on screen with no rack scrolling at four laptop sizes,
 * the Objects slab no taller than the Land page's Terrain and Sculpt, every slab title on one
 * line; and in the stacked editor every Objects control reached by scrolling, nothing sideways.
 */
async function objectLayoutChecks(browser, links) {
  const ids = [...objectControlIds(4), 'water-level', 'water-toggle', 'material-sandstone'];
  for (const [width, height] of [
    [1280, 630],
    [1093, 551],
    [1366, 768],
    [1440, 900],
  ]) {
    const { ctx, page, ok } = await openApp(browser, links.worst, `objects-${width}x${height}`, { viewport: { width, height } });
    if (ok) {
      await page.getByTestId('rack-page-objects').click();
      await page.getByTestId('object-chip-4').click();
      await page.mouse.move(5, 5);
      await page.waitForTimeout(150);
      const lay = await page.evaluate(probeLayout, ids);
      const heads = await page.evaluate(probeHeads);
      const fits = await page.evaluate(() => {
        const box = (sel) => document.querySelector(sel).getBoundingClientRect();
        const t = box('.slab--terrain');
        const s = box('.slab--sculpt');
        const o = box('.slab--objects');
        return {
          objects: Math.round(o.height * 10) / 10,
          land: Math.round((s.bottom - t.top) * 10) / 10,
          full: document.querySelector('.obj-adds__full')?.textContent ?? null,
          addDisabled: document.querySelector('[data-testid="object-add-sphere"]')?.disabled ?? null,
        };
      });
      const bad = [
        ...(lay.viewer ? ['phone viewer'] : []),
        ...Object.entries(lay.controls)
          .filter(([, v]) => v !== 'ok')
          .map(([key, v]) => `${key}: ${v}`),
        ...lay.racks.filter((r) => r.scrollTop !== 0 || r.over > 0).map((r) => `rack overflow ${JSON.stringify(r)}`),
        ...heads.filter((h) => h.lines !== 1 || h.spill > 0).map((h) => `${h.title}: ${h.lines} lines, ${h.spill} px out of its head`),
        ...(fits.objects > fits.land + 0.5 ? [`Objects slab ${fits.objects} px against Land ${fits.land} px`] : []),
        ...(fits.full !== '12 of 12 objects placed' || fits.addDisabled !== true ? [`at the cap: ${JSON.stringify(fits)}`] : []),
      ];
      check(
        `objects: the Objects page fits at ${width} x ${height} with 12 objects and one selected, Material and Water on screen, no rack scrolling`,
        bad.length === 0,
        bad.length ? { bad } : { ...fits, racks: lay.racks },
      );
      if (SHOTS && width === 1280) await page.screenshot({ path: resolve(root, 'shots', `e2e-objects-${width}x${height}.png`) });
    } else check(`objects: ${width} x ${height} page becomes ready`, false);
    await ctx.close();
  }
  for (const [width, height] of [
    [700, 900],
    [1280, 500],
  ]) {
    const { ctx, page, ok } = await openApp(browser, links.worst, `objects-stacked-${width}x${height}`, { viewport: { width, height } });
    if (ok) {
      await page.getByTestId('rack-page-objects').click();
      await page.getByTestId('object-chip-4').click();
      const reach = await page.evaluate(reachControls, objectControlIds(4));
      const lay = await page.evaluate(() => {
        const studio = document.querySelector('.studio');
        return {
          viewer: !!document.querySelector('.studio--narrow'),
          scrollWidth: Math.max(document.documentElement.scrollWidth, studio.scrollWidth),
        };
      });
      const bad = Object.entries(reach).filter(([, v]) => v !== 'ok');
      check(
        `objects: the stacked editor at ${width} x ${height} reaches every Objects control, with no sideways scroll`,
        !lay.viewer && lay.scrollWidth <= width && bad.length === 0,
        { ...lay, bad },
      );
    } else check(`objects: ${width} x ${height} stacked page becomes ready`, false);
    await ctx.close();
  }
}

/** 27. The phone viewer opens a link with objects: the same scene, drawn with its objects, no Objects page, and a tap selects nothing. */
async function objectPhoneCheck(browser, links) {
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await phone.newPage();
  watchConsole(page, 'objects-phone');
  await page.goto(links.demo, { waitUntil: 'load' });
  const ok = await waitReady(page);
  if (!check('objects: the phone viewer opens a link with objects', ok)) return phone.close();
  const shownIn = await objectsShown(page);
  await settle(page, 600);
  const K = await appConstants(page);
  const s = await page.evaluate(() => window.__cairn.scene());
  const layout = await page.evaluate(() => ({
    viewer: !!document.querySelector('.studio--narrow'),
    objectControls: document.querySelectorAll('[data-testid^="object-"], [data-testid^="rack-page-"]').length,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  const withObjects = decodePng(await page.locator('canvas').first().screenshot());
  // The same link without its objects, for the pixels the objects change.
  const plainPage = await phone.newPage();
  watchConsole(plainPage, 'objects-phone-plain');
  const plainLink = await page.evaluate(async () => {
    const { sceneToUrl } = await import('/src/scene/serialize.ts');
    return sceneToUrl({ ...window.__cairn.scene(), objects: [] });
  });
  await plainPage.goto(plainLink, { waitUntil: 'load' });
  await waitReady(plainPage);
  await settle(plainPage, 600);
  const without = decodePng(await plainPage.locator('canvas').first().screenshot());
  const drawn = diffStats(without, withObjects);
  // A tap on the chrome sphere: the viewer orbits at most, it never selects or moves an object.
  const tapAt = await onScreen(page, (await centres(page))[0], K);
  if (tapAt) await page.touchscreen.tap(tapAt.x, tapAt.y);
  await page.waitForTimeout(200);
  const afterTap = { selection: await page.evaluate(() => window.__cairn.selection()), objects: (await page.evaluate(() => window.__cairn.scene())).objects };
  check(
    'objects: the phone viewer draws the objects of a link, shows no Objects controls, and a tap does not select',
    deepEqual(s, links.demoScene) &&
      !shownIn.pending &&
      layout.viewer &&
      layout.objectControls === 0 &&
      layout.scrollWidth <= 390 &&
      drawn?.differ > 500 &&
      afterTap.selection === null &&
      deepEqual(afterTap.objects, s.objects),
    { ...layout, shownIn, drawn, tapAt, selection: afterTap.selection },
  );
  await phone.close();
}

/** In the page (CSS px): where a world point lands in the viewport, through the preview's lens. */
async function projectedCentres(page, K) {
  const cs = await centres(page);
  const out = [];
  for (const c of cs) out.push(await onScreen(page, c, K));
  return out;
}

/**
 * 28. The verification round's fixes (objects spec, Nov 29): a drag or a slider held still for
 * over a second is still one undo step; Delete or Escape during a drag ends it (the other
 * objects stay, one undo step); the keyboard focus stays in the Objects slab after Delete and
 * Escape; picking agrees with the silhouettes the GPU draws (sphere, ring, cairn); an objects
 * program that cannot be built stops the preview from redrawing and the render falls back; a
 * render that waits for its program shows the frozen preview with the clock running, and the
 * preview says the objects are being prepared.
 */
async function objectRoundChecks(browser, links) {
  const { ctx, page, ok } = await openApp(browser, links.row, 'objects-round', { viewport: { width: 1440, height: 900 } });
  if (!check('objects round: a link with three objects becomes ready', ok)) return ctx.close();
  const K = await appConstants(page);
  const tid = (id) => page.getByTestId(id);
  const objects = () => page.evaluate(() => window.__cairn.scene().objects);
  const selection = () => page.evaluate(() => window.__cairn.selection());
  await objectsShown(page);
  await tid('rack-page-objects').click();
  await page.waitForTimeout(100);
  await settle(page);

  // A drag that pauses 1.2 s with the button held is one undo step (R8.2), and so is a Size
  // slider held still as long (R7.6).
  const start = await objects();
  let p = (await projectedCentres(page, K))[0];
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x - 10, p.y + 1, { steps: 4 });
  await page.waitForTimeout(1200);
  await page.mouse.move(p.x - 20, p.y + 2, { steps: 4 });
  await page.mouse.up();
  const dragged = await objects();
  await focusPage(page);
  await page.keyboard.press('Control+z');
  const dragUndone = await objects();
  await tid('object-chip-0').click();
  const size = await tid('object-size').boundingBox();
  const sizeAt = (f) => ({ x: size.x + 8 + (size.width - 16) * f, y: size.y + size.height / 2 });
  const s0 = await objects();
  await page.mouse.move(sizeAt(0.2).x, sizeAt(0.2).y);
  await page.mouse.down();
  await page.mouse.move(sizeAt(0.35).x, sizeAt(0.35).y, { steps: 4 });
  await page.waitForTimeout(1200);
  await page.mouse.move(sizeAt(0.6).x, sizeAt(0.6).y, { steps: 4 });
  await page.mouse.up();
  const sized = await objects();
  await focusPage(page);
  await page.keyboard.press('Control+z');
  const sizeUndone = await objects();
  check(
    'objects round: a drag or a Size slider held still for over a second is still one undo step',
    (dragged[0].u !== start[0].u || dragged[0].v !== start[0].v) && deepEqual(dragUndone, start) && sized[0].size !== s0[0].size && deepEqual(sizeUndone, s0),
    { start: start[0], dragged: dragged[0], dragUndone: dragUndone[0], size: [s0[0].size, sized[0].size, sizeUndone[0].size] },
  );
  await page.keyboard.press('Escape');

  // Delete during a drag ends it: the next object (now at the dragged index) never moves.
  // Escape during a drag ends it too, and the moves so far are one undo step.
  await settle(page);
  p = (await projectedCentres(page, K))[0];
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 6, p.y + 2, { steps: 3 });
  const selDuring = await selection();
  await page.keyboard.press('Delete');
  const afterDelete = await objects();
  await page.mouse.move(p.x + 16, p.y + 5, { steps: 3 });
  await page.mouse.up();
  const afterDrag = await objects();
  await focusPage(page);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  const restored = await objects();
  await settle(page);
  p = (await projectedCentres(page, K))[0];
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 6, p.y + 2, { steps: 3 });
  await page.keyboard.press('Escape');
  const selAfterEscape = await selection();
  await page.mouse.move(p.x + 16, p.y + 5, { steps: 3 });
  await page.mouse.up();
  const escaped = await objects();
  await focusPage(page);
  await page.keyboard.press('Control+z');
  const escapeUndone = await objects();
  check(
    'objects round: Delete or Escape during a drag ends it: the other objects stay put, and one undo step undoes the drag',
    selDuring === 0 &&
      afterDelete.length === 2 &&
      deepEqual(afterDrag, afterDelete) &&
      deepEqual(restored, start) &&
      selAfterEscape === null &&
      deepEqual(escaped.slice(1), start.slice(1)) &&
      deepEqual(escapeUndone, start),
    { afterDelete: afterDelete.map((o) => [o.kind, o.u, o.v]), afterDrag: afterDrag.map((o) => [o.kind, o.u, o.v]), escaped: escaped[0], escapeUndone: escapeUndone[0] },
  );

  // The keyboard focus stays in the Objects slab: Delete with the keyboard on the Delete button,
  // Escape with it on Duplicate, Delete pressed on the Size slider.
  const focusInSlab = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      return { inside: !!a && !!a.closest('.slab--objects'), at: a?.dataset?.testid ?? a?.tagName };
    });
  await tid('object-chip-1').click();
  await tid('object-delete').focus();
  await page.keyboard.press('Enter');
  const f1 = { ...(await focusInSlab()), n: (await objects()).length };
  await tid('object-chip-0').click();
  await tid('object-duplicate').focus();
  await page.keyboard.press('Escape');
  const f2 = { ...(await focusInSlab()), selection: await selection() };
  await tid('object-chip-0').click();
  await tid('object-size').focus();
  await page.keyboard.press('Delete');
  const f3 = { ...(await focusInSlab()), n: (await objects()).length };
  check(
    'objects round: after Delete (button or key) and Escape the keyboard focus stays in the Objects slab',
    f1.inside && f1.n === 2 && f2.inside && f2.selection === null && f3.inside && f3.n === 1,
    { f1, f2, f3 },
  );
  await ctx.close();

  // Picking agrees with what the GPU draws: each object's silhouette is the set of pixels that
  // change when its finish goes from matte clay to checker (same shadows, no water to mirror it).
  const pick = await openApp(browser, links.pickMatte, 'objects-pick', { viewport: { width: 1440, height: 900 } });
  if (check('objects round: the pick scene becomes ready', pick.ok)) {
    const pg = pick.page;
    await objectsShown(pg);
    await pg.getByTestId('rack-page-objects').click();
    const cb = await pg.locator('canvas').first().boundingBox();
    const matte = await previewFrame(pg);
    const framesBefore = await pg.evaluate(() => window.__cairn.frames());
    await pg.evaluate((h) => {
      location.hash = h;
    }, links.pickCheckerHash);
    await pg.waitForFunction(() => window.__cairn.scene().objects[0]?.material === 'checker', null, { timeout: 5000 });
    await objectsShown(pg, 10_000, framesBefore);
    const checker = await previewFrame(pg);
    const k = matte.width / cb.width;
    const proj = await projectedCentres(pg, K);
    const names = ['sphere', 'ring', 'cairn'];
    const results = [];
    for (let i = 0; i < 3; i++) {
      const c = proj[i];
      const cx = (c.x - cb.x) * k;
      const cy = (c.y - cb.y) * k;
      const half = 70 * k;
      const pts = [];
      const ch = matte.channels;
      for (let y = Math.max(0, Math.round(cy - half)); y < Math.min(matte.height, Math.round(cy + half)); y++) {
        for (let x = Math.max(0, Math.round(cx - half)); x < Math.min(matte.width, Math.round(cx + half)); x++) {
          const j = (y * matte.width + x) * ch;
          const d = Math.max(Math.abs(matte.pixels[j] - checker.pixels[j]), Math.abs(matte.pixels[j + 1] - checker.pixels[j + 1]), Math.abs(matte.pixels[j + 2] - checker.pixels[j + 2]));
          if (d > 24) pts.push([x, y]);
        }
      }
      const inMask = (x, y, r) => pts.some(([px, py]) => Math.hypot(px - x, py - y) <= r);
      const mx = pts.reduce((a, q) => a + q[0], 0) / Math.max(1, pts.length);
      const my = pts.reduce((a, q) => a + q[1], 0) / Math.max(1, pts.length);
      let best = pts[0];
      for (const q of pts) if (Math.hypot(q[0] - mx, q[1] - my) < Math.hypot(best[0] - mx, best[1] - my)) best = q;
      // A point at least 10 CSS px from every silhouette pixel, left of it on the centroid's row.
      let ox = Math.min(...pts.filter((q) => Math.abs(q[1] - my) <= 2).map((q) => q[0]), mx) - 10 * k;
      while (ox > 0 && inMask(ox, my, 10 * k)) ox -= 2 * k;
      const centreInside = inMask(cx, cy, 1.5 * k);
      const xs = pts.map((q) => q[0]);
      const ys = pts.map((q) => q[1]);
      const centreInBox = cx >= Math.min(...xs) && cx <= Math.max(...xs) && cy >= Math.min(...ys) && cy <= Math.max(...ys);
      await pg.keyboard.press('Escape');
      await pg.mouse.click(cb.x + best[0] / k, cb.y + best[1] / k);
      const picked = await pg.evaluate(() => window.__cairn.selection());
      await pg.mouse.click(cb.x + ox / k, cb.y + my / k);
      const cleared = await pg.evaluate(() => window.__cairn.selection());
      results.push({ kind: names[i], pixels: pts.length, centreInside, centreInBox, picked, cleared });
    }
    check(
      'objects round: picking agrees with the drawn silhouettes of a sphere, a ring and a cairn (inside selects, 10 px outside clears)',
      results.every((r) => r.pixels > 150 && r.centreInBox && r.picked === names.indexOf(r.kind) && r.cleared === null) &&
        results[0].centreInside &&
        results[2].centreInside,
      results,
    );
  }
  await pick.ctx.close();

  // An objects program that cannot be built (simulated with an #error): the preview draws the
  // scene without them once, then rests (no endless redraw), and Render falls back to the plain
  // program with all its samples. The two shader errors are expected here, and only they.
  const failCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await failCtx.addInitScript(() => {
    const orig = WebGL2RenderingContext.prototype.shaderSource;
    WebGL2RenderingContext.prototype.shaderSource = function (sh, src) {
      return orig.call(this, sh, src.includes('#define OBJECTS 1') ? src.replace('#define OBJECTS 1', '#define OBJECTS 1\n#error simulated objects compile failure') : src);
    };
  });
  const failPage = await failCtx.newPage();
  const failErrors = [];
  failPage.on('console', (m) => m.type() === 'error' && failErrors.push(m.text()));
  failPage.on('pageerror', (e) => failErrors.push(String(e.message || e)));
  await failPage.goto(links.demo, { waitUntil: 'load' });
  if (check('objects round: a link with objects opens when the objects program cannot be built', await waitReady(failPage))) {
    await failPage.mouse.move(5, 5);
    await failPage.waitForFunction(() => !window.__cairn.objectsPending(), null, { timeout: 45_000, polling: 100 }).catch(() => {});
    await failPage.waitForTimeout(500);
    const a = await failPage.evaluate(() => ({ f: window.__cairn.frames(), pending: window.__cairn.objectsPending() }));
    await failPage.waitForTimeout(2000);
    const b = await failPage.evaluate(() => window.__cairn.frames());
    const fell = await renderPng(failPage);
    const expected = failErrors.length > 0 && failErrors.every((e) => e.includes('simulated objects compile failure') || e.includes('shader failed'));
    check(
      'objects round: when the objects program cannot be built the preview stops redrawing, and Render falls back with all 32 samples',
      !a.pending && b - a.f <= 1 && fell.status.phase === 'result' && fell.status.samples === 32 && expected,
      { pending: a.pending, idleFrames: b - a.f, render: fell.status, errors: failErrors.map((e) => e.slice(0, 80)) },
    );
  }
  await failCtx.close();

  // Programs still compiling (held back here; on a first visit the objects programs take several
  // seconds): the preview says the objects are being prepared, and Render shows the frozen preview
  // in its frame with the clock running, then renders all 32 samples once the program is ready.
  const holdCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await holdCtx.addInitScript(() => {
    const COMPLETION_STATUS_KHR = 0x91b1;
    const orig = WebGL2RenderingContext.prototype.getProgramParameter;
    WebGL2RenderingContext.prototype.getProgramParameter = function (prog, pname) {
      if (pname === COMPLETION_STATUS_KHR && !window.__releaseCompiles) return false;
      return orig.call(this, prog, pname);
    };
  });
  const hold = await holdCtx.newPage();
  watchConsole(hold, 'objects-hold');
  await hold.goto(links.row.replace(/#.*$/, ''), { waitUntil: 'load' });
  if (check('objects round: a studio whose programs are still compiling becomes ready', await waitReady(hold))) {
    await hold.mouse.move(5, 5);
    await hold.getByTestId('rack-page-objects').click();
    await hold.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    const framesAtAdd = await hold.evaluate(() => window.__cairn.frames());
    await hold.getByTestId('object-add-sphere').click();
    await hold.waitForFunction((f) => window.__cairn.frames() > f, framesAtAdd, { timeout: 5000 }).catch(() => {});
    await hold.waitForTimeout(150);
    const badge = await hold.evaluate(() => ({
      text: document.querySelector('[data-testid="preview-badge"]')?.textContent ?? null,
      pending: window.__cairn.objectsPending(),
    }));
    await hold.keyboard.press('r');
    await hold.waitForTimeout(1200);
    const t1 = await hold.evaluate(() => window.__cairn.status());
    const chip1 = await hold.getByTestId('render-status').textContent().catch(() => null);
    const fit = await hold.evaluate(() => window.__cairn.frame());
    const canvasPng = decodePng(await hold.locator('canvas').first().screenshot());
    const kk = canvasPng.width / (await hold.locator('canvas').first().boundingBox()).width;
    const frameStats = imageStats(canvasPng, { x: Math.round(fit.x * kk), y: Math.round(fit.y * kk), w: Math.round(fit.w * kk), h: Math.round(fit.h * kk) });
    await hold.waitForTimeout(800);
    const t2 = await hold.evaluate(() => window.__cairn.status());
    await hold.evaluate(() => {
      window.__releaseCompiles = true;
    });
    await hold.waitForFunction(() => window.__cairn.status().phase !== 'rendering', null, { timeout: 60_000, polling: 50 });
    const done = await hold.evaluate(() => window.__cairn.status());
    await hold.keyboard.press('Escape');
    const shown = await objectsShown(hold, 30_000);
    const badgeAfter = await hold.evaluate(() => document.querySelector('[data-testid="preview-badge"]')?.textContent ?? null);
    check(
      'objects round: while the objects compile the preview says so; Render shows the frozen preview with the clock running, then all 32 samples',
      badge.pending &&
        /preparing objects/i.test(badge.text ?? '') &&
        t1.phase === 'rendering' &&
        t1.stage === 'preparing' &&
        t2.stage === 'preparing' &&
        t2.elapsedMs > t1.elapsedMs + 400 &&
        /preparing objects/i.test(chip1 ?? '') &&
        frameStats.mean > 60 &&
        done.phase === 'result' &&
        done.samples === 32 &&
        !shown.pending &&
        /live preview/i.test(badgeAfter ?? ''),
      { badge, t1: { stage: t1.stage, elapsedMs: Math.round(t1.elapsedMs) }, t2: { stage: t2.stage, elapsedMs: Math.round(t2.elapsedMs) }, chip1, frameStats, done, badgeAfter },
    );
  }
  await holdCtx.close();
}

// ------------------------------------------------------------------ terrain shaping

/**
 * Preview frames drawn per second while trusted mouse moves sweep a slider's thumb back and
 * forth inside its track (every move changes the value, so every frame has a new terrain).
 */
async function streamSliderFps(page, testId, ms = 2000) {
  const box = await page.getByTestId(testId).boundingBox();
  const cy = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await page.mouse.move(box.x + box.width * 0.5, cy);
  await page.mouse.down();
  const s0 = await page.evaluate(() => ({ f: window.__cairn.frames(), t: performance.now() }));
  const sent = [];
  const end = Date.now() + ms;
  for (let i = 0; Date.now() < end; i++) {
    const x = box.x + box.width * (0.5 + 0.42 * Math.sin(i / 9));
    sent.push(cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: cy, button: 'left', buttons: 1 }).catch(() => {}));
    await new Promise((r) => setTimeout(r, 4));
  }
  const s1 = await page.evaluate(() => ({ f: window.__cairn.frames(), t: performance.now() }));
  await Promise.all(sent);
  await page.mouse.up();
  await cdp.detach().catch(() => {});
  return ((s1.f - s0.f) * 1000) / (s1.t - s0.t);
}

/**
 * 26. Terrain shaping through the interface (1440 x 900, the default scene): the Shape page,
 * one undo step per Roughness drag with the heightmap restored exactly, a shaped and sculpted
 * link (a new page and the phone viewer), a preset pick resetting the shape, Randomize keeping
 * it, Flatten waiting for Terraces, a tool key bringing the Brush page back, and the preview's
 * frame rate while a Shape slider is dragged (terrain-shaping R4 to R6, R8.4, R9.4).
 */
async function shapeChecks(browser, base) {
  const origin = base.replace(/\/$/, '');
  const { ctx, page, ok } = await openApp(browser, base, 'shape', { viewport: { width: 1440, height: 900 } });
  if (!check('shape: a fresh studio becomes ready', ok)) return ctx.close();
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const tid = (id) => page.getByTestId(id);
  const scene = () => page.evaluate(() => window.__cairn.scene());
  const heights = () => page.evaluate(() => window.__cairn.heights());
  const activePage = () => page.evaluate(() => document.querySelector('.slab--sculpt .page.is-active')?.dataset.page ?? null);
  const DEFAULT_SHAPE = await page.evaluate(async () => JSON.parse(JSON.stringify((await import('/src/scene/defaults.ts')).DEFAULT_SHAPE)));
  await page.mouse.move(5, 5);

  // (a) The Sculpt slab opens on Brush; Shape shows the sliders. One Roughness drag is one undo
  // step: Undo restores the shape and the heightmap exactly, Redo brings both back.
  const first = await activePage();
  await tid('sculpt-tab-shape').click();
  const shown = await page.evaluate(
    (ids) => ids.map((id) => document.querySelector(`[data-testid="${id}"]`)?.checkVisibility({ visibilityProperty: true }) ?? false),
    SHAPE_IDS,
  );
  check(
    'the Sculpt slab opens on its Brush page, and the Shape switch shows Roughness, Erosion, Terraces and Flatten',
    first === 'brush' && (await activePage()) === 'shape' && shown.every(Boolean),
    { first, shown },
  );
  const s0 = await scene();
  const h0 = await heights();
  const rough = await tid('shape-roughness').boundingBox();
  const ry = rough.y + rough.height / 2;
  await page.mouse.move(rough.x + rough.width * 0.5, ry);
  await page.mouse.down();
  await page.mouse.move(rough.x + rough.width * 0.6, ry, { steps: 4 });
  await page.waitForTimeout(1200); // a drag held still is still one gesture
  await page.mouse.move(rough.x + rough.width * 0.82, ry, { steps: 6 });
  await page.mouse.up();
  const s1 = await scene();
  const h1 = await heights();
  await tid('undo').click();
  const undone = await scene();
  const hUndo = await heights();
  await tid('redo').click();
  const redone = await scene();
  const hRedo = await heights();
  check(
    'one Roughness drag (held still midway) sharpens the terrain as one undo step: Undo restores the shape and the heightmap exactly, Redo brings them back, the camera never moves',
    s1.terrain.shape.roughness > 1.3 &&
      h1 !== h0 &&
      deepEqual(s1.camera, s0.camera) &&
      deepEqual(undone.terrain.shape, s0.terrain.shape) &&
      hUndo === h0 &&
      deepEqual(redone.terrain.shape, s1.terrain.shape) &&
      hRedo === h1 &&
      deepEqual(undone.camera, s0.camera),
    { roughness: s1.terrain.shape.roughness, undone: undone.terrain.shape, h: [h0, h1, hUndo, hRedo] },
  );

  // (f) Flatten waits for Terraces: disabled at Off, enabled at 1.
  const flattenOff = await tid('shape-terrace-strength').isDisabled();
  await sliderKey(page, 'shape-terraces', 'ArrowRight');
  await until(page, () => window.__cairn.scene().terrain.shape.terraces === 1);
  const flattenOn = await tid('shape-terrace-strength').isDisabled();
  check('Flatten is disabled while Terraces is Off and enabled at 1', flattenOff && !flattenOn, { flattenOff, flattenOn });

  // (e) The preview keeps up while a Shape slider is dragged (R5.3: 30 fps with Erosion at 0).
  const dragFps = await streamSliderFps(page, 'shape-roughness');
  metrics.shapeDragFps = Math.round(dragFps * 10) / 10;
  check(`the preview draws ${PREVIEW_FPS_BUDGET} fps or better while the Roughness slider is dragged`, dragFps >= PREVIEW_FPS_BUDGET, {
    fps: metrics.shapeDragFps,
  });

  // With Erosion above 0 every frame of a Shape drag reruns the erosion pass: 20 fps or better (R5.3).
  const erosionFps = await streamSliderFps(page, 'shape-erosion');
  metrics.erosionDragFps = Math.round(erosionFps * 10) / 10;
  check('the preview draws 20 fps or better while the Erosion slider is dragged', erosionFps >= 20, { fps: metrics.erosionDragFps });

  // (b) Roughness about 1.4, Erosion about 0.5 and Terraces 6, one raise stroke on the shaped
  // land, then the link: a new page reaches ready within 3 s with the same heightmap.
  await sliderClick(page, 'shape-roughness', 0.7);
  await sliderClick(page, 'shape-erosion', 0.5);
  await sliderClick(page, 'shape-terraces', 0.5);
  await until(page, () => window.__cairn.scene().terrain.shape.terraces === 6);
  await tid('sculpt-tab-brush').click();
  await tid('tool-raise').click();
  const canvasBox = await page.locator('canvas').first().boundingBox();
  const cx = canvasBox.x + canvasBox.width / 2;
  const cy = canvasBox.y + canvasBox.height * 0.55;
  const strokes0 = (await scene()).terrain.strokes.length;
  await page.mouse.move(cx - 60, cy);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(cx - 60 + i * 6, cy + Math.sin(i / 4) * 10);
  await page.mouse.up();
  const sculpted = await until(page, (n) => window.__cairn.scene().terrain.strokes.length === n + 1 && window.__cairn.scene(), strokes0);
  await tid('tool-orbit').click();
  const hAtCopy = await heights();
  await tid('copy-link').click();
  await page.waitForTimeout(200);
  let link = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  if (!link.includes('#scene=')) link = await page.evaluate(() => location.href);
  const p2 = await ctx.newPage();
  watchConsole(p2, 'shape-link');
  const tOpen = Date.now();
  await p2.goto(link, { waitUntil: 'load' });
  const linkReady = await waitReady(p2);
  const readyMs = Date.now() - tOpen;
  metrics.shapedLinkReadyMs = readyMs;
  const reopened = await p2.evaluate(() => window.__cairn.scene());
  const hReopened = await p2.evaluate(() => window.__cairn.heights());
  check(
    'a shaped, eroded and sculpted link reopens in a new page within 3 s with the same scene and the same heightmap',
    !!sculpted &&
      linkReady &&
      readyMs <= 3000 &&
      deepEqual(reopened, sculpted) &&
      hReopened === hAtCopy &&
      sculpted.terrain.shape.terraces === 6 &&
      sculpted.terrain.shape.erosion > 0.3,
    { readyMs, shape: reopened.terrain.shape, strokes: reopened.terrain.strokes.length, linkLength: link.length },
  );
  await p2.close();

  // Every Shape control at its maximum (the costliest generation a link can ask for): ready within 3 s.
  const maxLink = await page.evaluate(async () => {
    const { sceneToUrl } = await import('/src/scene/serialize.ts');
    const s = window.__cairn.scene();
    return sceneToUrl({ ...s, terrain: { ...s.terrain, shape: { roughness: 2, erosion: 1, terraces: 12, terraceStrength: 1 } } });
  });
  const p3 = await ctx.newPage();
  watchConsole(p3, 'shape-max-link');
  const tMax = Date.now();
  await p3.goto(maxLink, { waitUntil: 'load' });
  const maxReady = await waitReady(p3);
  const maxMs = Date.now() - tMax;
  metrics.maxShapeLinkReadyMs = maxMs;
  const maxShape = await p3.evaluate(() => window.__cairn.scene().terrain.shape);
  check(
    'a link with every Shape control at its maximum reaches ready within 3 s',
    maxReady && maxMs <= 3000 && deepEqual(maxShape, { roughness: 2, erosion: 1, terraces: 12, terraceStrength: 1 }),
    { maxMs, maxShape },
  );
  await p3.close();

  // (h) The phone viewer opens the same link: no Shape controls, the same heightmap.
  const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const pp = await phone.newPage();
  watchConsole(pp, 'shape-phone');
  await pp.goto(link, { waitUntil: 'load' });
  const phoneReady = await waitReady(pp);
  const phoneState = await pp.evaluate(() => ({
    viewer: !!document.querySelector('.studio--narrow'),
    shapeControls: document.querySelectorAll('[data-testid^="shape-"], [data-testid^="sculpt-tab-"]').length,
    heights: window.__cairn.heights(),
  }));
  check(
    'phone (844 x 390, touch): the shaped link opens in the viewer with no Shape controls and the same heightmap',
    phoneReady && phoneState.viewer && phoneState.shapeControls === 0 && phoneState.heights === hAtCopy,
    { viewer: phoneState.viewer, shapeControls: phoneState.shapeControls },
  );
  await phone.close();

  // (d) Randomize: a new seed, the strokes cleared, the shape kept.
  const before = await scene();
  await tid('randomize').click();
  const rolled = await until(page, (seed) => window.__cairn.scene().terrain.seed !== seed && window.__cairn.scene(), before.terrain.seed);
  check(
    'Randomize rolls a new seed, clears the strokes and keeps the shape',
    !!rolled && rolled.terrain.strokes.length === 0 && deepEqual(rolled.terrain.shape, before.terrain.shape) && !deepEqual(rolled.terrain.shape, DEFAULT_SHAPE),
    { shape: rolled?.terrain.shape },
  );

  // (c) A preset pick starts afresh: shape the Mesa, pick Canyon, then Mesa again.
  await tid('terrain-preset-mesa').click();
  await until(page, () => window.__cairn.scene().terrain.preset === 'mesa');
  const mesaPlain = await heights();
  const mesaShape = (await scene()).terrain.shape;
  await tid('sculpt-tab-shape').click();
  await sliderClick(page, 'shape-terraces', 0.3);
  await until(page, () => window.__cairn.scene().terrain.shape.terraces > 0);
  const mesaShaped = await heights();
  await tid('terrain-preset-canyon').click();
  await until(page, () => window.__cairn.scene().terrain.preset === 'canyon');
  await tid('terrain-preset-mesa').click();
  const back = await until(page, () => window.__cairn.scene().terrain.preset === 'mesa' && window.__cairn.scene());
  const mesaAgain = await heights();
  check(
    'a preset pick resets the shape: Mesa, terraced, then Canyon and Mesa again is the plain Mesa',
    deepEqual(mesaShape, DEFAULT_SHAPE) && mesaShaped !== mesaPlain && deepEqual(back?.terrain.shape, DEFAULT_SHAPE) && mesaAgain === mesaPlain,
    { shape: back?.terrain.shape },
  );

  // (g) A tool key on the Shape page brings the Brush page back with that tool lit, and so does
  // a key for the tool already lit.
  await tid('sculpt-tab-shape').click();
  await focusPage(page);
  await page.keyboard.press('2');
  await page.waitForTimeout(100);
  const afterKey = await activePage();
  const raisePressed = await tid('tool-raise').getAttribute('aria-pressed');
  await tid('sculpt-tab-shape').click();
  await focusPage(page);
  await page.keyboard.press('2');
  await page.waitForTimeout(100);
  const afterSameKey = await activePage();
  check(
    'a tool key on the Shape page brings back the Brush page with that tool lit, also for the tool already lit',
    afterKey === 'brush' && raisePressed === 'true' && afterSameKey === 'brush',
    { afterKey, raisePressed, afterSameKey },
  );
  if (SHOTS) {
    await tid('sculpt-tab-shape').click();
    await page.mouse.move(5, 5);
    await page.screenshot({ path: resolve(root, 'shots', 'e2e-shape-1440x900.png') });
  }
  await ctx.close();
}

// ------------------------------------------------------------------ the sample gallery

const GALLERY_DISMISSED_KEY = 'cairn.gallery.dismissed';

/**
 * Every browser context in this run starts as a returning visitor of the sample gallery (its
 * dismissed key written before the page loads), so the sections that existed before the gallery,
 * and any section another spec adds, never see the strip (sample-gallery R8.3). A context asks
 * for a first visit with { gallery: true }, which is not passed on to Playwright.
 */
function asReturningVisitors(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options = {}) => {
    const { gallery, ...rest } = options;
    const ctx = await newContext(rest);
    if (!gallery) {
      await ctx.addInitScript((key) => {
        try {
          localStorage.setItem(key, '1');
        } catch {
          // A storage that throws: the page treats the load as a first visit.
        }
      }, GALLERY_DISMISSED_KEY);
    }
    return ctx;
  };
}

/** In the page: the strip's state, the Samples button's and where the focus is. */
function stripState() {
  const strip = document.querySelector('[data-testid="samples-strip"]');
  const button = document.querySelector('[data-testid="samples-button"]');
  const tiles = strip ? [...strip.querySelectorAll('.tile--sample')] : [];
  return {
    shown: !!strip,
    label: strip?.getAttribute('aria-label') ?? null,
    tiles: tiles.map((t) => t.dataset.testid),
    names: tiles.map((t) => t.getAttribute('aria-label') ?? t.textContent.trim()),
    descriptions: tiles.map((t) => document.getElementById(t.getAttribute('aria-describedby') ?? '')?.textContent ?? null),
    current: tiles.filter((t) => t.getAttribute('aria-current') === 'true').map((t) => t.dataset.testid),
    thumbs: tiles.map((t) => t.dataset.thumb),
    expanded: button?.getAttribute('aria-expanded') ?? null,
    controls: button?.getAttribute('aria-controls') ?? null,
    focus: document.activeElement?.dataset?.testid ?? document.activeElement?.tagName ?? null,
    title: document.querySelector('.readout--title')?.textContent ?? null,
    toast: window.__cairn?.lastToast?.() ?? null,
    key: (() => {
      try {
        return localStorage.getItem('cairn.gallery.dismissed');
      } catch {
        return 'throws';
      }
    })(),
  };
}

/** In the page: how much of each control can be reached; tiles are scrolled into view in their row first. */
function galleryProbe(ids) {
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
  const out = {};
  for (const id of ids) {
    const el = document.querySelector(`[data-testid="${id}"]`);
    // A tile may sit past the end of its scrolling row: bring it in, inside the strip only.
    if (el?.classList.contains('tile--sample')) el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    out[id] = status(el);
  }
  const strip = document.querySelector('[data-testid="samples-strip"]');
  return {
    viewer: !!document.querySelector('.studio--narrow'),
    controls: out,
    rackScroll: [...document.querySelectorAll('.rack')].map((r) => r.scrollTop + Math.max(0, r.scrollHeight - r.clientHeight)),
    pageScroll: [document.documentElement.scrollTop, document.querySelector('.studio')?.scrollTop ?? 0],
    stripHeight: strip ? Math.round(strip.getBoundingClientRect().height * 10) / 10 : null,
    readout: Math.round(document.querySelector('.readout--title')?.getBoundingClientRect().width ?? 0),
    scrollWidth: Math.max(document.documentElement.scrollWidth, document.querySelector('.studio')?.scrollWidth ?? 0),
  };
}

const sameSize = (a, b) => !!a && !!b && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.h - b.h) < 0.01;

/**
 * 26. The sample gallery (sample-gallery spec): the Samples button and the strip, opening a
 * sample (one undo step, its name, the lit tile), Undo and Redo, Escape's order, the strip during
 * a render, the strip's layout at laptop and stacked sizes, the first visit and its key, link
 * arrivals, a storage that throws, the phone viewer, a sample's link on a phone, the thumbnails
 * (six distinct stills, a still canvas, an orbit at 30 fps with none drawn), and no request
 * outside the app's origin.
 */
async function galleryChecks(browser, base, shared) {
  const origin = new URL(base).origin;
  const outside = [];
  const contexts = [];
  /** Closes every page this section opened, so none of them draws while the next is measured. */
  const closeAll = async () => {
    for (const ctx of contexts.splice(0)) await ctx.close().catch(() => {});
  };
  /**
   * A fresh context and page, the ones before it closed; { gallery: true } is a first visit.
   * Requests are logged from the start.
   */
  const open = async (url, label, options) => {
    await closeAll();
    const ctx = await browser.newContext({ acceptDownloads: true, ...options });
    contexts.push(ctx);
    ctx.on('request', (r) => {
      const u = r.url();
      if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) outside.push(u);
    });
    const page = await ctx.newPage();
    watchConsole(page, label);
    await page.goto(url, { waitUntil: 'load' });
    const ok = await waitReady(page);
    return { ctx, page, ok };
  };
  const state = (page) => page.evaluate(stripState);

  try {
    // ---- A returning visitor at 1440 x 900: the button, the strip, opening, undo, Escape, a render.
    const { page, ok } = await open(base, 'gallery', { viewport: { width: 1440, height: 900 } });
    if (!check('gallery: the studio becomes ready', ok)) return;
    const tid = (id) => page.getByTestId(id);
    const scene = () => page.evaluate(() => window.__cairn.scene());
    const D = await page.evaluate(async () => {
      const m = await import('/src/scene/samples.ts');
      const g = await import('/src/app/gallery.ts');
      return {
        ids: [...m.SAMPLE_IDS],
        samples: Object.fromEntries(m.SAMPLE_SCENES.map((s) => [s.id, JSON.parse(JSON.stringify(s))])),
        dismissedToast: g.SAMPLES_DISMISSED_TOAST,
        opened: Object.fromEntries(m.SAMPLE_SCENES.map((s) => [s.id, g.sampleOpenedToast(s.name)])),
      };
    });
    const tileIds = D.ids.map((id) => `sample-${id}`);
    const moonLink = await page.evaluate(async (s) => (await import('/src/scene/serialize.ts')).sceneToUrl(s, `${location.origin}/`), D.samples.moonSpires.scene);
    await page.mouse.move(5, 5);
    await settle(page);

    const s0 = await state(page);
    const firstAction = await page.evaluate(() => {
      const b = document.querySelector('[data-testid="samples-button"]');
      return !!b && b.closest('.topbar__actions')?.firstElementChild === b;
    });
    await tid('samples-button').click();
    const s1 = await until(page, () => document.querySelector('[data-testid="samples-strip"]') && document.activeElement?.dataset.testid, undefined, 2000).then(() => state(page));
    check(
      'gallery 1440 x 900: the Samples button leads the top bar; it shows a "Samples" strip of six named, described tiles in order, latched, with the focus on the first tile',
      !s0.shown &&
        s0.expanded === 'false' &&
        firstAction &&
        s1.shown &&
        s1.label === 'Samples' &&
        deepEqual(s1.tiles, tileIds) &&
        deepEqual(s1.names, D.ids.map((id) => D.samples[id].name)) &&
        deepEqual(s1.descriptions, D.ids.map((id) => D.samples[id].description)) &&
        s1.expanded === 'true' &&
        s1.controls === 'samples-strip' &&
        s1.focus === tileIds[0],
      { before: s0, after: s1, firstAction },
    );
    await tid('samples-button').click();
    const s2 = await until(page, () => !document.querySelector('[data-testid="samples-strip"]'), undefined, 2000).then(() => state(page));
    check('gallery: the Samples button hides the strip again, with no toast, and keeps the focus', !s2.shown && s2.expanded === 'false' && s2.controls === null && s2.toast === s1.toast && s2.focus === 'samples-button', s2);

    // Opening a sample: the whole scene, the heightmap rebuilt, the toast, its name, the lit tile.
    await tid('samples-button').click();
    await until(page, () => !!document.querySelector('[data-testid="samples-strip"]'));
    const before = await scene();
    const h0 = await page.evaluate(() => window.__cairn.heights());
    await tid('sample-rustPlateau').click();
    const rust = D.samples.rustPlateau;
    await until(page, (want) => JSON.stringify(window.__cairn.scene()) === want, JSON.stringify(rust.scene));
    await settle(page, 300);
    const opened = await scene();
    const h1 = await page.evaluate(() => window.__cairn.heights());
    const s3 = await state(page);
    check(
      'gallery: a tile opens its sample: the same scene, a rebuilt heightmap, the toast, its name in the scene readout, its tile lit, the strip still open',
      deepEqual(opened, rust.scene) && h1 !== h0 && s3.toast === D.opened.rustPlateau && s3.title === rust.name && deepEqual(s3.current, ['sample-rustPlateau']) && s3.shown,
      { toast: s3.toast, title: s3.title, current: s3.current, heightsChanged: h1 !== h0 },
    );
    if (SHOTS) await page.screenshot({ path: resolve(root, 'shots', 'e2e-gallery-opened.png') });

    // Undo returns to the scene before it, keeping the sample's view; Redo reopens it.
    await focusPage(page);
    await page.keyboard.press('Control+z');
    const undone = await until(page, (seed) => window.__cairn.scene().terrain.seed === seed && window.__cairn.scene(), before.terrain.seed);
    await page.keyboard.press('Control+y');
    const redone = await until(page, (seed) => window.__cairn.scene().terrain.seed === seed && window.__cairn.scene(), rust.scene.terrain.seed);
    const restoredOk =
      deepEqual(undone.terrain, before.terrain) &&
      deepEqual(undone.sky, before.sky) &&
      deepEqual(undone.material, before.material) &&
      deepEqual(undone.water, before.water) &&
      deepEqual(undone.camera, rust.scene.camera);
    // Orbit away, then open the same tile again: the view comes back and no undo step is added.
    const vp = await tid('viewport').boundingBox();
    await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height / 2);
    await page.mouse.down();
    await page.mouse.move(vp.x + vp.width / 2 + 120, vp.y + vp.height / 2 + 15, { steps: 8 });
    await page.mouse.up();
    const orbited = await stableCamera(page);
    await tid('sample-rustPlateau').click();
    const back = await until(page, (cam) => JSON.stringify(window.__cairn.scene().camera) === cam && window.__cairn.scene(), JSON.stringify(rust.scene.camera));
    await focusPage(page);
    await page.keyboard.press('Control+z');
    const once = await until(page, (seed) => window.__cairn.scene().terrain.seed === seed && window.__cairn.scene(), before.terrain.seed);
    check(
      "gallery: Undo restores the scene before the sample at the sample's view, Redo reopens it, and reopening it after an orbit brings its view back without an undo step",
      restoredOk && deepEqual(redone, rust.scene) && !deepEqual(orbited, rust.scene.camera) && deepEqual(back, rust.scene) && deepEqual(once?.terrain, before.terrain),
      { undoneCamera: undone?.camera, orbited, backCamera: back?.camera, onceSeed: once?.terrain?.seed },
    );

    // A render with the strip shown: the tiles stay usable; Escape leaves the render first, then
    // closes the strip (with its toast, the focus back on the button); a tile pressed during a
    // render leaves the render and opens its sample.
    await page.keyboard.press('r');
    const rendering = await until(page, () => window.__cairn.status().phase === 'rendering', undefined, 3000);
    const enabled = await page.evaluate(() =>
      [...document.querySelectorAll('.tile--sample, [data-testid="samples-button"]')].every((b) => !b.disabled && !b.closest('[inert]')),
    );
    await page.keyboard.press('Escape');
    const leftRender = await until(page, () => window.__cairn.status().phase === 'idle', undefined, 3000);
    const stillShown = (await state(page)).shown;
    await tid('sample-duneLagoons').focus();
    await page.keyboard.press('Escape');
    const s4 = await until(page, () => !document.querySelector('[data-testid="samples-strip"]'), undefined, 2000).then(() => state(page));
    await tid('samples-button').click();
    await until(page, () => !!document.querySelector('[data-testid="samples-strip"]'));
    await page.keyboard.press('r');
    const rendering2 = await until(page, () => window.__cairn.status().phase === 'rendering', undefined, 3000);
    await tid('sample-moonSpires').click();
    const moonOpened = await until(
      page,
      (want) => window.__cairn.status().phase === 'idle' && JSON.stringify(window.__cairn.scene()) === want,
      JSON.stringify(D.samples.moonSpires.scene),
      5000,
    );
    check(
      'gallery: with the strip shown, R renders and the tiles stay usable; Escape leaves the render and keeps the strip, then hides it with "Samples stay in the top bar." and the focus on the Samples button; a tile pressed during a render opens its sample',
      rendering === true && enabled && leftRender === true && stillShown && !s4.shown && s4.toast === D.dismissedToast && s4.focus === 'samples-button' && rendering2 === true && moonOpened === true,
      { rendering, enabled, leftRender, stillShown, after: s4, rendering2, moonOpened },
    );

    // Opening a sample clears the object selection: Delete then removes nothing of the sample's
    // (review G2: an object of the same kind at the selected index used to inherit it).
    {
      await tid('rack-page-objects').click();
      await tid('object-add-sphere').click();
      const added = await until(page, () => window.__cairn.selection() === 0 && window.__cairn.scene().objects.length, undefined, 3000);
      await tid('sample-obsidianShore').click();
      const shore = D.samples.obsidianShore.scene;
      await until(page, (want) => JSON.stringify(window.__cairn.scene()) === want, JSON.stringify(shore), 3000);
      const selAfterOpen = await page.evaluate(() => window.__cairn.selection());
      await focusPage(page);
      await page.keyboard.press('Delete');
      await page.waitForTimeout(300);
      const objectsAfterDelete = await page.evaluate(() => window.__cairn.scene().objects.length);
      check(
        'gallery: opening a sample over a selected object clears the selection, and Delete then removes none of the sample\'s objects',
        added === 1 && selAfterOpen === null && objectsAfterDelete === shore.objects.length,
        { added, selAfterOpen, objectsAfterDelete, sampleObjects: shore.objects.length },
      );
      await tid('rack-page-land').click();
    }

    // What a screen reader meets in the strip: the six tiles and the close control, each tile's
    // description read as its description only (review G4); the keyboard focus ring of a tile is
    // drawn whole inside the scrolling row (review G3).
    {
      const snap = await tid('samples-strip').ariaSnapshot();
      const lines = snap.split('\n').map((l) => l.trim()).filter(Boolean);
      const buttons = lines.filter((l) => l.startsWith('- button'));
      const text = lines.filter((l) => l.startsWith('- text'));
      await tid(tileIds[1]).focus();
      await page.keyboard.press('Shift+Tab');
      const ring = await page.evaluate(() => {
        const a = document.activeElement;
        const row = a.closest('.gallery-strip__row')?.getBoundingClientRect();
        const r = a.getBoundingClientRect();
        const cs = getComputedStyle(a);
        const out = parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth);
        return { id: a.dataset.testid, visible: a.matches(':focus-visible') && cs.outlineStyle !== 'none', top: r.top - out - row.top, bottom: row.bottom - (r.bottom + out) };
      });
      check(
        'gallery: the strip reads as six tile buttons and "Hide samples" with no description text in between, and a focused tile\'s ring is drawn whole inside the row',
        buttons.length === 7 && buttons[6].includes('Hide samples') && text.length === 0 && ring.id === tileIds[0] && ring.visible && ring.top >= -0.5 && ring.bottom >= -0.5,
        { buttons: buttons.length, text: text.map((t) => t.slice(0, 60)), ring },
      );
    }

    // ---- The strip's layout: laptop sizes (a first visit shows it from the first layout).
    for (const [width, height, maxStrip] of [
      [1440, 900, 84],
      [1280, 630, 68],
      [1093, 551, 54],
      [1024, 768, 84],
      [901, 700, 68],
    ]) {
      const v = await open(base, `gallery-${width}x${height}`, { viewport: { width, height }, gallery: true });
      if (!v.ok) {
        check(`gallery ${width} x ${height}: page becomes ready`, false);
        continue;
      }
      await v.page.mouse.move(5, 5);
      await settle(v.page, 300);
      const probe = await v.page.evaluate(galleryProbe, [...CORE_IDS, 'samples-button', 'undo', 'copy-link', 'samples-dismiss', ...tileIds]);
      const cut = await v.page.evaluate(() => [...document.querySelectorAll('.tile--sample .tile__caption')].filter((c) => c.scrollWidth > c.clientWidth + 0.5).map((c) => c.textContent));
      const shownFrame = await v.page.evaluate(() => window.__cairn.frame());
      const keepsFrame = [1440, 1280, 1093].includes(width);
      if (SHOTS && (width === 1440 || width === 1280)) await v.page.screenshot({ path: resolve(root, 'shots', `e2e-gallery-${width}x${height}.png`) });
      let guideCheck = null;
      if (width === 1440) {
        // The render resolves exactly on the frame guides with the strip shown.
        const guides = await guidesInPage(v.page);
        await v.page.keyboard.press('r');
        await until(
          v.page,
          () => {
            const st = window.__cairn.status();
            return st.phase === 'result' || (st.phase === 'rendering' && st.stage !== 'coarse' && st.stage !== 'preparing');
          },
          undefined,
          20_000,
        );
        const box = await renderBoxInPage(v.page);
        guideCheck = { ok: boxesNear(guides, box, 2), guides: roundBox(guides), render: roundBox(box) };
        await v.page.keyboard.press('Escape');
        await until(v.page, () => window.__cairn.status().phase === 'idle');
      }
      await v.page.getByTestId('samples-button').click();
      const hiddenFrame = await until(
        v.page,
        (f) => !document.querySelector('[data-testid="samples-strip"]') && JSON.stringify(window.__cairn.frame()) !== f && window.__cairn.frame(),
        JSON.stringify(shownFrame),
        1500,
      );
      const hidden = await v.page.evaluate(() => window.__cairn.frame());
      const bad = [
        ...(probe.viewer ? ['phone viewer'] : []),
        ...Object.entries(probe.controls)
          .filter(([, s]) => s !== 'ok')
          .map(([k, s]) => `${k}: ${s}`),
        ...(probe.rackScroll.some((t) => t !== 0) ? [`rack scroll ${probe.rackScroll}`] : []),
        ...(probe.pageScroll.some((t) => t !== 0) ? [`page scroll ${probe.pageScroll}`] : []),
        ...(probe.stripHeight === null || probe.stripHeight > maxStrip ? [`strip ${probe.stripHeight} px (at most ${maxStrip})`] : []),
        ...(probe.readout < 240 ? [`scene readout ${probe.readout} px`] : []),
        ...(probe.scrollWidth > width ? [`page ${probe.scrollWidth} px wide`] : []),
        ...(keepsFrame && !sameSize(shownFrame, hidden) ? [`frame ${shownFrame?.w} x ${shownFrame?.h} shown, ${hidden?.w} x ${hidden?.h} hidden`] : []),
        ...(cut.length ? [`captions cut: ${cut.join(', ')}`] : []),
        ...(guideCheck && !guideCheck.ok ? ['the render left the frame guides'] : []),
      ];
      check(
        `gallery ${width} x ${height}: with the strip shown, the core controls, the top bar and every tile are on screen and unobstructed with its whole name, no rack scrolls, the strip is at most ${maxStrip} px${keepsFrame ? ' and the 1280 x 720 frame keeps its size' : ''}${width === 1440 ? ', and a render lands on the frame guides' : ''}`,
        bad.length === 0,
        bad.length ? { bad, hiddenFrame: !!hiddenFrame } : { strip: probe.stripHeight, readout: probe.readout, frame: shownFrame && [shownFrame.w, shownFrame.h], guideCheck },
      );
    }

    // ---- The stacked editor: the screen keeps its height and the page grows; the top bar fits.
    for (const [width, height] of [
      [700, 900],
      [800, 900],
      [600, 800],
      [480, 800],
      [420, 800],
      [360, 740],
      [1280, 500],
    ]) {
      const v = await open(base, `gallery-stacked-${width}x${height}`, { viewport: { width, height }, gallery: true });
      if (!v.ok) {
        check(`gallery stacked ${width} x ${height}: page becomes ready`, false);
        continue;
      }
      await settle(v.page, 300);
      const topIds = ['samples-button', 'undo', 'redo', 'copy-link'];
      const shown = await v.page.evaluate(galleryProbe, topIds);
      const screenShown = await v.page.evaluate(() => Math.round(document.querySelector('.screen').getBoundingClientRect().height * 10) / 10);
      const label = await v.page.evaluate(() => {
        const l = document.querySelector('[data-testid="samples-button"] .gel__label');
        const r = l?.getBoundingClientRect();
        const tile = document.querySelector('.tile--sample')?.getBoundingClientRect();
        const strip = document.querySelector('.gallery-strip__label');
        return {
          visible: !!r && r.width > 2 && r.height > 2,
          topbar: Math.round(document.querySelector('.topbar').getBoundingClientRect().height),
          tileH: tile ? Math.round(tile.height) : null,
          stripLabel: !!strip && getComputedStyle(strip).display !== 'none',
        };
      });
      const named = await v.page.getByRole('button', { name: 'Samples', exact: true }).count();
      const bad = [
        ...(shown.viewer ? ['phone viewer'] : []),
        ...Object.entries(shown.controls)
          .filter(([, s]) => s !== 'ok')
          .map(([k, s]) => `${k}: ${s}`),
        ...(shown.scrollWidth > width ? [`page ${shown.scrollWidth} px wide`] : []),
        ...(shown.stripHeight === null ? ['no strip'] : []),
        ...(named !== 1 ? [`${named} buttons named Samples`] : []),
        ...(width <= 560 && label.visible ? [`the Samples label shows at ${width} px`] : []),
        ...(width > 560 && !label.visible ? ['the Samples label is hidden'] : []),
        // Wordmark and actions on one row, the readout on the next (review G6): never a third row.
        ...(label.topbar > 80 ? [`top bar ${label.topbar} px tall (three rows)`] : []),
        // A short stacked window grows the page, so its tiles keep their full size (review G5).
        ...(height <= 540 && (label.tileH === null || label.tileH < 70 || !label.stripLabel) ? [`tiles ${label.tileH} px tall, label ${label.stripLabel ? 'shown' : 'hidden'}`] : []),
      ];
      let reach = null;
      if (width === 700) {
        if (SHOTS) await v.page.screenshot({ path: resolve(root, 'shots', 'e2e-gallery-700x900.png') });
        reach = {};
        for (const id of ['samples-dismiss', ...tileIds, 'terrain-preset-mesa', 'tool-raise', 'material-sandstone', 'water-level', 'sky-dome', 'reset-view', 'render']) {
          reach[id] = await v.page.evaluate((testId) => {
            const el = document.querySelector(`[data-testid="${testId}"]`);
            if (!el) return 'missing';
            el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
            const r = el.getBoundingClientRect();
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return top && (top === el || el.contains(top)) ? 'ok' : `covered by ${top ? String(top.className?.baseVal ?? top.className ?? top.tagName).slice(0, 40) : 'nothing'}`;
          }, id);
        }
        bad.push(...Object.entries(reach).filter(([, s]) => s !== 'ok').map(([k, s]) => `${k}: ${s}`));
        await v.page.evaluate(() => document.querySelector('.studio').scrollTo({ top: 0, behavior: 'instant' }));
        await v.page.getByTestId('samples-button').click();
        await until(v.page, () => !document.querySelector('[data-testid="samples-strip"]'));
        await settle(v.page, 200);
        const screenHidden = await v.page.evaluate(() => Math.round(document.querySelector('.screen').getBoundingClientRect().height * 10) / 10);
        if (Math.abs(screenHidden - screenShown) > 0.5) bad.push(`screen ${screenShown} px shown, ${screenHidden} px hidden`);
      }
      check(
        `gallery stacked ${width} x ${height}: every top-bar control on screen and unobstructed, the top bar in two rows at most, no sideways scroll${width === 700 ? ', the strip and the panels reachable and the screen as tall as without the strip' : ''}${width <= 560 ? ', the Samples label hidden but the button still named Samples' : ''}${height <= 540 ? ', the tiles at full size' : ''}`,
        bad.length === 0,
        bad.length ? { bad } : { strip: shown.stripHeight, screen: screenShown },
      );
    }

    // ---- The first visit: shown from the first layout, the key written only by a choice.
    {
      const v = await open(base, 'gallery-first', { viewport: { width: 1440, height: 900 }, gallery: true });
      if (!check('gallery first visit: page becomes ready', v.ok)) return;
      // The canvas's size when the first lit frame was drawn (recorded in that very callback).
      const atReady = await v.page.evaluate(() => ({ strip: !!document.querySelector('[data-testid="samples-strip"]'), ...window.__cairn.readyCanvas }));
      // The thumbnails: all six within 5 s of the first lit frame (the objects programs are in
      // this browser's shader cache by now, as for a returning visitor's second load).
      const thumbsMs = await v.page
        .waitForFunction(() => document.querySelectorAll('[data-thumb="ready"]').length === 6 && performance.now() - window.__cairn.readyAt, null, {
          timeout: 30_000,
          polling: 50,
        })
        .then((h) => h.jsonValue())
        .catch(() => null);
      metrics.sampleThumbsMs = thumbsMs === null ? null : Math.round(thumbsMs);
      const later = await v.page.evaluate(() => {
        const c = document.querySelector('canvas');
        return { w: c.clientWidth, h: c.clientHeight, key: localStorage.getItem('cairn.gallery.dismissed') };
      });
      check(
        'gallery first visit (1440 x 900, no key): the strip is there when the first lit frame is, the canvas keeps its size, and loading writes no key',
        atReady.strip && atReady.w === later.w && atReady.h === later.h && later.key === null,
        { atReady, later },
      );
      const thumbs = await v.page.evaluate(async () => {
        const out = [];
        for (const t of document.querySelectorAll('.tile--sample .tile__img')) {
          const m = /url\("?(.*?)"?\)$/.exec(getComputedStyle(t).backgroundImage);
          if (!m) {
            out.push(null);
            continue;
          }
          const img = new Image();
          img.src = m[1];
          await img.decode();
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0);
          const px = ctx.getImageData(0, 0, c.width, c.height).data;
          let s = 0;
          let s2 = 0;
          for (let i = 0; i < px.length; i += 4) {
            const y = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
            s += y;
            s2 += y * y;
          }
          const n = px.length / 4;
          out.push({ w: img.naturalWidth, h: img.naturalHeight, std: Math.round(Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)) * 10) / 10, url: m[1].slice(0, 23), len: m[1].length, hash: m[1].slice(-64) });
        }
        return { out, stills: window.__cairn.stills(), partial: window.__cairn.partialStills() };
      });
      const distinct = new Set(thumbs.out.map((t) => t && t.hash)).size === 6;
      check(
        'gallery thumbnails: all six within 5 s of the first lit frame, each a 256 x 144 JPEG still with detail (luma spread over 8), no two alike, from exactly six full stills (and at most one still without its objects for each of the two samples with objects)',
        thumbsMs !== null &&
          thumbsMs <= 5000 &&
          thumbs.out.every((t) => t && t.w === 256 && t.h === 144 && t.std > 8 && t.url.startsWith('data:image/jpeg')) &&
          distinct &&
          thumbs.stills - thumbs.partial === 6 &&
          thumbs.partial <= 2,
        { thumbsMs, thumbs: thumbs.out.map((t) => t && { w: t.w, h: t.h, std: t.std, kB: Math.round(t.len / 1024) }), stills: thumbs.stills, partial: thumbs.partial, distinct },
      );
      if (SHOTS) await v.page.screenshot({ path: resolve(root, 'shots', 'e2e-gallery-thumbs.png') });

      // The live view is untouched by the stills: the canvas after them equals the same view
      // drawn again (Preview 50 % and back to 75 % redraws it and sharpens it to rest).
      const canvas = v.page.locator('canvas').first();
      await v.page.mouse.move(5, 5);
      const a = decodePng(await canvas.screenshot());
      await v.page.getByTestId('preview-scale').selectOption('0.5');
      await settle(v.page, 300);
      await v.page.getByTestId('preview-scale').selectOption('0.75');
      await settle(v.page, 600);
      const b = decodePng(await canvas.screenshot());
      const diff = diffStats(a, b);
      // Hiding and showing the strip renders no still again.
      await v.page.getByTestId('samples-button').click();
      await until(v.page, () => !document.querySelector('[data-testid="samples-strip"]'));
      await v.page.getByTestId('samples-button').click();
      const again = await until(v.page, () => document.querySelectorAll('[data-thumb="ready"]').length === 6, undefined, 1000);
      await v.page.waitForTimeout(800);
      const stillsAfter = await v.page.evaluate(() => window.__cairn.stills());
      check(
        'gallery thumbnails: the live canvas after the six stills is the same view drawn again (no still on the canvas), and hiding and showing the strip renders none again',
        !!diff && diff.max <= 1 && again === true && stillsAfter === thumbs.stills,
        { diff, again, stillsAfter },
      );

      // Opening a sample writes the key: the next load starts hidden, and the button still shows it.
      await v.page.getByTestId('sample-frostTable').click();
      await until(v.page, () => window.__cairn.scene().terrain.preset === 'canyon');
      const keyAfterOpen = await v.page.evaluate(() => localStorage.getItem('cairn.gallery.dismissed'));
      await v.page.goto(base, { waitUntil: 'load' });
      await waitReady(v.page);
      const reload = await state(v.page);
      await v.page.getByTestId('samples-button').click();
      const reopened = await until(v.page, () => !!document.querySelector('[data-testid="samples-strip"]'), undefined, 2000);
      check(
        'gallery: opening a sample writes the key, the next load starts with the strip hidden, and the Samples button still shows it',
        keyAfterOpen === '1' && !reload.shown && reopened === true,
        { keyAfterOpen, reloadShown: reload.shown, reopened },
      );
    }

    // ---- Dismiss on a first visit: hidden with its toast, the key written, the next load hidden.
    {
      const v = await open(base, 'gallery-dismiss', { viewport: { width: 1280, height: 800 }, gallery: true });
      if (v.ok) {
        const shownAtLoad = (await state(v.page)).shown;
        await v.page.getByTestId('samples-dismiss').click();
        const after = await until(v.page, () => !document.querySelector('[data-testid="samples-strip"]'), undefined, 2000).then(() => state(v.page));
        await v.page.reload({ waitUntil: 'load' });
        await waitReady(v.page);
        const reload = await state(v.page);
        check(
          'gallery: the close control hides the strip with "Samples stay in the top bar." and writes the key; the next load starts hidden',
          shownAtLoad && !after.shown && after.toast === D.dismissedToast && after.key === '1' && !reload.shown,
          { shownAtLoad, after, reloadShown: reload.shown },
        );
      } else check('gallery dismiss page becomes ready', false);
    }

    // ---- Arriving on a link, readable or not: no strip, no key.
    {
      const results = {};
      for (const [name, url] of [
        ['shared link', shared?.link],
        ['garbage link', `${base}#scene=garbage`],
      ]) {
        if (!url) {
          results[name] = 'no link';
          continue;
        }
        const v = await open(url, `gallery-${name.replace(' ', '-')}`, { viewport: { width: 1440, height: 900 }, gallery: true });
        const st = v.ok ? await state(v.page) : null;
        results[name] = st && { shown: st.shown, key: st.key, expanded: st.expanded };
      }
      check(
        'gallery: a first visit that arrives on a link (readable or not) starts with the strip hidden and writes no key',
        Object.values(results).every((r) => r && r.shown === false && r.key === null && r.expanded === 'false'),
        results,
      );
    }

    // ---- A storage that throws on every access: a first visit, Dismiss still hides, no error.
    {
      await closeAll();
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, gallery: true });
      contexts.push(ctx);
      await ctx.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          get() {
            throw new DOMException('The storage is blocked', 'SecurityError');
          },
        });
      });
      const page2 = await ctx.newPage();
      const errorsBefore = consoleErrors.length;
      watchConsole(page2, 'gallery-nostorage');
      await page2.goto(base, { waitUntil: 'load' });
      const ok2 = await waitReady(page2);
      const shownAtLoad = ok2 && (await state(page2)).shown;
      if (ok2) await page2.getByTestId('samples-dismiss').click();
      const hidden = ok2 && (await until(page2, () => !document.querySelector('[data-testid="samples-strip"]'), undefined, 2000));
      await page2.waitForTimeout(300);
      check(
        'gallery: with a storage that throws on every access, the visit is a first visit, the close control still hides the strip, and nothing is logged as an error',
        ok2 && shownAtLoad && hidden === true && consoleErrors.length === errorsBefore,
        { ok2, shownAtLoad, hidden, errors: consoleErrors.slice(errorsBefore) },
      );
    }

    // ---- The phone viewer: no strip, no button, no stills, its layout limits kept; a sample's link.
    {
      const results = {};
      for (const [w, h] of [
        [844, 390],
        [390, 844],
      ]) {
        const v = await open(base, `gallery-phone-${w}x${h}`, { viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, gallery: true });
        if (!v.ok) {
          results[`${w}x${h}`] = 'not ready';
          continue;
        }
        await v.page.keyboard.press('Escape');
        await v.page.waitForTimeout(1500);
        results[`${w}x${h}`] = await v.page.evaluate(() => {
          const c = document.querySelector('canvas');
          return {
            viewer: !!document.querySelector('.studio--narrow'),
            strip: !!document.querySelector('[data-testid="samples-strip"]'),
            button: !!document.querySelector('[data-testid="samples-button"]'),
            key: localStorage.getItem('cairn.gallery.dismissed'),
            stills: window.__cairn.stills(),
            scrollWidth: document.documentElement.scrollWidth,
            scrollHeight: document.documentElement.scrollHeight,
            canvas: c ? [c.clientWidth, c.clientHeight] : null,
          };
        });
      }
      const land = results['844x390'];
      const port = results['390x844'];
      check(
        'gallery phone viewer (844 x 390 and 390 x 844 touch, first visits): no strip, no Samples button, no stills, Escape writes no key, and the viewer keeps its limits (no scroll on its side, canvas at least 480 x 300; no sideways scroll upright)',
        [land, port].every((r) => r && r.viewer && !r.strip && !r.button && r.key === null && r.stills === 0) &&
          land.scrollHeight <= 390 &&
          land.scrollWidth <= 844 &&
          land.canvas[0] >= 480 &&
          land.canvas[1] >= 300 &&
          port.scrollWidth <= 390,
        results,
      );

      const moon = D.samples.moonSpires;
      const v = await open(moonLink, 'gallery-phone-link', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, gallery: true });
      const phone = v.ok
        ? await v.page.evaluate(() => ({ scene: window.__cairn.scene(), title: document.querySelector('.phone-top__scene')?.textContent, strip: !!document.querySelector('[data-testid="samples-strip"]') }))
        : null;
      check(
        "gallery: a sample's link opens on a phone as that same scene, titled with the sample's name",
        !!phone && deepEqual(phone.scene, moon.scene) && phone.title === moon.name && !phone.strip,
        phone && { title: phone.title, strip: phone.strip, same: deepEqual(phone.scene, moon.scene) },
      );
    }

    // ---- A live switch to the phone viewer and back (R6.3, review G9): a touch screen at 1024 x 768
    // gets the studio and the strip; at 900 px wide it is the phone viewer (no strip, no stills, no
    // key written, Escape changes nothing); back at 1024 the strip shows again and the stills finish.
    {
      const v = await open(base, 'gallery-switch', { viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, gallery: true });
      if (v.ok) {
        const st = () =>
          v.page.evaluate(() => ({
            viewer: !!document.querySelector('.studio--narrow'),
            strip: !!document.querySelector('[data-testid="samples-strip"]'),
            key: localStorage.getItem('cairn.gallery.dismissed'),
            stills: window.__cairn.stills(),
          }));
        const atLoad = await st();
        await v.page.setViewportSize({ width: 900, height: 768 });
        await until(v.page, () => !!document.querySelector('.studio--narrow'), undefined, 3000);
        const inViewer = await st();
        await v.page.keyboard.press('Escape');
        await v.page.waitForTimeout(1500);
        const viewerLater = await st();
        await v.page.setViewportSize({ width: 1024, height: 768 });
        const back = await until(v.page, () => !document.querySelector('.studio--narrow') && !!document.querySelector('[data-testid="samples-strip"]'), undefined, 3000);
        const done = await until(v.page, () => document.querySelectorAll('[data-thumb="ready"]').length === 6, undefined, 20_000);
        const end = await st();
        check(
          'gallery: switching live to the phone viewer hides the strip and writes no key, Escape there changes nothing and no still is drawn; switching back shows the strip again and the stills finish',
          !atLoad.viewer && atLoad.strip && inViewer.viewer && !inViewer.strip && inViewer.key === null && viewerLater.key === null && viewerLater.stills === inViewer.stills && back === true && !end.viewer && end.strip && end.key === null && done === true,
          { atLoad, inViewer, viewerLater, back, done, end },
        );
      } else check('gallery switch page becomes ready', false);
    }

    // ---- R pressed at once on a first visit, the thumbnails pending: the render takes all 32
    // samples in under 20 s, no still is drawn while the result is shown, and leaving it lets the
    // stills finish (R5.7, review G9).
    {
      const v = await open(base, 'gallery-first-render', { viewport: { width: 1440, height: 900 }, gallery: true });
      if (v.ok) {
        await focusPage(v.page);
        await v.page.keyboard.press('r');
        const result = await until(v.page, () => window.__cairn.status().phase === 'result' && window.__cairn.status(), undefined, 30_000);
        const stillsAtResult = await v.page.evaluate(() => window.__cairn.stills());
        await v.page.waitForTimeout(1000);
        const stillsLater = await v.page.evaluate(() => window.__cairn.stills());
        await v.page.keyboard.press('Escape');
        const done = await until(v.page, () => document.querySelectorAll('[data-thumb="ready"]').length === 6, undefined, 20_000);
        metrics.galleryFirstRenderMs = result ? Math.round(result.elapsedMs) : null;
        check(
          'gallery: R pressed at once on a first visit renders all 32 samples in under 20 s with the strip shown, draws no still while the result is shown, and the stills finish once it is left',
          !!result && result.samples === 32 && result.elapsedMs < 20_000 && stillsLater === stillsAtResult && done === true,
          { elapsedMs: result && Math.round(result.elapsedMs), samples: result?.samples, stillsAtResult, stillsLater, done },
        );
      } else check('gallery first-render page becomes ready', false);
    }

    // ---- An orbit right after the first lit frame, thumbnails pending: 30 fps or better, no still drawn.
    {
      const v = await open(base, 'gallery-orbit', { viewport: { width: 1440, height: 900 }, gallery: true });
      if (v.ok) {
        const box = await v.page.getByTestId('viewport').boundingBox();
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        const cdp = await v.page.context().newCDPSession(v.page);
        await v.page.mouse.move(cx, cy);
        await v.page.mouse.down();
        const s0 = await v.page.evaluate(() => ({ f: window.__cairn.frames(), t: performance.now(), stills: window.__cairn.stills() }));
        const sent = [];
        let at200 = null;
        const t0 = Date.now();
        for (let i = 0; Date.now() - t0 < 2500; i++) {
          sent.push(
            cdp
              .send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx + Math.sin(i / 30) * 180, y: cy + Math.cos(i / 37) * 40, button: 'left', buttons: 1 })
              .catch(() => {}),
          );
          if (at200 === null && Date.now() - t0 >= 200) at200 = await v.page.evaluate(() => window.__cairn.stills());
          await new Promise((r) => setTimeout(r, 4));
        }
        const s1 = await v.page.evaluate(() => ({ f: window.__cairn.frames(), t: performance.now(), stills: window.__cairn.stills() }));
        await Promise.all(sent);
        await v.page.mouse.up();
        await cdp.detach().catch(() => {});
        const fps = ((s1.f - s0.f) * 1000) / (s1.t - s0.t);
        metrics.galleryOrbitFps = Math.round(fps * 10) / 10;
        check(
          'gallery: orbiting right after the first lit frame, with the thumbnails pending, keeps 30 fps or better and draws no still during the drag',
          fps >= PREVIEW_FPS_BUDGET && at200 !== null && at200 === s1.stills,
          { fps: Math.round(fps * 10) / 10, stillsAtStart: s0.stills, stillsAt200ms: at200, stillsAtEnd: s1.stills },
        );
      } else check('gallery orbit page becomes ready', false);
    }

    check('gallery: no request leaves the app origin (samples and thumbnails come from the bundle and the GPU)', outside.length === 0, outside.slice(0, 5));
  } finally {
    await closeAll();
  }
}

/**
 * 27. The sample gallery on a cold shader cache (review G1, G9): a browser of its own, so no
 * program is in its cache, as on a judge's first visit. Every tile shows a still within 5 s of the
 * first lit frame (the two samples with objects first without them, data-thumb="partial"), and all
 * six full stills follow once the objects preview program is linked. The times are recorded
 * (sample-gallery R5.5 is measured on the built app; this runs on the dev server).
 */
async function galleryColdChecks(chromium, base) {
  const { browser } = await launchBrowser(chromium);
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(() => {
      window.__thumbSeen = {};
      const poll = () => {
        for (const t of document.querySelectorAll('[data-thumb]')) {
          const k = `${t.dataset.testid}:${t.dataset.thumb}`;
          if (!(k in window.__thumbSeen)) window.__thumbSeen[k] = performance.now();
        }
        requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    });
    const page = await ctx.newPage();
    watchConsole(page, 'gallery-cold');
    await page.goto(base, { waitUntil: 'load' });
    if (!check('gallery cold cache: the studio becomes ready', await waitReady(page))) return;
    const full = await page
      .waitForFunction(() => document.querySelectorAll('[data-thumb="ready"]').length === 6 && performance.now() - window.__cairn.readyAt, null, { timeout: 45_000, polling: 100 })
      .then((h) => h.jsonValue())
      .catch(() => null);
    const r = await page.evaluate(() => {
      const ready = window.__cairn.readyAt;
      const first = {};
      for (const [k, t] of Object.entries(window.__thumbSeen)) {
        const [id, st] = k.split(':');
        if (st !== 'pending') first[id] = Math.min(first[id] ?? Infinity, Math.round(t - ready));
      }
      return { first, partial: window.__cairn.partialStills(), stills: window.__cairn.stills() };
    });
    const shown = Object.values(r.first);
    const shownMs = shown.length === 6 ? Math.max(...shown) : null;
    metrics.galleryColdShownMs = shownMs;
    metrics.galleryColdFullMs = full === null ? null : Math.round(full);
    check(
      'gallery cold cache: every tile shows a still within 5 s of the first lit frame (the samples with objects first without them), and all six full stills follow',
      shownMs !== null && shownMs <= 5000 && full !== null && r.stills - r.partial === 6,
      { shownMs, fullMs: full === null ? null : Math.round(full), first: r.first, partial: r.partial, stills: r.stills },
    );
  } finally {
    await browser.close().catch(() => {});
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
    // Every section runs as a returning visitor of the sample gallery unless it asks otherwise.
    asReturningVisitors(browser);
    const shared = await run(browser, base);
    await section('studio checks', () => studioChecks(browser, base));
    await section('link checks', () => linkChecks(browser, base, shared));
    await section('sculpt cap check', () => sculptCapCheck(browser, base));
    await section('layout checks', () => layoutChecks(browser, base));
    await section('atmosphere checks', () => atmosphereChecks(browser, base));
    await section('rack page checks', () => rackPageChecks(browser, base));
    const links = await section('object links', () => objectLinks(server, base));
    const plainPng = await section('object checks', () => objectChecks(browser, base));
    if (links) {
      await section('object link checks', () => objectLinkChecks(browser, base, links, plainPng));
      await section('object layout checks', () => objectLayoutChecks(browser, links));
      await section('object phone check', () => objectPhoneCheck(browser, links));
      await section('object round checks', () => objectRoundChecks(browser, links));
    }
    await section('shape checks', () => shapeChecks(browser, base));
    // Last: by now the objects programs are in this browser's shader cache, as on a second visit.
    await section('gallery checks', () => galleryChecks(browser, base, shared));
    // A browser of its own, so its shader cache is cold, as on a judge's first visit.
    await section('gallery cold checks', () => galleryColdChecks(chromium, base));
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
