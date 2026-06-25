#!/usr/bin/env node
/*
 * SCE-TC02 — 同步延遲 (sync latency) P95 <= 200ms, sampled per §1.
 *
 * Two headless peers in one session. Peer A makes a real local edit (token with
 * embedded send time); Peer B records arrival when its Yjs text observer fires.
 * latency = B_arrival - A_send (same machine, one OS clock — no clock sync).
 *
 * §1 defaults (override if §1 says otherwise):
 *   t_start = local Yjs update emitted (the edit), t_end = remote text.observe.
 *   5 warm-up + 30 measured, ~150ms apart.  PASS when P95 <= 200ms.
 *
 * Prereqs: `npm start` running; `npm install` done. Run: npm run perf:sce02
 * Tunables (env): PORT, SAMPLES, WARMUP, CHROME_PATH.
 *
 * Depends on the signalhub in .env being reachable (it's the transport under
 * test). If the two peers never connect, the run aborts with exit 2.
 */
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');

let CDP;
try { CDP = require('chrome-remote-interface'); }
catch (e) { console.error('Missing dep. Run: npm install'); process.exit(2); }

const PORT = process.env.PORT || 3617;
const SAMPLES = +(process.env.SAMPLES || 30);
const WARMUP = +(process.env.WARMUP || 5);
const CDP_PORT = 9223;
const APP_URL = `http://localhost:${PORT}/`;
const pct = (s, q) => (s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  return [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].find((p) => fs.existsSync(p)) || 'google-chrome';
}
const httpOk = (url) => new Promise((res) => {
  const req = http.get(url, (r) => { r.resume(); res(r.statusCode === 200); });
  req.on('error', () => res(false));
  req.setTimeout(1500, () => { req.destroy(); res(false); });
});
const waitFor = async (fn, ms, label) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(300); }
  throw new Error(`timeout waiting for ${label}`);
};

async function newPage(url) {
  const { id } = await CDP.New({ port: CDP_PORT, url: 'about:blank' });
  const c = await CDP({ port: CDP_PORT, target: id });
  await c.Page.enable(); await c.Runtime.enable();
  await c.Page.addScriptToEvaluateOnNewDocument({ source: "try{localStorage.setItem('p2pPerf','1')}catch(e){}" });
  await c.Page.navigate({ url });
  await c.Page.loadEventFired();
  c._targetId = id;
  return c;
}
const evalJS = async (c, expression) => {
  const { result, exceptionDetails } = await c.Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
  return result.value;
};
const ready = (c) => evalJS(c, '!!(window.__p2pEditor && window.__p2pEditor.editor && window.__p2pEditor.reactiveSwarm)');
const connected = (c) => evalJS(c, '(window.__p2pEditor.reactiveSwarm.peers.length) > 0');

(async () => {
  if (!(await httpOk(APP_URL))) { console.error(`Dev server down at ${APP_URL}. Run: npm start`); process.exit(2); }

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sce02-'));
  const chrome = spawn(chromePath(), [
    '--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${profile}`, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', 'about:blank',
  ], { stdio: 'ignore' });
  const cleanup = () => { try { chrome.kill(); } catch (e) {} try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} };

  let A, B;
  try {
    await waitFor(() => httpOk(`http://localhost:${CDP_PORT}/json/version`), 20000, 'Chrome CDP');

    A = await newPage(APP_URL);
    await waitFor(() => ready(A), 30000, 'peer A ready');
    // A is leader: it pushes the session id into its URL. Join B to the same URL.
    const sessionUrl = await waitFor(async () => {
      const u = await evalJS(A, 'window.location.href');
      return u && u !== APP_URL && u.length > APP_URL.length ? u : false;
    }, 15000, 'session url').then(() => evalJS(A, 'window.location.href'));

    B = await newPage(sessionUrl);
    await waitFor(() => ready(B), 30000, 'peer B ready');
    await waitFor(async () => (await connected(A)) && (await connected(B)), 30000, 'peers connected');

    // B: record arrival time of each token id when its Yjs text observer fires.
    await evalJS(B, `(() => {
      window.__rx = {};
      const ed = window.__p2pEditor.editor;
      window.__p2pEditor.sharedDocument.text.observe(() => {
        const v = ed.getValue(); const re = /<<S(\\d+)>>/g; let m;
        while ((m = re.exec(v))) { const id = m[1]; if (!(id in window.__rx)) window.__rx[id] = Date.now(); }
      });
      return true;
    })()`);

    const latencies = [];
    let lost = 0;
    for (let i = 0; i < WARMUP + SAMPLES; i++) {
      // A: real local edit (fires editor.updated -> Yjs -> broadcast). Returns send time.
      const ts = await evalJS(A, `(() => {
        const ed = window.__p2pEditor.editor, d = ed.aceEditor.session.getDocument();
        const r = d.getLength() - 1, col = d.getLine(r).length;
        const t = Date.now();
        ed.aceEditor.session.insert({ row: r, column: col }, '<<S${i}>>');
        return t;
      })()`);

      // Wait for B to see id i.
      let arrival = null;
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        const v = await evalJS(B, `window.__rx[${i}] || null`);
        if (v) { arrival = v; break; }
        await sleep(10);
      }
      if (arrival == null) { lost++; }
      else if (i >= WARMUP) latencies.push(arrival - ts);
      await sleep(150);
    }

    latencies.sort((a, b) => a - b);
    const report = {
      samples: latencies.length, lost,
      p50_ms: +pct(latencies, 0.5).toFixed(1),
      p95_ms: +pct(latencies, 0.95).toFixed(1),
      max_ms: +(latencies[latencies.length - 1] || 0).toFixed(1),
    };
    console.log(JSON.stringify(report, null, 2));
    if (latencies.length < SAMPLES * 0.8) {
      console.error(`\nSANITY FAIL — only ${latencies.length}/${SAMPLES} arrived (${lost} lost). Transport unstable; result voided.`);
      process.exitCode = 3; return;
    }
    const pass = report.p95_ms <= 200;
    console.log(pass
      ? `SCE-TC02 GATE: PASS — P95 = ${report.p95_ms}ms (<= 200ms).`
      : `SCE-TC02 GATE: FAIL — P95 = ${report.p95_ms}ms (> 200ms).`);
    process.exitCode = pass ? 0 : 1;
  } finally {
    for (const c of [A, B]) if (c) { await c.close().catch(() => {}); await CDP.Close({ port: CDP_PORT, id: c._targetId }).catch(() => {}); }
    cleanup();
  }
})().catch((e) => { console.error('RUN FAILED:', e.message); process.exit(2); });
