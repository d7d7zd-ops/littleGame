import * as THREE from 'three';

/** Small deterministic RNG for texture generation (render-side only). */
function mulberry(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface StoneMaps {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

/** Angular rune glyph drawn with straight strokes into a cell. */
export function drawRune(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, rnd: () => number): void {
  const pts: Array<[number, number]> = [];
  const grid = 3;
  for (let i = 0; i < 4 + Math.floor(rnd() * 3); i++) {
    pts.push([Math.floor(rnd() * grid) / (grid - 1) - 0.5, Math.floor(rnd() * grid) / (grid - 1) - 0.5]);
  }
  ctx.beginPath();
  ctx.moveTo(cx + pts[0]![0] * size, cy + pts[0]![1] * size);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(cx + pts[i]![0] * size, cy + pts[i]![1] * size);
  ctx.stroke();
  if (rnd() < 0.6) {
    ctx.beginPath();
    ctx.arc(cx, cy - size * 0.55, size * 0.1, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/**
 * Seamless flagstone texture: toroidal Voronoi cells with mortar grooves, per-stone tint,
 * speckle, hairline cracks and occasional carved runes (which glow faintly via emissiveMap).
 */
export function createStoneMaps(size = 512, seed = 1337): StoneMaps {
  let rnd = mulberry(seed);
  const cells = 7;
  const pts: Array<{ x: number; y: number; tint: number; hue: number }> = [];
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      pts.push({
        x: (i + 0.15 + rnd() * 0.7) / cells,
        y: (j + 0.15 + rnd() * 0.7) / cells,
        tint: 0.75 + rnd() * 0.45,
        hue: rnd(),
      });
    }
  }

  const col = document.createElement('canvas');
  col.width = col.height = size;
  const bump = document.createElement('canvas');
  bump.width = bump.height = size;
  const emi = document.createElement('canvas');
  emi.width = emi.height = size;
  const cctx = col.getContext('2d')!;
  const bctx = bump.getContext('2d')!;
  const ectx = emi.getContext('2d')!;
  const cimg = cctx.createImageData(size, size);
  const bimg = bctx.createImageData(size, size);

  // Value noise for speckle (tileable by wrapping the lattice).
  const N = 64;
  const lattice = new Float32Array(N * N);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rnd();
  const vnoise = (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const a = lattice[((yi % N) + N) % N * N + (((xi % N) + N) % N)]!;
    const b = lattice[((yi % N) + N) % N * N + ((((xi + 1) % N) + N) % N)]!;
    const c = lattice[((((yi + 1) % N) + N) % N) * N + (((xi % N) + N) % N)]!;
    const d = lattice[((((yi + 1) % N) + N) % N) * N + ((((xi + 1) % N) + N) % N)]!;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = px / size;
      const v = py / size;
      let d1 = 9;
      let d2 = 9;
      let best = 0;
      const ci = Math.floor(u * cells);
      const cj = Math.floor(v * cells);
      for (let oj = -1; oj <= 1; oj++) {
        for (let oi = -1; oi <= 1; oi++) {
          const ii = (ci + oi + cells) % cells;
          const jj = (cj + oj + cells) % cells;
          const p = pts[jj * cells + ii]!;
          // Toroidal offset.
          const qx = p.x + Math.floor((ci + oi) / cells);
          const qy = p.y + Math.floor((cj + oj) / cells);
          const dx = u - qx;
          const dy = v - qy;
          const dd = Math.sqrt(dx * dx + dy * dy);
          if (dd < d1) {
            d2 = d1;
            d1 = dd;
            best = jj * cells + ii;
          } else if (dd < d2) d2 = dd;
        }
      }
      const edge = (d2 - d1) * cells; // 0 at mortar line
      const groove = Math.min(1, Math.max(0, (edge - 0.04) / 0.1));
      const cell = pts[best]!;
      const n1 = vnoise(u * 32, v * 32);
      const n2 = vnoise(u * 128 + 7, v * 128 + 3);
      const n3 = vnoise(u * 8 + 11, v * 8 + 5);
      const shade = (0.55 + 0.25 * n1 + 0.15 * n2 + 0.2 * n3) * cell.tint;
      // Cold basalt with slight warm/cool variation per stone.
      let r = 0.24 * shade + cell.hue * 0.03;
      let g = 0.24 * shade + 0.01;
      let b = 0.27 * shade + (1 - cell.hue) * 0.03;
      // Bevelled stone edge highlight just inside the groove.
      const rim = groove > 0.99 ? Math.max(0, 1 - (edge - 0.14) / 0.08) * 0.12 : 0;
      r = r * groove + rim;
      g = g * groove + rim;
      b = b * groove + rim;
      // Mortar is near-black with a faint warm tone (lava glow seeps through).
      const m = 1 - groove;
      r += m * 0.05;
      g += m * 0.015;
      b += m * 0.01;
      const k = (py * size + px) * 4;
      cimg.data[k] = Math.min(255, r * 255);
      cimg.data[k + 1] = Math.min(255, g * 255);
      cimg.data[k + 2] = Math.min(255, b * 255);
      cimg.data[k + 3] = 255;
      const h = (0.35 + 0.5 * groove + 0.15 * n2 - 0.1 * (1 - n1)) * 255;
      bimg.data[k] = bimg.data[k + 1] = bimg.data[k + 2] = Math.max(0, Math.min(255, h));
      bimg.data[k + 3] = 255;
    }
  }
  cctx.putImageData(cimg, 0, 0);
  bctx.putImageData(bimg, 0, 0);

  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, size, size);

  // Hairline cracks (random walks), drawn wrapped.
  const crack = (ctx: CanvasRenderingContext2D, style: string, w: number) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    for (let c = 0; c < 14; c++) {
      let x = rnd() * size;
      let y = rnd() * size;
      let a = rnd() * Math.PI * 2;
      const steps = 6 + Math.floor(rnd() * 10);
      for (let s = 0; s < steps; s++) {
        a += (rnd() - 0.5) * 1.1;
        const nx = x + Math.cos(a) * size * 0.02;
        const ny = y + Math.sin(a) * size * 0.02;
        for (const [ox, oy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]] as const) {
          ctx.beginPath();
          ctx.moveTo(x + ox, y + oy);
          ctx.lineTo(nx + ox, ny + oy);
          ctx.stroke();
        }
        x = nx;
        y = ny;
      }
    }
  };
  // Draw cracks into colour, then replay the same random walk into bump.
  const crackSeed = Math.floor(rnd() * 1e9);
  const rndMain = rnd;
  rnd = mulberry(crackSeed);
  crack(cctx, 'rgba(8,4,4,0.85)', 1.4);
  rnd = mulberry(crackSeed);
  crack(bctx, 'rgba(0,0,0,0.9)', 1.6);
  rnd = rndMain;

  // Carved runes in some stones: dark groove in colour, low height in bump, ember glow in emissive.
  for (const p of pts) {
    if (rnd() > 0.04) continue;
    const cx = p.x * size;
    const cy = p.y * size;
    const s = (size / cells) * 0.62;
    const glyphSeed = Math.floor(rnd() * 1e9);
    const draw = (ctx: CanvasRenderingContext2D, style: string, w: number, blur = 0) => {
      ctx.save();
      ctx.strokeStyle = style;
      ctx.lineWidth = w;
      ctx.lineJoin = 'miter';
      ctx.shadowBlur = blur;
      ctx.shadowColor = style;
      drawRune(ctx, cx, cy, s, mulberry(glyphSeed));
      ctx.restore();
    };
    draw(cctx, 'rgba(20,8,4,0.95)', 6);
    draw(bctx, 'rgba(0,0,0,1)', 6);
    draw(ectx, 'rgba(255,120,40,1)', 3.4, 12);
  }

  const mk = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = true;
    return t;
  };
  return { map: mk(col, true), bumpMap: mk(bump, false), emissiveMap: mk(emi, true) };
}

