// Procedural, tileable knit micro-structure textures.
// Each texture is RGBA8: RGB = tangent-space normal, A = yarn height (used for cavity/AO + albedo shading).
// Built from real knit geometry (V-stitch legs, purl bumps, waffle cells, tuck pits, terry loops)
// so the cloth reads as *knitted*, not as a photo pasted onto a plane.

import type { KnitKind } from './fabrics-data';

const fract = (x: number) => x - Math.floor(x);

function hash2(x: number, y: number) {
  return fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123);
}

/** Periodic value noise on [0,1)² with integer frequency `f` (tileable). */
function pnoise(u: number, v: number, f: number) {
  const x = u * f, y = v * f;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const w = (a: number) => ((a % f) + f) % f;
  const a = hash2(w(ix), w(iy)), b = hash2(w(ix + 1), w(iy));
  const c = hash2(w(ix), w(iy + 1)), d = hash2(w(ix + 1), w(iy + 1));
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Rounded yarn cross-section of a tilted elliptical leg, with plied twist striations. */
function leg(lx: number, ly: number, cx: number, cy: number, ang: number, a: number, b: number) {
  const dx = lx - cx, dy = ly - cy;
  const c = Math.cos(ang), s = Math.sin(ang);
  const qx = c * dx + s * dy;   // across the yarn
  const qy = -s * dx + c * dy;  // along the yarn
  const d2 = (qx / a) ** 2 + (qy / b) ** 2;
  if (d2 >= 1) return 0;
  const h = Math.sqrt(1 - d2);
  const ply = 0.9 + 0.1 * Math.sin(qy * 26 + qx * 30); // twisted plies
  return h * ply;
}

/** Jersey V-stitch height at continuous stitch coords (X along wales, Y along courses). */
function jerseyAt(X: number, Y: number) {
  const ix = Math.floor(X), iy = Math.floor(Y);
  let best = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const lx = X - (ix + ox), ly = Y - (iy + oy);
      // Two legs of the V meeting at the bottom of the cell.
      best = Math.max(best, leg(lx, ly, 0.3, 0.47, -0.36, 0.25, 0.62));
      best = Math.max(best, leg(lx, ly, 0.7, 0.47, 0.36, 0.25, 0.62));
    }
  }
  return best;
}

/** Purl bump (horizontal "smile" loops) used in rib. */
function purlAt(X: number, Y: number) {
  const ly = fract(Y), lx = fract(X);
  const d = ((lx - 0.5) / 0.55) ** 2 + ((ly - 0.5) / 0.26) ** 2;
  return d < 1 ? Math.sqrt(1 - d) : 0;
}

type HeightFn = (u: number, v: number) => number;

