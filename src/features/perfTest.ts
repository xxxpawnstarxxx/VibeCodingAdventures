// Performance check: measures this device on the real paint engine and the current painting, then
// gives a plain-language verdict and recommendations. Nothing it draws is kept or added to history.
import { app } from '../app/app';
import { PRESETS, cloneBrush } from '../engine/brush';
import { StrokeBuilder } from '../engine/stroke';
import { tipIndex } from '../engine/types';
import { Layer, ctx2d } from '../core/layer';
import { blurImage, floodFillMask } from '../wasm/wasm';
import { h } from '../ui/dom';
import { button } from '../ui/controls';
import { openDialog } from '../ui/dialog';

export interface PerfResult {
  device: Record<string, string | number>;
  strokes: { brush: string; size: number; fps: number; worstMs: number; settleMs: number }[];
  panFps: number;
  wasm: { blurMs: number; fillMs: number };
  saveMs: number;
  score: number;
  verdict: string;
  tips: string[];
}

const frame = () => new Promise<number>((r) => requestAnimationFrame(r));

/** Paint one test stroke the way a pen would (a few samples per frame) and time the frames. */
async function strokeTest(layer: Layer, brushId: string, size: number): Promise<PerfResult['strokes'][number]> {
  const b = { ...cloneBrush(PRESETS.find((p) => p.id === brushId)!), size };
  const doc = app.doc;
  const sb = new StrokeBuilder({
    brush: b, color: [0.2, 0.35, 0.8], color2: [1, 1, 1],
    stabilizer: { mode: 'off', strength: 0, predictive: false, catchUp: false },
    symmetry: { ...app.settings.symmetry, mode: 'off' }, guides: { ...app.settings.guides, enabled: false },
    zoom: app.view.view.zoom, isPen: true, pressureGamma: 1,
  });
  app.backend.beginStroke(layer, {
    mode: b.mode, opacity: b.opacity, wetness: b.wetness, viscosity: b.viscosity, pickup: b.pickup, load: b.load,
    transparency: b.transparency, wetEdge: b.wetEdge, impasto: b.impasto, grain: b.grain, grainScale: b.grainScale,
    bristles: b.bristles, tip: tipIndex(b.tip), settle: b.settle, spectral: app.settings.spectral, alphaLock: false, seed: 7,
  }, null, 'Performance test');
  // ~1.2 s of fast scribbling across the canvas, 4 pen samples per frame (like a 240 Hz tablet at 60 fps)
  const frames = 72, perFrame = 4, n = frames * perFrame;
  const times: number[] = [];
  let last = await frame();
  for (let f = 0; f < frames; f++) {
    for (let k = 0; k < perFrame; k++) {
      const i = f * perFrame + k, t = i / n;
      const x = doc.width * (0.1 + 0.8 * t), y = doc.height * (0.5 + 0.3 * Math.sin(t * Math.PI * 6));
      app.backend.addDabs(sb.push({ x, y, p: 0.4 + 0.6 * Math.sin(t * Math.PI), tiltX: 0, tiltY: 0, t: performance.now() }));
    }
    const now = await frame();
    times.push(now - last);
    last = now;
  }
  app.backend.addDabs(sb.finish());
  app.backend.endStroke();
  const t0 = performance.now();
  await app.backend.flush();
  const settleMs = performance.now() - t0;
  times.shift(); // first frame includes setup
  const avg = times.reduce((a, b2) => a + b2, 0) / times.length;
  return { brush: b.name, size, fps: Math.round(1000 / avg), worstMs: Math.round(Math.max(...times)), settleMs: Math.round(settleMs) };
}

