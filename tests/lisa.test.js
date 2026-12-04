"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { knn, hotSpots, fdrCut, mulberry32 } = require("../scripts/lisa.js");

// A 10 x 10 grid of points about 7 miles apart.
const grid = [];
for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) grid.push([40 + r * 0.1, -90 + c * 0.13]);

test("knn: finds the true nearest neighbors, across grid cells", () => {
  const nb = knn(grid, 4, 0.05); // small cells, so neighbors sit in other cells
  // The corner (0,0) has neighbors (0,1), (1,0), (1,1) and then one of (0,2)/(2,0).
  assert.deepStrictEqual(nb[0].slice(0, 2).sort((a, b) => a - b), [1, 10]);
  assert.ok(nb[0].includes(11));
  assert.strictEqual(nb[55].length, 4);
  assert.ok(!nb[55].includes(55));
  // Brute force agrees for every point.
  const d = (i, j) => (grid[i][0] - grid[j][0]) ** 2 + ((grid[i][1] - grid[j][1]) * Math.cos((grid[i][0] * Math.PI) / 180)) ** 2;
  for (let i = 0; i < grid.length; i++) {
    const brute = grid.map((_, j) => j).filter((j) => j !== i).sort((a, b) => d(i, a) - d(i, b));
    const kth = d(i, brute[3]);
    for (const j of nb[i]) assert.ok(d(i, j) <= kth + 1e-9);
  }
});

test("hotSpots: a block of high values is a cluster; a lone high value stands out; quiet areas are neither", () => {
  const values = grid.map(() => 0);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) values[r * 10 + c] = 5; // high corner block
  values[77] = 5; // one high tract among quiet ones
  const res = hotSpots(values, knn(grid, 8), { perms: 999, alpha: 0.05, q: 0.2, seed: 7 });
  assert.strictEqual(res[11].kind, "cluster"); // inside the block
  assert.strictEqual(res[77].kind, "outlier");
  assert.strictEqual(res[99].kind, null); // quiet
  assert.strictEqual(res[99].p, null); // below the mean: never tested
  // Same seed, same answer.
  const again = hotSpots(values, knn(grid, 8), { perms: 999, alpha: 0.05, q: 0.2, seed: 7 });
  assert.deepStrictEqual(again.map((r) => r.kind), res.map((r) => r.kind));
});

test("hotSpots: with no pattern at all, nothing is flagged", () => {
  const rand = mulberry32(3);
  const values = grid.map(() => rand());
  const res = hotSpots(values, knn(grid, 8), { seed: 3 });
  assert.ok(res.filter((r) => r.kind).length <= 1);
});

test("fdrCut: Benjamini-Hochberg keeps only p-values under their rank's line", () => {
  // n = 10 tests, q = 0.05: lines at 0.005, 0.010, 0.015, ...
  assert.strictEqual(fdrCut([0.001, 0.009, 0.04, null, 0.5], 10, 0.05), 0.009);
  assert.strictEqual(fdrCut([0.2, 0.3], 10, 0.05), 0);
});