const HEIGHTS: Record<KnitKind, { fn: HeightFn; strength: number; fuzz: number }> = {
  jersey: {
    fn: (u, v) => jerseyAt(u * 16, v * 20),
    strength: 5.5,
    fuzz: 0.08,
  },
  rib: {
    fn: (u, v) => {
      const X = u * 16, Y = v * 20;
      const col = ((Math.floor(X) % 4) + 4) % 4;
      const inRib = fract(X / 4) * 4; // 0..4 position inside a 2×2 repeat
      if (col < 2) {
        // Knit wales: raised, rounded envelope across the two wales.
        const env = Math.sin((inRib / 2) * Math.PI);
        return 0.35 + 0.35 * env + 0.3 * jerseyAt(X, Y);
      }
      // Purl wales: recessed channel with horizontal bumps.
      return 0.08 + 0.18 * purlAt(X, Y);
    },
    strength: 6,
    fuzz: 0.06,
  },
  waffle: {
    fn: (u, v) => {
      const X = u * 6, Y = v * 6;
      const lx = fract(X) - 0.5, ly = fract(Y) - 0.5;
      const d = Math.pow(Math.abs(lx) ** 4 + Math.abs(ly) ** 4, 0.25); // rounded square
      const ridge = smooth(0.2, 0.44, d);
      const micro = jerseyAt(u * 30, v * 36);
      return 0.78 * ridge + 0.22 * micro * (0.4 + 0.6 * ridge);
    },
    strength: 5,
    fuzz: 0.07,
  },
  pique: {
    fn: (u, v) => {
      const Y = v * 16;
      const row = Math.floor(Y);
      const X = u * 12 + (row % 2 ? 0.5 : 0);
      const lx = fract(X) - 0.5, ly = fract(Y) - 0.5;
      const d = Math.sqrt((lx / 0.5) ** 2 + (ly / 0.5) ** 2);
      const wall = smooth(0.3, 0.92, d);
      const micro = jerseyAt(u * 24, v * 32);
      return 0.65 * wall + 0.35 * micro;
    },
    strength: 6,
    fuzz: 0.07,
  },
  terry: {
    fn: (u, v) => {
      // Dense, irregular yarn loops (the cosy back of French terry).
      const N = 30;
      const X = u * N, Y = v * N;
      const ix = Math.floor(X), iy = Math.floor(Y);
      let best = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const cx = ix + ox, cy = iy + oy;
          const wx = ((cx % N) + N) % N, wy = ((cy % N) + N) % N;
          const r1 = hash2(wx, wy), r2 = hash2(wx + 17, wy + 3), r3 = hash2(wx + 5, wy + 29);
          const px = cx + 0.5 + (r1 - 0.5) * 0.7, py = cy + 0.5 + (r2 - 0.5) * 0.7;
          const dx = X - px, dy = Y - py;
          const ca = Math.cos(r3 * 6.28), sa = Math.sin(r3 * 6.28);
          const ex = ca * dx + sa * dy, ey = -sa * dx + ca * dy;
          const r = Math.sqrt(ex * ex * (0.7 + r2 * 0.6) + ey * ey * 1.4);
          const R = 0.34 + r3 * 0.12;
          const ring = Math.exp(-(((r - R) / 0.12) ** 2));
          const arc = 0.45 + 0.55 * Math.sin(Math.atan2(dy, dx) + r3 * 6.28);
          best = Math.max(best, ring * arc * (0.7 + 0.3 * r1));
        }
      }
      return best;
    },
    strength: 3.5,
    fuzz: 0.22,
  },
};

export function generateKnitTexture(kind: KnitKind, size = 512): Uint8Array<ArrayBuffer> {
  const S = size;
  const { fn, strength, fuzz } = HEIGHTS[kind];
  const H = new Float32Array(S * S);
  let min = Infinity, max = -Infinity;

  for (let y = 0; y < S; y++) {
    const v = (y + 0.5) / S;
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S;
      let h = fn(u, v);
      // Fibre fuzz / hairiness.
      h += fuzz * (pnoise(u, v, 128) - 0.5) + fuzz * 0.6 * (pnoise(u, v, 256) - 0.5);
      H[y * S + x] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }

  const range = max - min || 1;
  for (let i = 0; i < H.length; i++) H[i] = (H[i] - min) / range;

  const out = new Uint8Array(S * S * 4);
  const at = (x: number, y: number) => H[((y + S) % S) * S + ((x + S) % S)];
  // Slope scale independent of resolution.
  const k = strength * (S / 512);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // Sobel for smoother gradients.
      const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
      const l = at(x - 1, y), r = at(x + 1, y);
      const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
      const dx = (tr + 2 * r + br - tl - 2 * l - bl) / 8;
      const dy = (bl + 2 * b + br - tl - 2 * t - tr) / 8;
      let nx = -dx * k, ny = -dy * k, nz = 1;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= inv; ny *= inv; nz *= inv;
      const i = (y * S + x) * 4;
      out[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[i + 3] = Math.round(H[y * S + x] * 255);
    }
  }
  return out;
}