export async function runPerformanceTest(progress: (msg: string) => void = () => {}): Promise<PerfResult> {
  const doc = app.doc;
  await app.backend.flush();
  const gpuInfo = app.backend.label;
  const device: PerfResult['device'] = {
    engine: gpuInfo,
    canvas: `${doc.width} × ${doc.height}`,
    layers: doc.layers.length,
    cpuThreads: navigator.hardwareConcurrency ?? 0,
    memoryGB: (navigator as any).deviceMemory ?? 'unknown',
    screen: `${screen.width}×${screen.height} @${devicePixelRatio}x`,
    browser: navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 120),
  };
  // a temporary top layer, outside history
  const commit = app.backend.onCommit;
  app.backend.onCommit = () => {};
  const layer = new Layer('Performance test', doc.width, doc.height);
  const prevActive = doc.activeId;
  doc.insertLayer(layer, doc.layers.length);
  const strokes: PerfResult['strokes'] = [];
  try {
    for (const [id, size] of [['ink', 12], ['watercolor', 60], ['oil', 60], ['wash', 180], ['smudge', 60]] as [string, number][]) {
      progress(`Painting test stroke: ${PRESETS.find((p) => p.id === id)!.name} ${size}px…`);
      // strokes overlap, so later brushes paint (and mix) over earlier paint - the realistic case
      strokes.push(await strokeTest(layer, id, size));
      await frame();
    }
  } finally {
    doc.removeLayer(layer);
    doc.activeId = prevActive;
    doc.events.emit('structure', undefined);
    app.backend.onCommit = commit;
  }
  if (app.backend.label !== gpuInfo) device.engine = `${gpuInfo} → fell back to ${app.backend.label} during the test`;
  // panning / redraw speed with the real layers
  progress('Measuring pan & zoom smoothness…');
  const v0 = { ...app.view.view };
  const pt: number[] = [];
  let last = await frame();
  for (let i = 0; i < 60; i++) {
    app.view.view.x = v0.x + Math.sin(i / 6) * 40;
    app.view.view.zoom = v0.zoom * (1 + Math.sin(i / 9) * 0.05);
    app.view.requestRender();
    const now = await frame();
    pt.push(now - last); last = now;
  }
  app.view.view = v0; app.view.requestRender();
  pt.shift();
  const panFps = Math.round(1000 / (pt.reduce((a, b) => a + b, 0) / pt.length));
  // WASM kernels
  progress('Testing image tools (WebAssembly)…');
  const img = ctx2d(doc.flatten({ background: true })).getImageData(0, 0, doc.width, doc.height);
  let t = performance.now(); blurImage(img, 8); const blurMs = Math.round(performance.now() - t);
  t = performance.now(); floodFillMask(img, doc.width / 2, doc.height / 2, 32, true); const fillMs = Math.round(performance.now() - t);
  // saving
  progress('Testing save speed…');
  t = performance.now();
  for (const l of doc.layers) await new Promise((r) => l.canvas.toBlob(r, 'image/png'));
  const saveMs = Math.round(performance.now() - t);

  // verdict
  const wet = strokes.filter((s) => s.brush !== 'Ink pen');
  const minFps = Math.min(...strokes.map((s) => s.fps));
  const wetFps = wet.reduce((a, s) => a + s.fps, 0) / wet.length;
  const score = Math.round(Math.min(100, (Math.min(60, wetFps) / 60) * 55 + (Math.min(60, panFps) / 60) * 25 + (Math.min(60, minFps) / 60) * 20));
  const verdict = score >= 85 ? 'Runs smoothly - everything at full quality.' : score >= 65 ? 'Runs well - big wet brushes may occasionally dip.' : score >= 45 ? 'Usable - expect some lag with big wet brushes.' : 'Struggling - use the tips below for a smoother experience.';
  const tips: string[] = [];
  if (app.backend.kind === 'canvas2d') tips.push('WebGPU is not active, so paint runs on the CPU. Use a recent Chrome or Edge (and keep hardware acceleration on in browser settings) for much faster wet brushes.');
  const big = strokes.find((s) => s.size >= 150);
  if (big && big.fps < 40) tips.push('Very big wet brushes are the heaviest: keep the Watercolour wash under ~100 px, or lower "Wetness" / "Flow time" in the brush settings.');
  if (wetFps < 40 && doc.width * doc.height > 4e6) tips.push(`Your canvas is large (${doc.width} × ${doc.height}). A smaller canvas such as A4 at 150 dpi or 2048 × 1536 is noticeably faster.`);
  if (panFps < 45 && doc.layers.length > 8) tips.push('Many layers slow down redraws. Merge finished layers (Layer → Merge down).');
  if (panFps < 45) tips.push('Pan/zoom is not smooth: close other heavy tabs, or reduce the browser window size on high-resolution screens.');
  if (saveMs > 1500) tips.push('Saving takes a while on this painting. Auto-save runs in the background but you can turn it off in Preferences if you notice hitches.');
  const tilting = strokes.find((s) => s.worstMs > 120);
  if (tilting) tips.push(`Occasional hitch of ${tilting.worstMs} ms with ${tilting.brush} - plugging in the charger (laptops throttle on battery) usually helps.`);
  if (!tips.length) tips.push('No changes needed. Enjoy!');
  return { device, strokes, panFps, wasm: { blurMs, fillMs }, saveMs, score, verdict, tips };
}

