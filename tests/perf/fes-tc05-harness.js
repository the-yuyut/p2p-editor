/*
 * FES-TC05 — UI 非阻塞 (UI non-blocking) load + Long Task harness.
 *
 * Drives the three main-thread hotspots of the editor through the REAL code
 * paths and reports the Long Task / task-duration distribution so YT/JA can
 * produce a repeatable P95 number without coordinating two browsers.
 *
 * Hotspots exercised (see src/editor.js):
 *   - setValue()            -> full-document replace        (scnLargeDoc)
 *   - applyDeltas()         -> burst of remote edits        (scnEditBurst)
 *   - updateRemotePresence()-> per-peer marker re-render    (scnMultiCursor)
 *
 * Usage (Chrome console, on the running editor page; for a realistic machine
 * first set DevTools > Performance > CPU: 4x slowdown):
 *
 *   1. Paste this whole file into the console.
 *   2. await FESTC05.runAll()           // or run an individual scenario
 *   3. Read the printed table.          // longTaskCount is the pass gate
 *
 * Pass gate: longTaskCount ~ 0 during the scenario  => P95 over all tasks < 50ms.
 * Headline number: p95_ms from the DevTools trace export (see README).
 *
 * NOTE: the Long Tasks API only reports tasks >= 50ms, so p95_ms below is the
 * P95 *of long tasks only* — it is degenerate by construction (>= 50). Use it
 * together with longTaskCount, not on its own. The true P95-over-all-tasks
 * comes from the exported Performance trace (README, "true P95").
 */
(function () {
  const raf = () => new Promise((r) => requestAnimationFrame(() => r()));

  function getEditor() {
    const app = window.__p2pEditor;
    if (app && app.editor) return app.editor;
    throw new Error(
      'window.__p2pEditor not found. Rebuild with the debug handle in src/index.js, ' +
      'or run scenarios that only need raw Ace.'
    );
  }

  // ---- Long Task / task monitor -------------------------------------------
  const samples = [];
  let observer = null;

  function monitorStart() {
    samples.length = 0;
    if (observer) observer.disconnect();
    observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) samples.push(e.duration);
    });
    observer.observe({ entryTypes: ['longtask'] });
  }

  function percentile(sorted, q) {
    if (!sorted.length) return 0;
    const i = Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1);
    return sorted[i];
  }

  function report(label) {
    const xs = [...samples].sort((a, b) => a - b);
    const row = {
      scenario: label,
      longTaskCount: xs.length,
      p50_ms: +percentile(xs, 0.5).toFixed(1),
      p95_ms: +percentile(xs, 0.95).toFixed(1),
      max_ms: +(xs[xs.length - 1] || 0).toFixed(1),
      // Total Blocking Time: sum of per-task time over the 50ms threshold.
      totalBlocking_ms: +xs.reduce((s, d) => s + Math.max(0, d - 50), 0).toFixed(1),
    };
    console.table([row]);
    return row;
  }

  // ---- Scenarios -----------------------------------------------------------

  // Full-document replace with a large doc (initial/large sync path).
  async function scnLargeDoc({ lines = 8000, cols = 80 } = {}) {
    const editor = getEditor();
    const line = 'x'.repeat(cols);
    const big = Array.from({ length: lines }, (_, i) => `${i} ${line}`).join('\n');
    monitorStart();
    editor.setValue(big);
    await raf();
    return report(`largeDoc(${lines}x${cols})`);
  }

  // Burst of remote edits applied as Ace deltas (remote apply path).
  async function scnEditBurst({ count = 400, batch = 1, text = 'remote-edit ' } = {}) {
    const editor = getEditor();
    monitorStart();
    for (let i = 0; i < count; i += batch) {
      const deltas = [];
      for (let b = 0; b < batch; b++) {
        deltas.push({
          action: 'insert',
          start: { row: 0, column: 0 },
          end: { row: 0, column: text.length },
          lines: [text],
        });
      }
      editor.applyDeltas(deltas);
      if (i % 20 === 0) await raf(); // let the renderer breathe between batches
    }
    await raf();
    return report(`editBurst(${count}/batch${batch})`);
  }

  // Many synthetic peers moving cursors (per-peer marker re-render path).
  async function scnMultiCursor({ peers = 12, moves = 60 } = {}) {
    const editor = getEditor();
    const docLines = Math.max(1, editor.getValue().split('\n').length);
    monitorStart();
    for (let m = 0; m < moves; m++) {
      for (let p = 0; p < peers; p++) {
        const row = (m + p) % docLines;
        const col = (m * 3 + p) % 40;
        editor.updateRemotePresence(
          `perf-peer-${p}`,
          { row, column: col },
          { start: { row, column: col }, end: { row, column: col + 5 } },
          `Perf User ${p}`
        );
      }
      await raf();
    }
    // Clean up synthetic cursors so the editor returns to a clean state.
    for (let p = 0; p < peers; p++) editor.removeRemoteCursor(`perf-peer-${p}`);
    return report(`multiCursor(${peers}peers x${moves}moves)`);
  }

  // Everything at once: large doc, then concurrent edits + cursor churn.
  async function runAll(opts = {}) {
    console.log('FES-TC05: running combined load. Keep the tab focused.');
    const rows = [];
    rows.push(await scnLargeDoc(opts.largeDoc));
    rows.push(await scnEditBurst(opts.editBurst));
    rows.push(await scnMultiCursor(opts.multiCursor));
    console.log('FES-TC05 summary:');
    console.table(rows);
    const worstP95 = Math.max(...rows.map((r) => r.p95_ms));
    const totalLong = rows.reduce((s, r) => s + r.longTaskCount, 0);
    console.log(
      `Gate: ${totalLong} long task(s) total. ` +
      (totalLong === 0
        ? 'PASS (no task crossed 50ms; P95 over all tasks < 50ms).'
        : `Inspect — ${totalLong} task(s) >= 50ms; confirm true P95 from the DevTools trace.`)
    );
    return rows;
  }

  window.FESTC05 = {
    monitorStart,
    report,
    scnLargeDoc,
    scnEditBurst,
    scnMultiCursor,
    runAll,
  };
  console.log('FES-TC05 harness ready. Run:  await FESTC05.runAll()');
})();
