// More effects: artistic looks, colour grading, blurs and distortions.
import type { FilterDef } from './filters';
import { app } from '../app/app';
import { blurImage, grainImage, kuwaharaImage, sobelField } from '../wasm/wasm';
import { hexToRgb, mixOklab, type RGB } from '../core/color';

const clone = (img: ImageData) => new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
const lum = (d: Uint8ClampedArray, i: number) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;

/** Bilinear sample with edge clamp into out[o..o+3]. */
function sample(img: ImageData, x: number, y: number, out: Uint8ClampedArray, o: number): void {
  const W = img.width, H = img.height, d = img.data;
  x = Math.max(0, Math.min(W - 1.001, x)); y = Math.max(0, Math.min(H - 1.001, y));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
  const i00 = (y0 * W + x0) * 4, i10 = i00 + 4, i01 = i00 + W * 4, i11 = i01 + 4;
  for (let c = 0; c < 4; c++) {
    const a = d[i00 + c] + (d[i10 + c] - d[i00 + c]) * fx;
    const b = d[i01 + c] + (d[i11 + c] - d[i01 + c]) * fx;
    out[o + c] = a + (b - a) * fy;
  }
}

function warp(img: ImageData, map: (x: number, y: number) => [number, number]): ImageData {
  const o = new ImageData(img.width, img.height);
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const [sx, sy] = map(x, y);
    sample(img, sx, sy, o.data, (y * img.width + x) * 4);
  }
  return o;
}

const PALETTES: Record<string, string[]> = {
  current: [],
  sunset: ['#1a1033', '#6b2a6b', '#d9485f', '#f9a35b', '#fff1c1'],
  ocean: ['#02111f', '#05396b', '#1c7c9c', '#5cdb95', '#edf5e1'],
  forest: ['#0b1d0e', '#2d4a22', '#6b8f3a', '#c9d98a', '#f4f1de'],
  noir: ['#000000', '#3a3a3a', '#bdbdbd', '#ffffff'],
  neon: ['#0d0221', '#541388', '#f706cf', '#2de2e6', '#f9f871'],
};
const PALETTE_KEYS = Object.keys(PALETTES);

