// Text tool: click to place, type in the options bar, drag to move, Apply to paint it.
import { app } from '../app/app';
import type { ToolEvent, Viewport } from '../app/viewport';
import { addLayer, editPixels } from '../app/ops';
import { cssRgb } from '../core/color';
import type { Pt } from '../core/geom';
import { ctx2d } from '../core/layer';
import { h } from '../ui/dom';
import { button, segmented, select, slider, toggle } from '../ui/controls';
import type { Tool } from './tool';

export const FONTS: { value: string; label: string; css: string }[] = [
  { value: 'sans', label: 'Clean (sans-serif)', css: 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' },
  { value: 'serif', label: 'Classic (serif)', css: 'Georgia, "Times New Roman", serif' },
  { value: 'rounded', label: 'Rounded', css: 'ui-rounded, "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif' },
  { value: 'hand', label: 'Handwritten', css: '"Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", cursive' },
  { value: 'script', label: 'Brush script', css: '"Brush Script MT", "Snell Roundhand", "Segoe Script", cursive' },
  { value: 'display', label: 'Bold display', css: 'Impact, "Haettenschweiler", "Arial Black", sans-serif' },
  { value: 'mono', label: 'Typewriter (mono)', css: 'ui-monospace, "Courier New", Menlo, Consolas, monospace' },
];

export const textOpts = {
  text: 'Your text', font: 'sans', size: 96, bold: false, italic: false, align: 'left' as CanvasTextAlign,
  outline: 0, lineHeight: 1.2, ownLayer: true, shadow: false,
};

let pos: Pt | null = null;
let drag: { start: Pt; pos0: Pt } | null = null;
let input: HTMLTextAreaElement | null = null;

function fontCss(): string {
  const f = FONTS.find((x) => x.value === textOpts.font) ?? FONTS[0];
  return `${textOpts.italic ? 'italic ' : ''}${textOpts.bold ? '700 ' : '400 '}${textOpts.size}px ${f.css}`;
}

/** Draw the text block at p into ctx (document coordinates). */
export function drawText(ctx: CanvasRenderingContext2D, p: Pt, text = textOpts.text): void {
  ctx.save();
  ctx.font = fontCss();
  ctx.textAlign = textOpts.align;
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  const lines = text.split('\n');
  const lh = textOpts.size * textOpts.lineHeight;
  if (textOpts.shadow) { ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = textOpts.size * 0.12; ctx.shadowOffsetX = ctx.shadowOffsetY = textOpts.size * 0.05; }
  lines.forEach((ln, i) => {
    const y = p.y + i * lh;
    if (textOpts.outline > 0) { ctx.strokeStyle = cssRgb(app.color2); ctx.lineWidth = textOpts.outline * 2; ctx.strokeText(ln, p.x, y); }
    ctx.fillStyle = cssRgb(app.color);
    ctx.fillText(ln, p.x, y);
  });
  ctx.restore();
}

function bounds(): { x: number; y: number; w: number; h: number } | null {
  if (!pos) return null;
  const c = document.createElement('canvas').getContext('2d')!;
  c.font = fontCss();
  const lines = textOpts.text.split('\n');
  const w = Math.max(10, ...lines.map((l) => c.measureText(l).width)) + textOpts.outline * 2;
  const hh = lines.length * textOpts.size * textOpts.lineHeight;
  const x = textOpts.align === 'center' ? pos.x - w / 2 : textOpts.align === 'right' ? pos.x - w : pos.x;
  return { x: x - textOpts.outline, y: pos.y - textOpts.outline, w, h: hh + textOpts.outline * 2 };
}

export async function commitText(at: Pt | null = pos): Promise<void> {
  if (!at || !textOpts.text.trim()) { pos = null; app.view.requestOverlay(); return; }
  const p = { ...at };
  pos = null;
  if (textOpts.ownLayer) {
    const l = app.doc.createLayer('Text: ' + textOpts.text.split('\n')[0].slice(0, 24));
    drawText(ctx2d(l.canvas), p);
    addLayer(l, undefined, 'Add text');
  } else {
    await editPixels(app.doc.active, null, 'Add text', 'ascii', (ctx) => drawText(ctx, p));
  }
  app.view.requestOverlay();
}

export const textTool: Tool = {
  id: 'text', name: 'Text', icon: 'ascii', key: 'T',
  desc: 'Add titles, labels, signatures or speech bubble text. Click to place, type in the bar at the top, drag to move, then Apply.',
  hint: 'Click to place text · Type in the box above · Drag the text to move it · Ctrl+Enter or Apply to finish · Esc cancels',
  cursor: 'text',
  down(e: ToolEvent) {
    const p = { x: e.x, y: e.y };
    const b = bounds();
    if (pos && b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) { drag = { start: p, pos0: { ...pos } }; return; }
    if (pos) void commitText();
    pos = p;
    app.view.requestOverlay();
    setTimeout(() => { input?.focus(); input?.select(); }, 0);
  },
  move(e: ToolEvent) {
    if (!drag || !pos) return;
    pos = { x: drag.pos0.x + e.x - drag.start.x, y: drag.pos0.y + e.y - drag.start.y };
    app.view.requestOverlay();
  },
  up() { drag = null; },
  deactivate() { if (pos) void commitText(); },
  key_(e) {
    if (!pos) return false;
    if (e.key === 'Escape') { pos = null; app.view.requestOverlay(); return true; }
    if (e.key === 'Enter') { void commitText(); return true; }
    return false;
  },
  drawOverlay(ctx: CanvasRenderingContext2D, vp: Viewport) {
    if (!pos) return;
    vp.docTransform(ctx);
    drawText(ctx, pos);
    const b = bounds()!;
    const px = 1 / vp.view.zoom;
    ctx.setLineDash([5 * px, 4 * px]);
    ctx.lineWidth = px;
    ctx.strokeStyle = '#4b8bff';
    ctx.strokeRect(b.x - 4 * px, b.y - 4 * px, b.w + 8 * px, b.h + 8 * px);
  },
  options() {
    const ta = h('textarea', { class: 'text-input', rows: 1, value: textOpts.text, spellcheck: true, 'aria-label': 'Text', placeholder: 'Type your text…' });
    ta.addEventListener('input', () => { textOpts.text = ta.value; app.view.requestOverlay(); });
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void commitText(); }
      if (e.key === 'Escape') { pos = null; app.view.requestOverlay(); ta.blur(); }
    });
    input = ta;
    const upd = () => app.view.requestOverlay();
    return h('div', { class: 'opts' },
      h('label', { class: 'field', tip: { title: 'Text', desc: 'Type here. Enter makes a new line; Ctrl+Enter applies.' } }, ta),
      select('Font', textOpts.font, FONTS.map((f) => ({ value: f.value, label: f.label })), (v) => { textOpts.font = v; upd(); }, 'Typeface style. Uses fonts available on your computer.'),
      slider({ label: 'Size', min: 8, max: 600, step: 1, value: textOpts.size, unit: 'px', curve: 2, compact: true, onInput: (v) => { textOpts.size = v; upd(); }, tip: 'Letter height in pixels.' }),
      toggle('Bold', textOpts.bold, (v) => { textOpts.bold = v; upd(); }),
      toggle('Italic', textOpts.italic, (v) => { textOpts.italic = v; upd(); }),
      segmented(textOpts.align as 'left', [{ value: 'left', label: 'Left', tip: 'Align lines to the left of the click point.' }, { value: 'center', label: 'Centre', tip: 'Centre lines on the click point.' }, { value: 'right', label: 'Right', tip: 'Align lines to the right.' }], (v) => { textOpts.align = v; upd(); }),
      slider({ label: 'Outline', min: 0, max: 30, step: 0.5, value: textOpts.outline, unit: 'px', compact: true, onInput: (v) => { textOpts.outline = v; upd(); }, tip: 'Outline thickness, drawn in the second colour. Great for readable titles over pictures.' }),
      toggle('Shadow', textOpts.shadow, (v) => { textOpts.shadow = v; upd(); }, 'Soft drop shadow behind the letters.'),
      toggle('Own layer', textOpts.ownLayer, (v) => (textOpts.ownLayer = v), 'Put each text on a new layer so it can be moved or changed later without touching your painting.'),
      button('Apply', { icon: 'check', primary: true, small: true, tip: { title: 'Apply text', key: 'Ctrl+Enter' }, onClick: () => void commitText() }),
    );
  },
};
