// CPU implementation of the liquid paint model. Used by the Canvas2D backend (no WebGPU) and for
// rendering brush preview thumbnails. Works on 64px tiles allocated lazily, so memory scales with
// the painted area rather than the document size.
import { clamp, type RGB } from '../core/color';
import type { Rect } from '../core/geom';
import { applyWet, footprint, granNoise, LIN8, linearMix, spectralMix, toSrgb8, wobbleNoise, type MixFn, type TipImage } from './paintModel';
import type { Dab, StrokeParams } from './types';

const T = 64;

interface Tile {
  tx: number; ty: number; x: number; y: number; w: number; h: number;
  base: ImageData; // pixels before the stroke
  P: Float32Array; // premultiplied linear pigment rgb + mass
  W: Float32Array; // water
  dirty: boolean;
  /** Last time a dab touched this tile (ms) - flow is focused on fresh paint while the pen is down. */
  hot: number;
  /** Cached position-only noise: [wobble, granulation] per pixel (watery brushes only). */
  noise: Float32Array | null;
}

/** Flow gets at most this many ms per frame on the CPU, so drawing never stalls. */
const FLOW_BUDGET_MS = 7;

interface Reservoir { c: RGB; a: number; init: boolean }

export class CpuWetPainter {
  private tiles = new Map<number, Tile>();
  private prm!: StrokeParams;
  private res: Reservoir[] = [];
  private mask: Uint8Array | null = null;
  private mix: MixFn = spectralMix;
  private tip: TipImage | null = null;
  bbox: Rect | null = null;
  active = false;
  lifted = false;
  private settleLeft = 0;
  private ctx: CanvasRenderingContext2D;

  constructor(public target: HTMLCanvasElement) {
    this.ctx = target.getContext('2d', { willReadFrequently: true })!;
  }

  setTarget(c: HTMLCanvasElement) { this.target = c; this.ctx = c.getContext('2d', { willReadFrequently: true })!; }
  setTip(t: TipImage | null) { this.tip = t; }

  begin(prm: StrokeParams, mask: Uint8Array | null): void {
    this.prm = prm;
    this.mask = mask;
    this.mix = prm.spectral ? spectralMix : linearMix;
    this.tiles.clear();
    this.res = [];
    this.bbox = null;
    this.active = true;
    this.lifted = false;
    this.watery = prm.mode === 'paint' && prm.wetness * prm.transparency > 0.05;
    this.flowCursor = 0;
  }
  private watery = false;
  private flowCursor = 0;

  private key(tx: number, ty: number) { return ty * 100000 + tx; }