export const MORE_FILTERS: FilterDef[] = [
  // ---------------------------------------------------------------- artistic
  {
    id: 'sketch', group: 'Artistic', name: 'Pencil sketch', icon: 'brush', desc: 'Turns the image into a pencil drawing (colour or graphite).',
    params: [
      { key: 'detail', label: 'Line softness', tip: 'Bigger = broader, softer shading.', min: 1, max: 30, step: 1, value: 8, unit: 'px' },
      { key: 'color', label: 'Colour amount', tip: '0% = graphite, higher = coloured pencil.', min: 0, max: 1, step: 0.01, value: 0, percent: true },
      { key: 'dark', label: 'Darkness', tip: 'Strength of the pencil lines.', min: 0.5, max: 3, step: 0.05, value: 1.3 },
    ],
    apply(img, p) {
      const inv = clone(img), d = inv.data;
      for (let i = 0; i < d.length; i += 4) { const l = 255 - lum(img.data, i); d[i] = d[i + 1] = d[i + 2] = l; }
      blurImage(inv, p.detail as number);
      const o = clone(img), od = o.data, k = p.color as number, dark = p.dark as number;
      for (let i = 0; i < od.length; i += 4) {
        const g = lum(img.data, i), b = inv.data[i];
        let s = b >= 255 ? 255 : Math.min(255, (g * 255) / (255 - b));
        s = 255 - Math.min(255, (255 - s) * dark);
        for (let c = 0; c < 3; c++) od[i + c] = s * (1 - k) + (s / 255) * img.data[i + c] * k * 1.1;
      }
      return o;
    },
  },
  {
    id: 'cartoon', group: 'Artistic', name: 'Cartoon / cel shade', icon: 'palette', desc: 'Flat colour bands with ink outlines, like a comic or animation still.',
    params: [
      { key: 'levels', label: 'Colour levels', tip: 'Fewer = flatter, bolder colour.', min: 2, max: 10, step: 1, value: 5 },
      { key: 'smooth', label: 'Smoothing', tip: 'Removes small details before flattening.', min: 1, max: 8, step: 1, value: 3, unit: 'px' },
      { key: 'edges', label: 'Outline strength', tip: 'How many edges become ink lines.', min: 0, max: 1, step: 0.01, value: 0.6, percent: true },
    ],
    apply(img, p) {
      const k = kuwaharaImage(img, p.smooth as number);
      const lv = (p.levels as number) - 1, d = k.data;
      for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.round((d[i + c] / 255) * lv) / lv * 255;
      const e = p.edges as number;
      if (e > 0) {
        const g = sobelField(k), th = 0.55 - e * 0.45;
        for (let i = 0, j = 0; i < d.length; i += 4, j += 2) {
          const m = Math.hypot(g[j], g[j + 1]);
          if (m > th) { const f = Math.min(1, (m - th) * 4); for (let c = 0; c < 3; c++) d[i + c] *= 1 - f * 0.9; }
        }
      }
      return k;
    },
  },
  {
    id: 'crystallize', group: 'Artistic', name: 'Crystallize / stained glass', icon: 'polygon', desc: 'Breaks the picture into irregular coloured cells. Turn on outlines for stained glass.',
    params: [
      { key: 'size', label: 'Cell size', tip: 'Size of each cell.', min: 6, max: 120, step: 1, value: 28, unit: 'px' },
      { key: 'border', label: 'Lead lines', tip: 'Dark outline width between cells (0 = none).', min: 0, max: 8, step: 0.5, value: 0, unit: 'px' },
    ],
    apply(img, p) {
      const W = img.width, H = img.height, s = p.size as number, bw = p.border as number;
      const gw = Math.ceil(W / s) + 1, gh = Math.ceil(H / s) + 1;
      let seed = 3;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const px = new Float32Array(gw * gh), py = new Float32Array(gw * gh), col = new Uint8ClampedArray(gw * gh * 4);
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
        const k = j * gw + i;
        px[k] = (i + rnd()) * s; py[k] = (j + rnd()) * s;
        const sx = Math.min(W - 1, px[k] | 0), sy = Math.min(H - 1, py[k] | 0), si = (sy * W + sx) * 4;
        for (let c = 0; c < 4; c++) col[k * 4 + c] = img.data[si + c];
      }
      const o = new ImageData(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const ci = Math.floor(x / s), cj = Math.floor(y / s);
        let b1 = 1e9, b2 = 1e9, bk = 0, bk2 = -1;
        for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
          if (i < 0 || j < 0 || i >= gw || j >= gh) continue;
          const k = j * gw + i, dd = (px[k] - x) ** 2 + (py[k] - y) ** 2;
          if (dd < b1) { b2 = b1; bk2 = bk; b1 = dd; bk = k; } else if (dd < b2) { b2 = dd; bk2 = k; }
        }
        const oi = (y * W + x) * 4;
        // true distance to the border between the two nearest cells
        const sep = bk2 >= 0 ? Math.hypot(px[bk] - px[bk2], py[bk] - py[bk2]) : 1;
        const edge = bw > 0 && bk2 >= 0 && (b2 - b1) / (2 * Math.max(sep, 1e-3)) < bw / 2;
        for (let c = 0; c < 3; c++) o.data[oi + c] = edge ? 25 : col[bk * 4 + c];
        o.data[oi + 3] = img.data[oi + 3];
      }
      return o;
    },
  },
  {
    id: 'neon', group: 'Artistic', name: 'Neon edges', icon: 'sparkles', desc: 'Glowing coloured outlines on black - synthwave and sci-fi looks.',
    params: [
      { key: 'strength', label: 'Edge strength', tip: 'How bright the edges are.', min: 0.5, max: 6, step: 0.1, value: 2.5 },
      { key: 'glow', label: 'Glow', tip: 'Soft light around the lines.', min: 0, max: 40, step: 1, value: 10, unit: 'px' },
    ],
    bool: [{ key: 'keep', label: 'Keep picture underneath', tip: 'Glow over a darkened version of the picture instead of pure black.', value: false }],
    apply(img, p) {
      const g = sobelField(img), o = clone(img), d = o.data, s = p.strength as number, keep = !!p.keep;
      for (let i = 0, j = 0; i < d.length; i += 4, j += 2) {
        const m = Math.min(1, Math.hypot(g[j], g[j + 1]) * s);
        const mx = Math.max(img.data[i], img.data[i + 1], img.data[i + 2], 1);
        for (let c = 0; c < 3; c++) {
          const neon = (img.data[i + c] / mx) * 255 * m;
          d[i + c] = keep ? img.data[i + c] * 0.25 + neon : neon;
        }
      }
      if ((p.glow as number) > 0) {
        const b = clone(o); blurImage(b, p.glow as number);
        for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, d[i + c] + b.data[i + c] * 1.2);
      }
      return o;
    },
  },
  // ---------------------------------------------------------------- colour
  {
    id: 'gradientmap', group: 'Colour', name: 'Gradient map / duotone', icon: 'gradient', desc: 'Recolours the picture by brightness: darks get the first colour, lights the last. Great for moody colour grading.',
    choices: [{ key: 'palette', label: 'Colours', tip: 'Which colours the brightness is mapped to.', value: 1, options: PALETTE_KEYS.map((k, i) => ({ value: i, label: k === 'current' ? 'Main → second colour' : k[0].toUpperCase() + k.slice(1) })) }],
    params: [
      { key: 'amount', label: 'Amount', tip: 'Blend with the original colours.', min: 0, max: 1, step: 0.01, value: 1, percent: true },
    ],
    apply(img, p) {
      const key = PALETTE_KEYS[p.palette as number] ?? 'current';
      const stops: RGB[] = key === 'current' ? [app.color, app.color2] : PALETTES[key].map((h) => hexToRgb(h)!);
      const lut = new Uint8ClampedArray(256 * 3);
      for (let v = 0; v < 256; v++) {
        const f = (v / 255) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(f));
        const c = mixOklab(stops[k], stops[k + 1], f - k);
        lut[v * 3] = c[0] * 255; lut[v * 3 + 1] = c[1] * 255; lut[v * 3 + 2] = c[2] * 255;
      }
      const o = clone(img), d = o.data, a = p.amount as number;
      for (let i = 0; i < d.length; i += 4) { const l = Math.round(lum(img.data, i)) * 3; for (let c = 0; c < 3; c++) d[i + c] = img.data[i + c] + (lut[l + c] - img.data[i + c]) * a; }
      return o;
    },
  },
  {
    id: 'oldphoto', group: 'Colour', name: 'Old photo', icon: 'image', desc: 'Faded sepia print with grain, soft vignette and lifted blacks.',
    params: [
      { key: 'age', label: 'Age', tip: 'How faded and brown it looks.', min: 0, max: 1, step: 0.01, value: 0.7, percent: true },
      { key: 'grain', label: 'Grain', tip: 'Film grain amount.', min: 0, max: 0.5, step: 0.01, value: 0.15, percent: true },
    ],
    apply(img, p) {
      const o = clone(img), d = o.data, W = o.width, H = o.height, a = p.age as number;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
        const sr = r * 0.393 + g * 0.769 + b * 0.189, sg = r * 0.349 + g * 0.686 + b * 0.168, sb = r * 0.272 + g * 0.534 + b * 0.131;
        const dx = x / W - 0.5, dy = y / H - 0.5, v = 1 - Math.min(1, (dx * dx + dy * dy) * 1.6) * 0.6 * a;
        const lift = 28 * a;
        d[i] = (lift + (r + (sr - r) * a) * (1 - lift / 255)) * v;
        d[i + 1] = (lift + (g + (sg - g) * a) * (1 - lift / 255)) * v;
        d[i + 2] = (lift * 0.8 + (b + (sb - b) * a) * (1 - lift / 255)) * v;
      }
      if ((p.grain as number) > 0) grainImage(o, p.grain as number, 1.3, true, 11);
      return o;
    },
  },
  // ---------------------------------------------------------------- blur
  {
    id: 'tiltshift', group: 'Blur', name: 'Tilt-shift (miniature)', icon: 'filter', desc: 'Sharp band in the middle, blurred top and bottom - makes scenes look like tiny models.',
    params: [
      { key: 'center', label: 'Focus position', tip: 'Height of the sharp band.', min: 0, max: 1, step: 0.01, value: 0.55, percent: true },
      { key: 'band', label: 'Sharp band size', tip: 'How tall the sharp area is.', min: 0.02, max: 0.8, step: 0.01, value: 0.18, percent: true },
      { key: 'blur', label: 'Blur', tip: 'Strength of the out-of-focus blur.', min: 2, max: 40, step: 1, value: 14, unit: 'px' },
    ],
    apply(img, p) {
      const b = clone(img); blurImage(b, p.blur as number);
      const o = clone(img), d = o.data, W = o.width, H = o.height, c = p.center as number, band = p.band as number;
      for (let y = 0; y < H; y++) {
        const t = Math.min(1, Math.max(0, (Math.abs(y / H - c) - band / 2) / 0.25));
        const k = t * t * (3 - 2 * t);
        for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; for (let ch = 0; ch < 4; ch++) d[i + ch] = img.data[i + ch] + (b.data[i + ch] - img.data[i + ch]) * k; }
      }
      return o;
    },
  },
  {
    id: 'motionblur', group: 'Blur', name: 'Motion blur', icon: 'arrow', desc: 'Streaks things in one direction, as if moving fast.',
    params: [
      { key: 'length', label: 'Length', tip: 'How far things smear.', min: 2, max: 120, step: 1, value: 30, unit: 'px' },
      { key: 'angle', label: 'Direction', tip: 'Angle of the motion.', min: 0, max: 180, step: 1, value: 0, unit: '°' },
    ],
    apply(img, p) {
      const L = p.length as number, a = ((p.angle as number) * Math.PI) / 180, n = Math.max(3, Math.min(40, Math.round(L / 2)));
      const dx = Math.cos(a), dy = Math.sin(a), W = img.width, H = img.height;
      const o = new ImageData(W, H), acc = new Float32Array(4), tmp = new Uint8ClampedArray(4);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        acc.fill(0);
        for (let k = 0; k < n; k++) { const t = (k / (n - 1) - 0.5) * L; sample(img, x + dx * t, y + dy * t, tmp, 0); for (let c = 0; c < 4; c++) acc[c] += tmp[c]; }
        const i = (y * W + x) * 4; for (let c = 0; c < 4; c++) o.data[i + c] = acc[c] / n;
      }
      return o;
    },
  },
  {
    id: 'zoomblur', group: 'Blur', name: 'Zoom blur', icon: 'zoom', desc: 'Rushes outward from the centre - speed, impact, focus on the middle.',
    params: [{ key: 'amount', label: 'Strength', tip: 'How long the radial streaks are.', min: 0.01, max: 0.4, step: 0.01, value: 0.12, percent: true }],
    apply(img, p) {
      const W = img.width, H = img.height, cx = W / 2, cy = H / 2, s = p.amount as number, n = 16;
      const o = new ImageData(W, H), acc = new Float32Array(4), tmp = new Uint8ClampedArray(4);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        acc.fill(0);
        for (let k = 0; k < n; k++) { const f = 1 - (k / n) * s; sample(img, cx + (x - cx) * f, cy + (y - cy) * f, tmp, 0); for (let c = 0; c < 4; c++) acc[c] += tmp[c]; }
        const i = (y * W + x) * 4; for (let c = 0; c < 4; c++) o.data[i + c] = acc[c] / n;
      }
      return o;
    },
  },
  // ---------------------------------------------------------------- distort
  {
    id: 'wave', group: 'Distort', name: 'Waves / ripple', icon: 'stabilizer', desc: 'Wobbles the picture in waves - water reflections, heat haze, dreamy looks.',
    params: [
      { key: 'amp', label: 'Wave height', tip: 'How far pixels move.', min: 1, max: 60, step: 1, value: 8, unit: 'px' },
      { key: 'len', label: 'Wavelength', tip: 'Distance between waves.', min: 10, max: 400, step: 1, value: 80, unit: 'px' },
    ],
    bool: [{ key: 'both', label: 'Both directions', tip: 'Wave horizontally and vertically.', value: false }],
    apply(img, p) {
      const A = p.amp as number, L = p.len as number, both = !!p.both;
      return warp(img, (x, y) => [x + Math.sin((y / L) * Math.PI * 2) * A, both ? y + Math.sin((x / L) * Math.PI * 2) * A : y]);
    },
  },
  {
    id: 'swirl', group: 'Distort', name: 'Swirl / twirl', icon: 'rotate', desc: 'Twists the picture around its centre.',
    params: [
      { key: 'angle', label: 'Twist', tip: 'How far the centre is rotated.', min: -720, max: 720, step: 5, value: 180, unit: '°' },
      { key: 'radius', label: 'Radius', tip: 'Size of the twisted area.', min: 0.05, max: 1, step: 0.01, value: 0.45, percent: true },
    ],
    apply(img, p) {
      const W = img.width, H = img.height, cx = W / 2, cy = H / 2, R = (p.radius as number) * Math.min(W, H), ang = ((p.angle as number) * Math.PI) / 180;
      return warp(img, (x, y) => {
        const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
        if (r >= R) return [x, y];
        const t = 1 - r / R, a = ang * t * t, c = Math.cos(a), s = Math.sin(a);
        return [cx + dx * c - dy * s, cy + dx * s + dy * c];
      });
    },
  },
  {
    id: 'kaleido', group: 'Distort', name: 'Kaleidoscope', icon: 'symmetry', desc: 'Mirrors a slice of the picture around the centre into a mandala.',
    params: [
      { key: 'segments', label: 'Segments', tip: 'Number of mirrored slices.', min: 2, max: 24, step: 1, value: 8 },
      { key: 'rotate', label: 'Rotation', tip: 'Which slice of the picture is used.', min: 0, max: 360, step: 1, value: 0, unit: '°' },
    ],
    apply(img, p) {
      const W = img.width, H = img.height, cx = W / 2, cy = H / 2, n = p.segments as number, seg = (Math.PI * 2) / n, rot = ((p.rotate as number) * Math.PI) / 180;
      return warp(img, (x, y) => {
        const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
        let a = Math.atan2(dy, dx) - rot;
        a = ((a % seg) + seg) % seg;
        if (a > seg / 2) a = seg - a;
        a += rot;
        return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
      });
    },
  },
  {
    id: 'mirror', group: 'Distort', name: 'Mirror halves', icon: 'flip', desc: 'Copies one half onto the other - instant symmetrical faces, buildings and creatures.',
    params: [],
    choices: [{ key: 'mode', label: 'Copy', tip: 'Which half is kept and mirrored onto the other.', value: 0, options: [{ value: 0, label: 'Left onto right' }, { value: 1, label: 'Right onto left' }, { value: 2, label: 'Top onto bottom' }, { value: 3, label: 'Bottom onto top' }] }],
    apply(img, p) {
      const W = img.width, H = img.height, m = p.mode as number;
      return warp(img, (x, y) => {
        if (m === 0) return [x < W / 2 ? x : W - 1 - x, y];
        if (m === 1) return [x >= W / 2 ? x : W - 1 - x, y];
        if (m === 2) return [x, y < H / 2 ? y : H - 1 - y];
        return [x, y >= H / 2 ? y : H - 1 - y];
      });
    },
  },
];
