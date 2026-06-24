# FES-TC05 — UI 非阻塞 (UI non-blocking), P95 ≤ 50ms

**Acceptance:** 95th-percentile main-thread task ≤ 50 ms while the editor is under
load. **Method:** Chrome DevTools Long Tasks. **Owners:** YT、JA.

This folder provides a repeatable load harness so the measurement doesn't depend
on hand-coordinating two browsers.

## Why two numbers

A "Long Task" is *defined* as any main-thread task ≥ 50 ms (the Long Tasks API
only reports those). So "P95 of long tasks ≤ 50 ms" is degenerate. Measure both:

- **Gate (fast):** `longTaskCount` during the scenario should be ≈ 0. If almost
  no task crosses 50 ms, then P95 over *all* tasks is < 50 ms by definition.
- **Headline (true P95):** compute P95 over the full task distribution from an
  exported DevTools Performance trace (below).

## What it stresses

Drives the three blocking hotspots in `src/editor.js` through the real paths:

| Scenario        | Code path                | Hotspot                          |
| --------------- | ------------------------ | -------------------------------- |
| `scnLargeDoc`   | `setValue()`             | full-document replace            |
| `scnEditBurst`  | `applyDeltas()`          | burst of remote edits            |
| `scnMultiCursor`| `updateRemotePresence()` | per-peer marker re-render (O(N)) |

Requires the debug handle `window.__p2pEditor` added in `src/index.js`.

## SCE-TC02 — 同步延遲 (sync latency), P95 ≤ 200ms

Separate metric, separate rig. Two headless peers in one session: peer A makes a
real local edit, peer B records arrival when its Yjs observer fires; latency =
B_arrival − A_send (one OS clock, no sync). 5 warm-up + 30 measured.

```bash
npm start && npm run perf:sce02     # exit 0 = PASS (P95 ≤ 200ms)
```

> **Caveat:** both peers run on this machine, so the WebRTC data channel is
> loopback — measured P95 ≈ 2 ms. That validates the pipeline but is NOT
> representative of real WAN latency. For a true number, run the two peers on
> different networks (point both at the same `SIGNALHUB_URL`, open the session
> URL on each, paste `fes-tc05-harness.js`-style timing — or just two real
> browsers and a stopwatch over 30 edits). Needs the `.env` signalhub live.

## FES-TC05 — automated (one command)

Headless Chrome + CDP trace; computes P95 over all main-thread tasks and exits
non-zero on FAIL (CI-usable). No DevTools clicking.

```bash
npm install                 # once: brings in chrome-remote-interface
npm start                   # terminal 1: serves http://localhost:3617
npm run perf:festc05        # terminal 2: launches headless Chrome, prints P95
```

Tunables via env, e.g. stress a low-end device / bigger inputs:

```bash
THROTTLE=6 LINES=20000 PEERS=40 MOVES=120 npm run perf:festc05
```

Measured baseline (this repo, Chrome headless, 4× CPU): **P95 ≈ 0.1 ms**,
heaviest single editor task ≈ 21–30 ms, P99 ≈ 1.6 ms → **PASS** with headroom.

> The runner injects a deliberate 120 ms main-thread block and asserts it shows
> up in the trace; if it doesn't, the result is voided (exit 3). This guards
> against silently measuring nothing — the in-page Long Tasks API does **not**
> emit in headless Chrome, which is why we parse `RunTask` from a trace instead.

## Run it — manual (Chrome DevTools)

1. `npm start`, open the editor in Chrome, join/start a session.
2. DevTools → **Performance** → ⚙️ **CPU: 4× slowdown** (measure a realistic,
   not flagship, machine). Keep the tab focused.
3. Paste `fes-tc05-harness.js` into the console.
4. Run:

   ```js
   await FESTC05.runAll()                 // all three scenarios + summary
   // or individually:
   await FESTC05.scnLargeDoc({ lines: 8000, cols: 80 })
   await FESTC05.scnEditBurst({ count: 400 })
   await FESTC05.scnMultiCursor({ peers: 12, moves: 60 })
   ```

Each prints `longTaskCount`, `p50/p95/max`, and `totalBlocking_ms` (TBT).
Repeat ~3× and average. Keep CPU throttle + sizes fixed across builds so the
numbers are comparable.

## True P95 from a trace (headline number)

1. DevTools → Performance → **Record**, run `await FESTC05.runAll()`, **Stop**.
2. **Save profile** (⬇️) → `trace.json` next to this README.
3. Compute P95 over all main-thread tasks:

   ```bash
   node -e '
   const t = require("./trace.json");
   const ev = t.traceEvents || t;
   const d = ev.filter(e => e.name === "RunTask" && e.ph === "X")
               .map(e => e.dur / 1000).sort((a, b) => a - b);   // µs -> ms
   const p = q => d[Math.ceil(q * d.length) - 1];
   console.log({ tasks: d.length, p50: +p(.5).toFixed(1), p95: +p(.95).toFixed(1), max: +d.at(-1).toFixed(1) });
   '
   ```

   **PASS when `p95` ≤ 50.**

## Recording the result

Log per build: CPU-throttle setting, scenario sizes, and the three numbers
(`longTaskCount`, `p95_ms`, `totalBlocking_ms`) averaged over 3 runs, plus the
trace-derived `p95`. That flips FES-TC05 from `待量測` to a measured value.