export function openPerformanceTest(): void {
  const d = openDialog('Performance check', { width: 640, icon: 'timer', subtitle: 'Measures how Flowpaint runs on this device with your current painting (about 15 seconds). Nothing is changed or added to your painting or history.' });
  const out = h('div', { class: 'perf-out' }, h('p', { class: 'hint' }, 'Tip: plug laptops into power first - many slow down on battery.'));
  let last: PerfResult | null = null;
  const runBtn = button('Run check', { icon: 'play', primary: true, onClick: async () => {
    runBtn.disabled = true;
    out.innerHTML = '';
    const status = h('p', { class: 'hint' }, 'Starting…');
    out.append(status);
    try {
      last = await runPerformanceTest((m) => (status.textContent = m));
      render(last);
    } catch (e) { status.textContent = 'The check failed: ' + (e as Error).message; }
    runBtn.disabled = false;
  } });
  const render = (r: PerfResult) => {
    out.innerHTML = '';
    const grade = r.score >= 85 ? 'good' : r.score >= 45 ? 'ok' : 'bad';
    out.append(
      h('div', { class: `perf-score ${grade}` }, h('span', { class: 'perf-num' }, String(r.score)), h('span', null, r.verdict)),
      h('table', { class: 'perf-table' },
        h('tr', null, h('th', null, 'Test'), h('th', null, 'Smoothness'), h('th', null, 'Worst frame'), h('th', null, 'Settle')),
        ...r.strokes.map((s) => h('tr', null, h('td', null, `${s.brush} ${s.size}px`), h('td', { class: fpsClass(s.fps) }, `${s.fps} fps`), h('td', null, `${s.worstMs} ms`), h('td', null, `${s.settleMs} ms`))),
        h('tr', null, h('td', null, 'Pan & zoom'), h('td', { class: fpsClass(r.panFps) }, `${r.panFps} fps`), h('td', null, ''), h('td', null, '')),
        h('tr', null, h('td', null, 'Blur / fill (WASM)'), h('td', null, `${r.wasm.blurMs} / ${r.wasm.fillMs} ms`), h('td', null, ''), h('td', null, '')),
        h('tr', null, h('td', null, 'Save all layers'), h('td', null, `${r.saveMs} ms`), h('td', null, ''), h('td', null, '')),
      ),
      h('div', { class: 'sub-title' }, 'Recommendations'),
      h('ul', { class: 'perf-tips' }, ...r.tips.map((t) => h('li', null, t))),
      h('details', null, h('summary', null, 'Device details'), h('pre', { class: 'api-output' }, Object.entries(r.device).map(([k, v]) => `${k}: ${v}`).join('\n'))),
    );
  };
  d.body.append(out);
  d.footer.append(
    button('Copy results', { icon: 'copy', tip: 'Copy the results as text - e.g. to share them for troubleshooting.', onClick: () => { if (last) { void navigator.clipboard?.writeText(JSON.stringify(last, null, 2)); app.toast('Results copied.', 'success'); } } }),
    runBtn,
  );
}

const fpsClass = (f: number) => (f >= 50 ? 'good' : f >= 30 ? 'ok' : 'bad');
