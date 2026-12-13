// Mixing palette: a scratch pad where you mix paint like on a real palette (spectral pigment mixing,
// wet blending) and pick the colour you mixed. Separate from the painting and its history.
import { app } from '../app/app';
import { PRESETS, cloneBrush } from '../engine/brush';
import { CpuWetPainter } from '../engine/cpuPainter';
import { StrokeBuilder } from '../engine/stroke';
import { tipIndex } from '../engine/types';
import { rgbToHex, type RGB } from '../core/color';
import { h } from '../ui/dom';
import { button, segmented } from '../ui/controls';
import { openDialog, type DialogHandle } from '../ui/dialog';

let open: DialogHandle | null = null;
let saved: ImageData | null = null;

export function openMixingPad(): void {
  if (open) { open.close(); return; }
  const W = 420, H = 260;
  const d = openDialog('Mixing palette', { width: 470, icon: 'palette', modal: false, className: 'side-dialog', subtitle: 'Mix colours like real paint (blue + yellow = green). Paint here, then click "Pick" to take the mixed colour. Nothing here touches your painting.' });
  open = d;
  const canvas = h('canvas', { class: 'mix-canvas', width: W, height: H, tip: { title: 'Mixing area', desc: 'Drag to paint and mix. Right-click or use Pick mode to take a colour.' } });
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const reset = () => { ctx.fillStyle = '#f6f2ea'; ctx.fillRect(0, 0, W, H); };
  if (saved) ctx.putImageData(saved, 0, 0); else reset();
  let mode: 'paint' | 'mix' | 'pick' = 'paint';
  const swatch = h('span', { class: 'mix-swatch' });
  const hex = h('span', { class: 'mix-hex' });
  const showColor = (c: RGB) => { swatch.style.background = rgbToHex(c); hex.textContent = rgbToHex(c); };
  showColor(app.color);
  const painter = new CpuWetPainter(canvas);
  let sb: StrokeBuilder | null = null;
  let raf = 0, last = 0;
  const loop = (t: number) => {
    painter.tick(t - (last || t)); last = t;
    if (painter.active && !painter.settled) raf = requestAnimationFrame(loop);
    else if (painter.active) { painter.commit(); saved = ctx.getImageData(0, 0, W, H); raf = 0; }
    else raf = 0;
  };
  const pickAt = (x: number, y: number) => {
    const px = ctx.getImageData(Math.max(0, x - 2), Math.max(0, y - 2), 5, 5).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < px.length; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; }
    const c: RGB = [r / n / 255, g / n / 255, b / n / 255];
    app.setColor(c); app.pushRecent(); showColor(c);
  };
  const pos = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }; };
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    const p = pos(e);
    if (mode === 'pick' || e.button === 2 || e.altKey) { pickAt(p.x, p.y); return; }
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (painter.active) painter.commit();
    const base = cloneBrush(PRESETS.find((b) => b.id === (mode === 'mix' ? 'blender' : 'oil'))!);
    const b = { ...base, size: mode === 'mix' ? 40 : 30, pickup: mode === 'mix' ? 0.85 : 0.9, load: mode === 'mix' ? 0 : 0.12, wetness: 0.35, viscosity: 0.6, bristles: 0.2, impasto: 0.2 };
    painter.begin({
      mode: b.mode, opacity: b.opacity, wetness: b.wetness, viscosity: b.viscosity, pickup: b.pickup, load: b.load, transparency: b.transparency,
      wetEdge: b.wetEdge, impasto: b.impasto, grain: 0, grainScale: 1, bristles: b.bristles, tip: tipIndex(b.tip), settle: 250, spectral: true, alphaLock: false, seed: 5,
    }, null);
    sb = new StrokeBuilder({
      brush: b, color: app.color, color2: app.color2, stabilizer: { mode: 'off', strength: 0, predictive: false, catchUp: false },
      symmetry: { mode: 'off', count: 1, mirror: false, cx: 0, cy: 0 }, guides: { enabled: false, magnet: 0, rulers: [], perspective: [], gridSnap: false, gridSize: 10, showGrid: false },
      zoom: 1, isPen: e.pointerType === 'pen', pressureGamma: app.settings.pressureGamma,
    });
    painter.addDabs(sb.push({ ...p, p: e.pressure || 1, tiltX: 0, tiltY: 0, t: e.timeStamp }));
    if (!raf) { last = 0; raf = requestAnimationFrame(loop); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!sb) return;
    const co = (e as any).getCoalescedEvents?.() as PointerEvent[] | undefined;
    for (const ev of co?.length ? co : [e]) { const p = pos(ev); painter.addDabs(sb.push({ ...p, p: ev.pressure || 1, tiltX: 0, tiltY: 0, t: ev.timeStamp })); }
  });
  const end = () => { if (!sb) return; painter.addDabs(sb.finish()); painter.end(); sb = null; if (!raf) raf = requestAnimationFrame(loop); };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  const modeSeg = segmented(mode, [
    { value: 'paint', label: 'Add paint', icon: 'brush', tip: 'Paint the main colour onto the palette; it mixes with wet paint already there.' },
    { value: 'mix', label: 'Mix', icon: 'smudge', tip: 'Stir colours together without adding new paint.' },
    { value: 'pick', label: 'Pick', icon: 'eyedropper', tip: 'Click to take a mixed colour as your main colour. (Right-click also picks in any mode.)' },
  ], (v) => { mode = v; canvas.style.cursor = v === 'pick' ? 'crosshair' : 'default'; });
  const quick = h('div', { class: 'mix-quick' }, h('span', { class: 'hint' }, 'Load paint:'),
    ...app.settings.swatches.slice(0, 12).map((hx) => {
      const s = h('button', { class: 'swatch small', type: 'button', style: `background:${hx}`, tip: { title: hx, desc: 'Load this colour on the brush, then paint on the palette.' } });
      s.addEventListener('click', () => { app.setColorHex(hx); showColor(app.color); mode = 'paint'; modeSeg.set('paint'); });
      return s;
    }));
  app.events.on('color', () => showColor(app.color));
  d.body.append(modeSeg, canvas, quick, h('div', { class: 'row' }, h('span', { class: 'hint' }, 'Brush colour:'), swatch, hex));
  d.footer.append(button('Clear palette', { icon: 'trash', onClick: () => { if (painter.active) painter.commit(); reset(); saved = null; } }), button('Done', { primary: true, onClick: () => d.close() }));
  d.onClose = () => { cancelAnimationFrame(raf); if (painter.active) painter.commit(); saved = ctx.getImageData(0, 0, W, H); open = null; };
}
