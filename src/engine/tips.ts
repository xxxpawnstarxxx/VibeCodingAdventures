// Procedurally generated brush tips (sponge, splat, leaf, grass…). Alpha = amount of paint.
import type { TipImage } from './paintModel';
import { hash2, valueNoise } from './paintModel';

export type GeneratedTip = 'sponge' | 'splat' | 'leaf' | 'grass' | 'star' | 'heart' | 'cloud' | 'charcoal' | 'rough' | 'bristles' | 'snow';

export const TIP_NAMES: { id: GeneratedTip; label: string }[] = [
  { id: 'sponge', label: 'Sponge' }, { id: 'splat', label: 'Splatter' }, { id: 'leaf', label: 'Leaf' }, { id: 'grass', label: 'Grass blades' },
  { id: 'star', label: 'Star' }, { id: 'heart', label: 'Heart' }, { id: 'cloud', label: 'Cloud puff' }, { id: 'charcoal', label: 'Charcoal' },
  { id: 'rough', label: 'Rough round' }, { id: 'bristles', label: 'Bristle cluster' }, { id: 'snow', label: 'Snowflake' },
];

const S = 128;
const cache = new Map<string, { image: ImageData; tip: TipImage; url: string }>();

function draw(id: GeneratedTip, x: CanvasRenderingContext2D): void {
  const c = S / 2;
  x.fillStyle = '#000';
  x.strokeStyle = '#000';
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  switch (id) {
    case 'sponge':
    case 'charcoal':
    case 'rough': {
      // shaped by noise: holes for sponge, streaky grain for charcoal, ragged edge for rough
      const img = x.createImageData(S, S);
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
        const dx = (i - c) / c, dy = (j - c) / c;
        let d = Math.hypot(dx, dy);
        let a = 0;
        if (id === 'sponge') {
          d *= 1 + (valueNoise(i / 18, j / 18, 3) - 0.5) * 0.5;
          const holes = valueNoise(i / 7, j / 7, 9) * 0.7 + valueNoise(i / 3, j / 3, 5) * 0.3;
          a = d < 1 ? (holes > 0.48 ? 1 : 0.15) * (1 - Math.pow(d, 6)) : 0;
        } else if (id === 'charcoal') {
          const e = Math.hypot(dx, dy * 1.6) * (1 + (valueNoise(i / 10, j / 10, 4) - 0.5) * 0.4);
          const streak = valueNoise(i / 2.5, j / 14, 7) * 0.6 + hash2(i, j, 2) * 0.4;
          a = e < 1 ? Math.max(0, streak * 1.5 - 0.35) * (1 - e * e) : 0;
        } else {
          d *= 1 + (valueNoise(Math.atan2(dy, dx) * 4 + 10, 0.5, 6) - 0.5) * 0.35 + (hash2(i, j, 8) - 0.5) * 0.08;
          a = d < 1 ? Math.min(1, (1 - d) * 6) : 0;
        }
        img.data[(j * S + i) * 4 + 3] = Math.max(0, Math.min(255, a * 255));
      }
      x.putImageData(img, 0, 0);
      return;
    }
    case 'splat':
      x.beginPath(); x.arc(c, c, 26, 0, Math.PI * 2); x.fill();
      for (let k = 0; k < 26; k++) {
        const a = rnd() * Math.PI * 2, r = 20 + rnd() * 40, s = 1.5 + rnd() * (r < 35 ? 9 : 5);
        x.beginPath(); x.arc(c + Math.cos(a) * r, c + Math.sin(a) * r, s, 0, Math.PI * 2); x.fill();
        if (r < 40) { x.lineWidth = s * 1.2; x.beginPath(); x.moveTo(c, c); x.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); x.stroke(); }
      }
      return;
    case 'leaf':
      x.beginPath(); x.moveTo(c, 6);
      x.bezierCurveTo(c + 44, 30, c + 40, 96, c, 122); x.bezierCurveTo(c - 40, 96, c - 44, 30, c, 6); x.fill();
      x.globalCompositeOperation = 'destination-out'; x.lineWidth = 2.5;
      x.beginPath(); x.moveTo(c, 14); x.lineTo(c, 116);
      for (let k = 0; k < 5; k++) { const y = 30 + k * 18; x.moveTo(c, y); x.lineTo(c + 26 - k * 3, y - 12); x.moveTo(c, y); x.lineTo(c - 26 + k * 3, y - 12); }
      x.stroke(); x.globalCompositeOperation = 'source-over';
      return;
    case 'grass':
      for (let k = 0; k < 9; k++) {
        const bx = 20 + rnd() * 88, h = 60 + rnd() * 60, bend = (rnd() - 0.5) * 40;
        x.beginPath(); x.moveTo(bx - 3, S); x.quadraticCurveTo(bx + bend * 0.4, S - h * 0.6, bx + bend, S - h); x.quadraticCurveTo(bx + bend * 0.4 + 2, S - h * 0.6, bx + 3, S); x.fill();
      }
      return;
    case 'star': {
      x.beginPath();
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 24 : 60; x.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); }
      x.fill();
      return;
    }
    case 'heart':
      x.beginPath(); x.moveTo(c, 112);
      x.bezierCurveTo(10, 70, 6, 20, c - 26, 22); x.bezierCurveTo(c - 12, 22, c, 34, c, 44);
      x.bezierCurveTo(c, 34, c + 12, 22, c + 26, 22); x.bezierCurveTo(S - 6, 20, S - 10, 70, c, 112); x.fill();
      return;
    case 'cloud': {
      const g = (cx: number, cy: number, r: number) => { const gr = x.createRadialGradient(cx, cy, 0, cx, cy, r); gr.addColorStop(0, 'rgba(0,0,0,0.8)'); gr.addColorStop(0.7, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill(); };
      for (let k = 0; k < 9; k++) g(26 + rnd() * 76, 44 + rnd() * 44, 18 + rnd() * 22);
      return;
    }
    case 'bristles':
      for (let k = 0; k < 70; k++) {
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 54;
        x.globalAlpha = 0.4 + rnd() * 0.6;
        x.beginPath(); x.arc(c + Math.cos(a) * r, c + Math.sin(a) * r, 2 + rnd() * 5, 0, Math.PI * 2); x.fill();
      }
      x.globalAlpha = 1;
      return;
    case 'snow':
      x.lineWidth = 6; x.lineCap = 'round';
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3, ex = c + Math.cos(a) * 56, ey = c + Math.sin(a) * 56;
        x.beginPath(); x.moveTo(c, c); x.lineTo(ex, ey);
        for (const t of [0.45, 0.72]) {
          const px = c + Math.cos(a) * 56 * t, py = c + Math.sin(a) * 56 * t;
          for (const s of [-1, 1]) { x.moveTo(px, py); x.lineTo(px + Math.cos(a + s * 0.8) * 16, py + Math.sin(a + s * 0.8) * 16); }
        }
        x.stroke();
      }
  }
}

/** Generated tip as ImageData (alpha = paint), engine TipImage and a data URL. Cached. */
export function generatedTip(id: string): { image: ImageData; tip: TipImage; url: string } | null {
  if (!TIP_NAMES.some((t) => t.id === id)) return null;
  let r = cache.get(id);
  if (r) return r;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const x = cv.getContext('2d', { willReadFrequently: true })!;
  draw(id as GeneratedTip, x);
  const image = x.getImageData(0, 0, S, S);
  const data = new Float32Array(S * S);
  for (let i = 0; i < data.length; i++) data[i] = image.data[i * 4 + 3] / 255;
  r = { image, tip: { w: S, h: S, data }, url: cv.toDataURL('image/png') };
  cache.set(id, r);
  return r;
}