/** Horizontal strip of glowing runes (alpha map) for ring edge bands. Tiles along U. */
export function createRuneStrip(width = 1024, height = 64, seed = 99): THREE.CanvasTexture {
  const rnd = mulberry(seed);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#fff';
  ctx.shadowColor = '#fff';
  // Border lines.
  ctx.lineWidth = 3;
  ctx.shadowBlur = 6;
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.lineTo(width, 8);
  ctx.moveTo(0, height - 8);
  ctx.lineTo(width, height - 8);
  ctx.stroke();
  // Glyphs.
  const n = 24;
  ctx.lineWidth = 3.2;
  for (let i = 0; i < n; i++) {
    const cx = (i + 0.5) * (width / n);
    if (i % 4 === 3) {
      ctx.beginPath();
      ctx.moveTo(cx - 8, height / 2);
      ctx.lineTo(cx, height / 2 - 9);
      ctx.lineTo(cx + 8, height / 2);
      ctx.lineTo(cx, height / 2 + 9);
      ctx.closePath();
      ctx.stroke();
      continue;
    }
    drawRune(ctx, cx, height / 2, 26, rnd);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Magic circle sigil drawn white on black (use as alphaMap, tint via material colour). */
export function createSigilTexture(size = 256, seed = 5): THREE.CanvasTexture {
  const rnd = mulberry(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  const h = size / 2;
  ctx.strokeStyle = '#fff';
  ctx.shadowColor = '#fff';
  ctx.shadowBlur = 4;
  const circle = (r: number, w: number) => {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(h, h, r, 0, Math.PI * 2);
    ctx.stroke();
  };
  circle(h * 0.94, 5);
  circle(h * 0.8, 2);
  circle(h * 0.42, 2.5);
  // Rune ring between 0.8 and 0.94.
  const n = 16;
  ctx.lineWidth = 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ctx.save();
    ctx.translate(h + Math.cos(a) * h * 0.87, h + Math.sin(a) * h * 0.87);
    ctx.rotate(a + Math.PI / 2);
    drawRune(ctx, 0, 0, h * 0.09, rnd);
    ctx.restore();
  }
  // Interlocked triangles.
  ctx.lineWidth = 2.5;
  for (const off of [0, Math.PI]) {
    ctx.beginPath();
    for (let i = 0; i <= 3; i++) {
      const a = off - Math.PI / 2 + (i / 3) * Math.PI * 2;
      const x = h + Math.cos(a) * h * 0.8;
      const y = h + Math.sin(a) * h * 0.8;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  return t;
}

/** Soft radial glow (white centre → transparent) for sprites. */
export function createGlowTexture(size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}
