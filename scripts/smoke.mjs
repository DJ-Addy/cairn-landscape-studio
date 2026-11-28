#!/usr/bin/env node
/**
 * Headless render smoke test.
 *
 * Starts a Vite dev server (or uses --url), opens a page in the system's Chrome/Edge via
 * playwright-core, waits until the page reports `window.__cairn.ready` (or `.error`),
 * collects console errors (shader compile errors land here) and saves a screenshot.
 *
 * Usage:
 *   node scripts/smoke.mjs                                   # app at "/", shot to shots/smoke.png
 *   node scripts/smoke.mjs --page "/render-test.html#final" --out shots/final.png
 *   node scripts/smoke.mjs --url http://localhost:5173/ --headed
 *   node scripts/smoke.mjs --eval "window.__cairn.stats"     # print a value after ready
 *
 * Exit code 0 = page became ready with no console errors; 1 otherwise.
 * The JSON summary on stdout is meant to be read by people and agents alike.
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const out = {
    page: '/',
    out: 'shots/smoke.png',
    timeout: 60000,
    width: 1440,
    height: 900,
    url: null,
    headed: false,
    eval: null,
    wait: 'window.__cairn && (window.__cairn.ready === true || !!window.__cairn.error)',
    settle: 250,
    fullPage: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--page') out.page = next();
    else if (a === '--out') out.out = next();
    else if (a === '--timeout') out.timeout = Number(next());
    else if (a === '--width') out.width = Number(next());
    else if (a === '--height') out.height = Number(next());
    else if (a === '--url') out.url = next();
    else if (a === '--headed') out.headed = true;
    else if (a === '--eval') out.eval = next();
    else if (a === '--wait') out.wait = next();
    else if (a === '--settle') out.settle = Number(next());
    else if (a === '--full-page') out.fullPage = true;
    else if (a === '--help' || a === '-h') {
      console.log('see header comment in scripts/smoke.mjs');
      process.exit(0);
    }
  }
  return out;
}

async function launchBrowser(chromium, headed) {
  const args = ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-unsafe-swiftshader'];
  const errors = [];
  for (const channel of ['chrome', 'msedge', 'chromium']) {
    try {
      return { browser: await chromium.launch({ channel, headless: !headed, args }), channel };
    } catch (e) {
      errors.push(`${channel}: ${String(e.message || e).split('\n')[0]}`);
    }
  }
  throw new Error(`Could not launch Chrome, Edge or Chromium:\n  ${errors.join('\n  ')}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { chromium } = await import('playwright-core');

  let server = null;
  let baseUrl = opts.url;
  if (!baseUrl) {
    const { createServer } = await import('vite');
    server = await createServer({
      root,
      logLevel: 'error',
      server: { port: 0, strictPort: false, host: '127.0.0.1' },
    });
    await server.listen();
    baseUrl = server.resolvedUrls?.local?.[0];
    if (!baseUrl) throw new Error('Vite did not report a local URL');
  }
  const target = new URL(opts.page.replace(/^\//, ''), baseUrl.endsWith('/') ? baseUrl : baseUrl + '/').toString();

  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];
  const summary = { url: target, ok: false };
  let browser;
  const t0 = Date.now();
  try {
    const launched = await launchBrowser(chromium, opts.headed);
    browser = launched.browser;
    summary.browser = launched.channel;
    const page = await browser.newPage({ viewport: { width: opts.width, height: opts.height } });
    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error') consoleErrors.push(text);
      else if (msg.type() === 'warning') consoleWarnings.push(text);
    });
    page.on('pageerror', (err) => pageErrors.push(String(err.stack || err.message || err)));

    await page.goto(target, { waitUntil: 'load', timeout: opts.timeout });
    try {
      await page.waitForFunction(opts.wait, null, { timeout: opts.timeout, polling: 100 });
    } catch {
      summary.timedOut = true;
    }
    if (opts.settle > 0) await page.waitForTimeout(opts.settle);

    summary.cairn = await page.evaluate(() => {
      const c = window.__cairn;
      if (!c) return null;
      try {
        return JSON.parse(JSON.stringify(c));
      } catch {
        return { ready: !!c.ready, error: c.error ? String(c.error) : undefined };
      }
    });
    summary.webgl = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      if (!gl) return null;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        floatLinear: !!gl.getExtension('OES_texture_float_linear'),
        colorBufferFloat: !!gl.getExtension('EXT_color_buffer_float'),
      };
    });
    if (opts.eval) {
      try {
        summary.eval = await page.evaluate(opts.eval);
      } catch (e) {
        summary.evalError = String(e.message || e);
      }
    }

    const outPath = resolve(root, opts.out);
    mkdirSync(dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath, fullPage: opts.fullPage });
    summary.screenshot = outPath;
  } catch (e) {
    summary.fatal = String(e.stack || e.message || e);
  } finally {
    summary.elapsedMs = Date.now() - t0;
    summary.consoleErrors = consoleErrors;
    summary.pageErrors = pageErrors;
    summary.consoleWarnings = consoleWarnings.slice(0, 20);
    summary.ok =
      !summary.fatal &&
      !summary.timedOut &&
      consoleErrors.length === 0 &&
      pageErrors.length === 0 &&
      !(summary.cairn && summary.cairn.error);
    if (browser) await browser.close().catch(() => {});
    if (server) await server.close().catch(() => {});
  }
  console.log(JSON.stringify(summary, null, 2));
  process.exit(summary.ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
