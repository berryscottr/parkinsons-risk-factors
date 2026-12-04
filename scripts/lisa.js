"use strict";
// LISA hot spots: Local Indicators of Spatial Association (Anselin 1995), here the local Moran's I.
// A tract is a hot spot when it and its nearest neighbors all score high, more than chance would explain:
// its own score is above the national mean, its neighbors' average is too, and a permutation test puts the
// pattern at p <= ALPHA. This separates real clusters from one busy tract next to quiet ones.

const K = 8; // neighbors per tract
const PERMS = 999; // permutations per tract (smallest possible p is 0.001)
const ALPHA = 0.01; // stricter than the usual 0.05, since tens of thousands of tracts are tested

// Small seeded random generator, so the same data always gives the same hot spots.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The k nearest points to each point. Points are [lat, lon]; distance scales longitude by the cosine of the
// point's own latitude, plenty for neighbors a few miles apart. Points are bucketed in lat/lon cells.
function knn(points, k = K, cell = 0.2) {
  const grid = new Map();
  points.forEach(([lat, lon], i) => {
    const key = `${Math.floor(lat / cell)}_${Math.floor(lon / cell)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  });
  const kk = Math.min(k, points.length - 1);
  return points.map(([lat, lon], i) => {
    const cos = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
    const ca = Math.floor(lat / cell);
    const cb = Math.floor(lon / cell);
    let best = [];
    for (let r = 0; ; r++) {
      // Add the ring of cells r steps out.
      for (let a = ca - r; a <= ca + r; a++) {
        for (let b = cb - r; b <= cb + r; b++) {
          if (Math.max(Math.abs(a - ca), Math.abs(b - cb)) !== r) continue;
          for (const j of grid.get(`${a}_${b}`) || []) {
            if (j !== i) best.push([(points[j][0] - lat) ** 2 + ((points[j][1] - lon) * cos) ** 2, j]);
          }
        }
      }
      // Everything within r cells (r * cell degrees, narrower east-west) has been seen, so stop once the k-th is that close.
      if (best.length >= kk) {
        best.sort((p, q) => p[0] - q[0]);
        best = best.slice(0, 64); // only the closest can matter later
        if (kk === 0 || Math.sqrt(best[kk - 1][0]) <= r * cell * cos) return best.slice(0, kk).map((p) => p[1]);
      }
      if (r > 2000) return best.slice(0, kk).map((p) => p[1]);
    }
  });
}

// Local Moran's I for each value with row-standardized neighbor weights, and a conditional permutation p-value for
// tracts above the mean (the only ones that can be a high cluster or stand out above their neighbors).
// kind: "cluster" (high among high neighbors) or "outlier" (high among low ones) when significant, else null.
// Significance: p <= alpha, and within a Benjamini-Hochberg false discovery rate of q across all tracts.
function hotSpots(values, neighbors, { perms = PERMS, alpha = ALPHA, q = 0.05, seed = 1 } = {}) {
  const n = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / n) || 1;
  const z = values.map((v) => (v - mean) / sd);
  const rand = mulberry32(seed);
  const out = z.map((zi, i) => {
    const nbrs = neighbors[i];
    const k = nbrs.length;
    const lag = k ? nbrs.reduce((s, j) => s + z[j], 0) / k : 0;
    const I = zi * lag;
    if (!(zi > 0) || k === 0) return { I, lag, z: zi, p: null, kind: null };
    // How often do k tracts drawn at random from elsewhere give a local I at least this far out?
    let atLeast = 0;
    const picked = new Set();
    for (let t = 0; t < perms; t++) {
      picked.clear();
      let sum = 0;
      while (picked.size < k) {
        const j = Math.floor(rand() * n);
        if (j === i || picked.has(j)) continue;
        picked.add(j);
        sum += z[j];
      }
      if (zi * (sum / k) >= I) atLeast++;
    }
    const p = (Math.min(atLeast, perms - atLeast) + 1) / (perms + 1);
    return { I, lag, z: zi, p, kind: null };
  });
  const cut = Math.min(alpha, fdrCut(out.map((r) => r.p), n, q));
  for (const r of out) if (r.p != null && r.p <= cut) r.kind = r.lag > 0 ? "cluster" : "outlier";
  return out;
}

// Benjamini-Hochberg: the largest p-value still significant at false discovery rate q, out of n tests
// (untested tracts count as tests that failed).
function fdrCut(ps, n, q = 0.05) {
  const sorted = ps.filter((p) => p != null).sort((a, b) => a - b);
  let cut = 0;
  sorted.forEach((p, j) => { if (p <= (q * (j + 1)) / n) cut = p; });
  return cut;
}

module.exports = { K, PERMS, ALPHA, mulberry32, knn, hotSpots, fdrCut };
