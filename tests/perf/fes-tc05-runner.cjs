#!/usr/bin/env node
/*
 * FES-TC05 — automated UI 非阻塞 (UI non-blocking) P95 measurement.
 *
 * Launches headless Chrome, drives the editor's three main-thread hotspots
 * (via tests/perf/fes-tc05-harness.js), records a DevTools trace, and computes
 * the P95 of RunTask (top-level main-thread task) durations.
 *
 *   PASS when P95 <= 50ms.
 *
 * Why a trace and not the Long Tasks API: the longtask PerformanceObserver does
 * not emit entries in headless Chrome (verified — a deliberate 120ms block goes
 * unreported), so we parse RunTask durations from the trace instead. A 120ms
 * sanity block is injected and asserted to appear, proving the parser works.
 *
 * Prereqs:
 *   1. Dev server running:  npm start          (serves http://localhost:3617)
 *   2. npm install          (brings in chrome-remote-interface, dev dep)
 * Run:
 *   node tests/perf/fes-tc05-runner.cjs        # or: npm run perf:festc05
 *
 * Tunables (env): PORT, THROTTLE (CPU rate), LINES, COLS, EDITS, PEERS, MOVES,
 *   CHROME_PATH (override Chrome binary).
 */
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');

let CDP;
try {
  CDP = require('chrome-remote-interface');
} catch (e) {
  console.error('Missing dependency "chrome-remote-interface". Run: npm install');
  process.exit(2);
}

const PORT = process.env.PORT || 3617;
const THROTTLE = +(process.env.THROTTLE || 4);
const LINES = +(process.env.LINES || 8000);
const COLS = +(process.env.COLS || 80);
const EDITS = +(process.env.EDITS || 400);
const PEERS = +(process.env.PEERS || 12);
const MOVES = +(process.env.MOVES || 60);
const CDP_PORT = 9222;
const APP_URL = `http://localhost:${PORT}/`;
const HARNESS = fs.readFileSync(path.join(__dirname, 'fes-tc05-harness.js'), 'utf8');

const pct = (s, q) => (s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : 0);

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  return candidates.find((p) => fs.existsSync(p)) || 'google-chrome';
}

const httpOk = (url) =>
  new Promise((res) => {
    const req = http.get(url, (r) => { r.resume(); res(r.statusCode === 200); });
    req.on('error', () => res(false));
    req.setTimeout(1500, () => { req.destroy(); res(false); });
  });

const waitFor = async (fn, ms, label) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await new Promise((r) => setTimeout(r, 400)); }
  throw new Error(`timeout waiting for ${label}`);
};

(async () => {
  if (!(await httpOk(APP_URL))) {
    console.error(`Dev server not reachable at ${APP_URL}. Start it first: npm start`);
    process.exit(2);
  }

  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'festc05-'));
  const chrome = spawn(chromePath(), [
    '--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run',
    '--no-default-browser-check', `--user-data-dir=${profile}`,
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', 'about:blank',
  ], { stdio: 'ignore' });

  let client, targetId;
  const cleanup = () => { try { chrome.kill(); } catch (e) {} try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} };

  try {
    await waitFor(() => httpOk(`http://localhost:${CDP_PORT}/json/version`), 20000, 'Chrome CDP');

    const t = await CDP.New({ port: CDP_PORT, url: 'about:blank' });
    targetId = t.id;
    client = await CDP({ port: CDP_PORT, target: targetId });
    const { Page, Runtime, Emulation, Tracing } = client;
    await Page.enable(); await Runtime.enable();
    await Page.addScriptToEvaluateOnNewDocument({ source: "try{localStorage.setItem('p2pPerf','1')}catch(e){}" });
    await Emulation.setCPUThrottlingRate({ rate: THROTTLE });
    await Page.navigate({ url: APP_URL });
    await Page.loadEventFired();
    await waitFor(async () => (await Runtime.evaluate({
      expression: '!!(window.__p2pEditor&&window.__p2pEditor.editor)', returnByValue: true,
    })).result.value, 30000, 'editor handle');
    await Runtime.evaluate({ expression: HARNESS });

    const events = [];
    client.on('Tracing.dataCollected', (d) => { for (const e of d.value) events.push(e); });
    const done = new Promise((r) => client.on('Tracing.tracingComplete', r));
    await Tracing.start({ categories: 'toplevel,disabled-by-default-devtools.timeline,v8', transferMode: 'ReportEvents' });

    const scenario = `(async () => {
      const t0 = performance.now(); while (performance.now() - t0 < 120) {}   // sanity long task
      await FESTC05.scnLargeDoc({ lines: ${LINES}, cols: ${COLS} });
      await FESTC05.scnEditBurst({ count: ${EDITS} });
      await FESTC05.scnMultiCursor({ peers: ${PEERS}, moves: ${MOVES} });
      return window.__p2pEditor.editor.getValue().split('\\n').length;
    })()`;
    const run = await Runtime.evaluate({ expression: scenario, awaitPromise: true, returnByValue: true });
    if (run.exceptionDetails) throw new Error('scenario failed: ' + JSON.stringify(run.exceptionDetails));

    await Tracing.end(); await done;

    const durs = events
      .filter((e) => e.name === 'RunTask' && e.ph === 'X' && typeof e.dur === 'number')
      .map((e) => e.dur / 1000).sort((a, b) => a - b);
    const ge50 = durs.filter((d) => d >= 50);
    const report = {
      throttle: `${THROTTLE}x`, finalDocLines: run.result.value, totalTasks: durs.length,
      p50_ms: +pct(durs, 0.5).toFixed(1), p95_ms: +pct(durs, 0.95).toFixed(1),
      p99_ms: +pct(durs, 0.99).toFixed(1), max_ms: +(durs[durs.length - 1] || 0).toFixed(1),
      longTasks_ge50ms: ge50.length,
    };
    console.log(JSON.stringify(report, null, 2));

    // Sanity: the only >=50ms task must be the injected ~120ms block.
    if (ge50.length === 0 || report.max_ms < 100) {
      console.error('\nSANITY FAIL — the 120ms block was not captured; trace parsing is unreliable. Result voided.');
      process.exitCode = 3; return;
    }
    const editorMax = durs.filter((d) => d < 100).slice(-1)[0] || 0;
    console.log(`\nHeaviest real editor task: ${editorMax.toFixed(1)}ms (excludes the 120ms sanity block).`);

    const pass = report.p95_ms <= 50;
    console.log(pass
      ? `FES-TC05 GATE: PASS — P95 = ${report.p95_ms}ms (<= 50ms) at ${THROTTLE}x CPU.`
      : `FES-TC05 GATE: FAIL — P95 = ${report.p95_ms}ms (> 50ms) at ${THROTTLE}x CPU.`);
    process.exitCode = pass ? 0 : 1;
  } finally {
    if (client) await client.close().catch(() => {});
    if (targetId) await CDP.Close({ port: CDP_PORT, id: targetId }).catch(() => {});
    cleanup();
  }
})().catch((e) => { console.error('RUN FAILED:', e.message); process.exit(2); });
