"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { popBreaks, gridIndex, nearbyFrom } = require("../scripts/calibrate.js");

test("popBreaks ranks by people, not by tracts", () => {
  // One crowded tract at 0 and three small ones with higher totals: most people live at 0.
  const scored = [{ pop: 900, total: 0 }, { pop: 50, total: 1 }, { pop: 30, total: 2 }, { pop: 20, total: 3 }, { pop: 0, total: 9 }];
  const { breaks, totalPop } = popBreaks(scored, 10);
  assert.strictEqual(totalPop, 1000);
  assert.strictEqual(breaks.length, 11);
  assert.deepStrictEqual(breaks.slice(0, 9), Array(9).fill(0)); // 90% of people at 0
  assert.ok(breaks[10] === 3); // the empty tract (pop 0) never sets the top
});

test("nearbyFrom finds sites across grid cells within the radius only", () => {
  const pt = (lon, lat, name) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { name } });
  const grid = gridIndex({ st: { features: [pt(-75.001, 40.001, "near"), pt(-74.95, 40.0, "edge"), pt(-74.5, 40.0, "far")] } });
  const got = nearbyFrom(grid, 40.0, -75.0, 3).map((x) => x.props.name).sort();
  assert.deepStrictEqual(got, ["edge", "near"]);
});