  private tile(tx: number, ty: number): Tile | null {
    const W = this.target.width, H = this.target.height;
    if (tx < 0 || ty < 0 || tx * T >= W || ty * T >= H) return null;
    const k = this.key(tx, ty);
    let t = this.tiles.get(k);
    if (!t) {
      const x = tx * T, y = ty * T, w = Math.min(T, W - x), h = Math.min(T, H - y);
      t = { tx, ty, x, y, w, h, base: this.ctx.getImageData(x, y, w, h), P: new Float32Array(w * h * 4), W: new Float32Array(w * h), dirty: false, hot: 0, noise: null };
      if (this.watery) {
        const n = new Float32Array(w * h * 2);
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const o = (j * w + i) * 2; n[o] = wobbleNoise(x + i + 0.5, y + j + 0.5); n[o + 1] = granNoise(x + i, y + j); }
        t.noise = n;
      }
      this.tiles.set(k, t);
      this.bbox = this.bbox
        ? (() => { const b = this.bbox!; const x0 = Math.min(b.x, x), y0 = Math.min(b.y, y); return { x: x0, y: y0, w: Math.max(b.x + b.w, x + w) - x0, h: Math.max(b.y + b.h, y + h) - y0 }; })()
        : { x, y, w, h };
    }
    return t;
  }

  /** Visible colour (linear, straight) + alpha at a pixel including wet paint. */
  private sample(px: number, py: number): [number, number, number, number] {
    if (px < 0 || py < 0 || px >= this.target.width || py >= this.target.height) return [0, 0, 0, 0];
    // reading through a tile (created on demand) is far faster than many 1-pixel getImageData calls
    const t = this.tile(Math.floor(px / T), Math.floor(py / T));
    if (!t) return [0, 0, 0, 0];
    const i = (py - t.y) * t.w + (px - t.x);
    const b = t.base.data;
    const ba = b[i * 4 + 3] / 255;
    const m = t.P[i * 4 + 3];
    if (m < 1e-4) return [LIN8[b[i * 4]], LIN8[b[i * 4 + 1]], LIN8[b[i * 4 + 2]], ba];
    return applyWet(LIN8[b[i * 4]], LIN8[b[i * 4 + 1]], LIN8[b[i * 4 + 2]], ba, t.P[i * 4], t.P[i * 4 + 1], t.P[i * 4 + 2], m,
      { ...this.prm, mode: 'paint' }, linearMix, 1, 1);
  }

  addDabs(dabs: Dab[]): void {
    for (const d of dabs) this.dab(d);
  }

  private dab(d: Dab): void {
    const prm = this.prm;
    // ---- reservoir: pick up canvas colour, refill toward loaded colour
    let r = this.res[d.strand];
    if (!r) r = this.res[d.strand] = { c: [...d.color] as RGB, a: 1, init: false };
    const needSample = prm.mode === 'smudge' || prm.mode === 'blend' || (prm.mode === 'paint' && prm.pickup > 0);
    let S: [number, number, number, number] = [0, 0, 0, 0];
    if (needSample) {
      let sr = 0, sg = 0, sb = 0, sa = 0, n = 0;
      const rr = d.r * 0.6;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const px = Math.round(d.x + (i / 2) * rr), py = Math.round(d.y + (j / 2) * rr);
        const s = this.sample(px, py);
        sr += s[0] * s[3]; sg += s[1] * s[3]; sb += s[2] * s[3]; sa += s[3]; n++;
      }
      S = sa > 1e-4 ? [sr / sa, sg / sa, sb / sa, sa / n] : [0, 0, 0, 0];
    }
    let depColor: RGB, target: number;
    if (prm.mode === 'paint') {
      r.c = this.mix(r.c, d.color, r.init ? prm.load : 1);
      r.init = true;
      if (S[3] > 0) r.c = this.mix(r.c, [S[0], S[1], S[2]], prm.pickup * S[3] * 0.6);
      depColor = r.c; target = 1;
    } else if (prm.mode === 'smudge' || prm.mode === 'blend') {
      if (!r.init || d.first) { r.c = [S[0], S[1], S[2]]; r.a = S[3]; r.init = true; }
      else {
        const k = prm.mode === 'blend' ? 0.5 : 1 - prm.pickup * 0.92;
        if (S[3] > 0) r.c = linearMix(r.c, [S[0], S[1], S[2]], k * (S[3] / Math.max(S[3], r.a, 1e-3)));
        r.a = r.a + (S[3] - r.a) * k;
      }
      depColor = r.c; target = r.a;
      if (target < 0.01) return;
    } else { depColor = [0, 0, 0]; target = 1; }

    // ---- deposit
    const ext = d.r * (prm.tip === 1 || prm.tip === 4 ? 1.5 : 1) + 1;
    const x0 = Math.floor(d.x - ext), y0 = Math.floor(d.y - ext), x1 = Math.ceil(d.x + ext), y1 = Math.ceil(d.y + ext);
    const wet = prm.wetness;
    const maskW = this.target.width;
    const now = performance.now();
    for (let ty = Math.floor(y0 / T); ty <= Math.floor(y1 / T); ty++) {
      for (let tx = Math.floor(x0 / T); tx <= Math.floor(x1 / T); tx++) {
        const t = this.tile(tx, ty);
        if (!t) continue;
        const ax = Math.max(x0, t.x), ay = Math.max(y0, t.y), bx = Math.min(x1, t.x + t.w - 1), by = Math.min(y1, t.y + t.h - 1);
        t.hot = now;
        const nz = t.noise;
        for (let y = ay; y <= by; y++) {
          for (let x = ax; x <= bx; x++) {
            let f = footprint(x + 0.5, y + 0.5, d, prm, this.tip, nz ? nz[((y - t.y) * t.w + (x - t.x)) * 2] : undefined);
            if (f <= 0.001) continue;
            if (this.mask) f *= this.mask[y * maskW + x] / 255;
            if (f <= 0.001) continue;
            const i = (y - t.y) * t.w + (x - t.x);
            const P = t.P, o = i * 4;
            P[o] += (depColor[0] * target - P[o]) * f;
            P[o + 1] += (depColor[1] * target - P[o + 1]) * f;
            P[o + 2] += (depColor[2] * target - P[o + 2]) * f;
            P[o + 3] += (target - P[o + 3]) * f;
            t.W[i] += (wet - t.W[i]) * f;
          }
        }
        t.dirty = true;
      }
    }
  }

  private flow(dtMs: number): void {
    const prm = this.prm;
    if (prm.wetness <= 0.01 || prm.mode !== 'paint') return;
    const diff = Math.pow(1 - prm.viscosity, 2) * 0.22;
    const edge = prm.wetEdge * 0.9;
    const evap = this.lifted ? dtMs / Math.max(16, this.settleLeft + dtMs) : 0.002;
    const start = performance.now();
    const tiles = [...this.tiles.values()];
    if (!tiles.length) return;
    // While painting, fresh paint (touched in the last ~0.6 s) gets flow every frame; older wet tiles are
    // visited round-robin within the time budget so long strokes don't slow the pen down.
    const fresh = this.lifted ? [] : tiles.filter((t) => start - t.hot < 600);
    const order = fresh.length ? [...fresh, ...tiles.filter((t) => start - t.hot >= 600)] : tiles;
    const n = order.length;
    for (let k = 0; k < n; k++) {
      const isFresh = k < fresh.length;
      const t = isFresh ? order[k] : order[fresh.length + ((this.flowCursor + k - fresh.length) % Math.max(1, n - fresh.length))];
      if (!isFresh && performance.now() - start > FLOW_BUDGET_MS) { this.flowCursor += k - fresh.length; break; }
      if (!isFresh && k === n - 1) this.flowCursor = 0;
      this.flowTile(t, diff, edge, evap);
    }
  }

  /** One relaxation pass over a tile. Allocation-free; neighbours across tile edges via neighbour tiles. */
  private flowTile(t: Tile, diff: number, edge: number, evap: number): void {
    const { P, W, w: tw, h: th } = t;
    let any = false;
    for (let i = 0; i < W.length; i++) if (W[i] > 0.02) { any = true; break; }
    if (!any) return;
    t.dirty = true;
    const L = this.tiles.get(this.key(t.tx - 1, t.ty)), R = this.tiles.get(this.key(t.tx + 1, t.ty));
    const U = this.tiles.get(this.key(t.tx, t.ty - 1)), D = this.tiles.get(this.key(t.tx, t.ty + 1));
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        const i = y * tw + x;
        const w = W[i];
        if (w <= 0.02) continue;
        for (let d = 0; d < 4; d++) {
          let nt: Tile | undefined = t, j: number;
          if (d === 0) { if (x + 1 < tw) j = i + 1; else { nt = R; j = nt ? y * nt.w : 0; } }
          else if (d === 1) { if (x > 0) j = i - 1; else { nt = L; j = nt ? y * nt.w + nt.w - 1 : 0; } }
          else if (d === 2) { if (y + 1 < th) j = i + tw; else { nt = D; j = x; } }
          else { if (y > 0) j = i - tw; else { nt = U; j = nt ? (nt.h - 1) * nt.w + x : 0; } }
          if (!nt) continue;
          const NW = nt.W, NP = nt.P;
          const wn = NW[j];
          const o = i * 4, q = j * 4;
          if (wn > 0.02) {
            const kk = diff * (w < wn ? w : wn) * 0.5;
            let e = edge * (w - wn); // pigment drifts toward the drier (edge) cell
            if (e > 0.2) e = 0.2; else if (e < -0.2) e = -0.2;
            for (let c = 0; c < 4; c++) {
              let fl = kk * (NP[q + c] - P[o + c]);
              fl -= e > 0 ? e * P[o + c] : e * NP[q + c];
              P[o + c] += fl; NP[q + c] -= fl;
            }
            const wf = 0.12 * (wn - w);
            W[i] += wf; NW[j] -= wf;
          } else if (w > 0.55 && diff > 0.05) {
            // bleed: very wet runny paint creeps into dry neighbours
            const spread = (w - 0.55) * diff * 0.35;
            NW[j] += spread; W[i] -= spread;
            for (let c = 0; c < 4; c++) { const fl = P[o + c] * spread * 0.8; NP[q + c] += fl; P[o + c] -= fl; }
            nt.dirty = true;
          }
        }
        const nw = W[i] - evap * (W[i] > 0.05 ? W[i] : 0.05);
        W[i] = nw > 0 ? nw : 0;
      }
    }
  }

  private massAt(gx: number, gy: number, hint?: Tile): number {
    if (hint && gx >= hint.x && gy >= hint.y && gx < hint.x + hint.w && gy < hint.y + hint.h) return hint.P[((gy - hint.y) * hint.w + (gx - hint.x)) * 4 + 3];
    const t = this.tiles.get(this.key(Math.floor(gx / T), Math.floor(gy / T)));
    if (!t) return 0;
    return t.P[((gy - t.y) * t.w + (gx - t.x)) * 4 + 3];
  }

  /** Wet-edge darkening: pigment is denser just inside the boundary of a wet stroke. */
  private edgeBoost(gx: number, gy: number, m: number, t: Tile): number {
    const e = this.prm.wetEdge;
    if (e <= 0 || this.prm.mode !== 'paint') return 1;
    const R = 5, D = 3;
    const avg = (this.massAt(gx - R, gy, t) + this.massAt(gx + R, gy, t) + this.massAt(gx, gy - R, t) + this.massAt(gx, gy + R, t)
      + this.massAt(gx - D, gy - D, t) + this.massAt(gx + D, gy + D, t) + this.massAt(gx - D, gy + D, t) + this.massAt(gx + D, gy - D, t)) / 8;
    return 1 + e * clamp(((m - avg) / Math.max(m, 1e-3)) * 3) * 1.8;
  }

  /** Composite dirty tiles into the target canvas. Returns dirty rect. */
  private present(): Rect | null {
    let rect: Rect | null = null;
    const prm = this.prm;
    const gran = prm.mode === 'paint' ? prm.transparency * prm.wetness : 0;
    for (const t of this.tiles.values()) {
      if (!t.dirty) continue;
      t.dirty = false;
      const out = new ImageData(t.w, t.h);
      const b = t.base.data, o = out.data, P = t.P;
      for (let i = 0; i < t.w * t.h; i++) {
        const m = P[i * 4 + 3];
        if (m < 1e-4) { o[i * 4] = b[i * 4]; o[i * 4 + 1] = b[i * 4 + 1]; o[i * 4 + 2] = b[i * 4 + 2]; o[i * 4 + 3] = b[i * 4 + 3]; continue; }
        let shade = 1;
        const x = i % t.w, y = (i / t.w) | 0;
        if (prm.impasto > 0) {
          // relief from the pigment "height" (central differences over 2px)
          const mAt = (dx: number, dy: number) => { const xx = x + dx, yy = y + dy; return xx >= 0 && yy >= 0 && xx < t.w && yy < t.h ? P[(yy * t.w + xx) * 4 + 3] : m; };
          const gx = (mAt(-2, 0) - mAt(2, 0)) * 2.2, gy = (mAt(0, -2) - mAt(0, 2)) * 2.2;
          shade = 1 + clamp((gx * -0.6 + gy * -0.7) * prm.impasto, -0.3, 0.3);
        }
        const r = applyWet(LIN8[b[i * 4]], LIN8[b[i * 4 + 1]], LIN8[b[i * 4 + 2]], b[i * 4 + 3] / 255,
          P[i * 4], P[i * 4 + 1], P[i * 4 + 2], m, prm, this.mix, shade, 1, (gran > 0 && t.noise ? Math.max(0.35, 1 + t.noise[i * 2 + 1] * gran) : 1) * this.edgeBoost(t.x + x, t.y + y, m, t));
        o[i * 4] = toSrgb8(r[0]); o[i * 4 + 1] = toSrgb8(r[1]); o[i * 4 + 2] = toSrgb8(r[2]); o[i * 4 + 3] = Math.round(clamp(r[3]) * 255);
      }
      this.ctx.putImageData(out, t.x, t.y);
      const r: Rect = { x: t.x, y: t.y, w: t.w, h: t.h };
      rect = rect ? { x: Math.min(rect.x, r.x), y: Math.min(rect.y, r.y), w: Math.max(rect.x + rect.w, r.x + r.w) - Math.min(rect.x, r.x), h: Math.max(rect.y + rect.h, r.y + r.h) - Math.min(rect.y, r.y) } : r;
    }
    return rect;
  }

  /** Advance simulation. Returns dirty rect (or null). */
  tick(dtMs: number): Rect | null {
    if (!this.active) return null;
    this.flow(Math.min(50, dtMs));
    if (this.lifted) this.settleLeft -= dtMs;
    return this.present();
  }

  end(): void { this.lifted = true; this.settleLeft = this.prm.wetness > 0.01 && this.prm.mode === 'paint' ? this.prm.settle : 0; }

  get settled(): boolean { return this.lifted && this.settleLeft <= 0; }

  /** Finish: returns rect + pixels before the stroke, and resets. */
  commit(): { rect: Rect; before: ImageData } | null {
    this.present();
    this.active = false;
    const b = this.bbox;
    if (!b) return null;
    const before = new ImageData(b.w, b.h);
    const cur = this.ctx.getImageData(b.x, b.y, b.w, b.h);
    before.data.set(cur.data);
    for (const t of this.tiles.values()) {
      for (let y = 0; y < t.h; y++) {
        const src = t.base.data.subarray(y * t.w * 4, (y + 1) * t.w * 4);
        before.data.set(src, ((t.y - b.y + y) * b.w + (t.x - b.x)) * 4);
      }
    }
    this.tiles.clear();
    this.bbox = null;
    return { rect: b, before };
  }
}
