// Builds the particle figure: a signed-distance model of a human head, neck and shoulders,
// sampled onto its surface. Also builds the abstract "core" formation particles morph into.
import { mulberry32 } from '../../lib/quant';

const hyp = Math.hypot;
function ell(px: number, py: number, pz: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number) {
  const x = (px - cx) / rx, y = (py - cy) / ry, z = (pz - cz) / rz;
  const k0 = hyp(x, y, z), k1 = hyp(x / rx, y / ry, z / rz);
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
function cap(px: number, py: number, pz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number) {
  const pax = px - ax, pay = py - ay, paz = pz - az, bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
  return hyp(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}
function smin(a: number, b: number, k: number) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
function smax(a: number, b: number, k: number) { return -smin(-a, -b, k); }

/** Signed distance to the figure. y up, z toward the viewer, head height about 2 units. */
export function figure(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  let d = ell(x, y, z, 0, 0.34, -0.06, 0.73, 0.86, 0.86);                       // cranium
  d = smin(d, ell(x, y, z, 0, -0.26, 0.12, 0.57, 0.66, 0.66), 0.3);              // face mass
  d = smin(d, ell(x, y, z, 0, -0.76, 0.36, 0.25, 0.2, 0.24), 0.22);              // chin
  d = smin(d, cap(ax, y, z, 0.47, -0.3, 0.02, 0.2, -0.78, 0.3, 0.11), 0.2);      // jaw line
  d = smin(d, ell(ax, y, z, 0.4, -0.1, 0.42, 0.2, 0.14, 0.18), 0.12);            // cheekbones
  d = smin(d, cap(ax, y, z, 0.04, 0.21, 0.67, 0.42, 0.23, 0.54, 0.07), 0.1);     // brow ridge
  d = smax(d, -ell(ax, y, z, 0.24, 0.06, 0.73, 0.15, 0.09, 0.12), 0.07);         // eye sockets
  d = smin(d, ell(ax, y, z, 0.24, 0.05, 0.62, 0.1, 0.075, 0.1), 0.03);           // eyes
  d = smin(d, cap(x, y, z, 0, 0.1, 0.79, 0, -0.2, 0.96, 0.065), 0.09);           // nose bridge
  d = smin(d, ell(x, y, z, 0, -0.23, 0.93, 0.085, 0.075, 0.08), 0.05);           // nose tip
  d = smin(d, ell(ax, y, z, 0.085, -0.27, 0.86, 0.065, 0.05, 0.06), 0.05);       // nostril wings
  d = smin(d, ell(x, y, z, 0, -0.43, 0.84, 0.17, 0.045, 0.07), 0.05);            // upper lip
  d = smin(d, ell(x, y, z, 0, -0.53, 0.82, 0.15, 0.05, 0.07), 0.05);             // lower lip
  d = smax(d, -ell(x, y, z, 0, -0.48, 0.9, 0.16, 0.012, 0.07), 0.02);            // mouth line
  d = smin(d, ell(ax, y, z, 0.73, 0.03, -0.03, 0.07, 0.2, 0.13), 0.06);          // ears
  d = smin(d, cap(x, y, z, 0, -0.55, -0.14, 0, -1.55, -0.1, 0.33), 0.22);        // neck
  d = smin(d, cap(x, y, z, -1.55, -1.78, -0.16, 1.55, -1.78, -0.16, 0.38), 0.5); // shoulders
  d = smin(d, ell(x, y, z, 0, -2.3, 0, 1.5, 0.78, 0.56), 0.35);                  // chest
  return d;
}

function grad(x: number, y: number, z: number) {
  const e = 0.002;
  const gx = figure(x + e, y, z) - figure(x - e, y, z);
  const gy = figure(x, y + e, z) - figure(x, y - e, z);
  const gz = figure(x, y, z + e) - figure(x, y, z - e);
  const l = hyp(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}

export type Field = { positions: Float32Array; normals: Float32Array; targets: Float32Array; rand: Float32Array; count: number };

export function buildField(count: number, seed = 7): Field {
  const rand = mulberry32(seed);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  let n = 0, guard = 0;
  while (n < count && guard++ < count * 40) {
    let x = (rand() * 2 - 1) * 1.95, y = -2.75 + rand() * 4.05, z = -0.95 + rand() * 2.05;
    // Density: dense face, lighter skull back, sparse body fading toward the bottom edge.
    const keep = y > -0.95 ? (z > 0.15 ? 1 : 0.5) : y > -1.5 ? 0.55 : Math.max(0.05, 0.42 + (y + 1.5) * 0.32);
    if (rand() > keep) continue;
    let ok = false;
    for (let i = 0; i < 6; i++) {
      const d = figure(x, y, z);
      if (Math.abs(d) < 0.003) { ok = true; break; }
      const g = grad(x, y, z);
      x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
    }
    if (!ok || y < -2.8) continue;
    const g = grad(x, y, z);
    // A thin shell of depth: most particles on the surface, some slightly inside for volume.
    const depth = rand() < 0.82 ? rand() * 0.012 : rand() * 0.09;
    positions[n * 3] = x - g[0] * depth; positions[n * 3 + 1] = y - g[1] * depth; positions[n * 3 + 2] = z - g[2] * depth;
    normals[n * 3] = g[0]; normals[n * 3 + 1] = g[1]; normals[n * 3 + 2] = g[2];
    n++;
  }

  // Abstract core: a Fibonacci sphere lattice plus three tilted orbit rings.
  const targets = new Float32Array(count * 3);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const sphereN = Math.floor(n * 0.55);
  for (let i = 0; i < n; i++) {
    let x, y, z;
    if (i < sphereN) {
      const t = i / sphereN, yy = 1 - 2 * t, r = Math.sqrt(1 - yy * yy), th = golden * i;
      const R = 1.35 + (rand() - 0.5) * 0.06 + (i % 7 === 0 ? 0.25 : 0);
      x = Math.cos(th) * r * R; y = yy * R; z = Math.sin(th) * r * R;
    } else {
      const ring = i % 3, a = rand() * Math.PI * 2, R = 2.1 + ring * 0.45 + (rand() - 0.5) * 0.08;
      const tilt = [0.35, -0.6, 1.15][ring], spin = [0, 1.1, 2.2][ring];
      const px = Math.cos(a) * R, pz = Math.sin(a) * R;
      const y1 = -pz * Math.sin(tilt), z1 = pz * Math.cos(tilt);
      x = px * Math.cos(spin) - z1 * Math.sin(spin); z = px * Math.sin(spin) + z1 * Math.cos(spin); y = y1;
    }
    targets[i * 3] = x; targets[i * 3 + 1] = y - 0.4; targets[i * 3 + 2] = z;
  }

  const r4 = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    r4[i * 4] = rand();            // size
    r4[i * 4 + 1] = rand();        // phase / reveal order
    r4[i * 4 + 2] = rand();        // colour mix
    r4[i * 4 + 3] = rand() < 0.006 ? 1 : 0; // rare yellow highlight
  }
  return { positions: positions.slice(0, n * 3), normals: normals.slice(0, n * 3), targets: targets.slice(0, n * 3), rand: r4, count: n };
}
