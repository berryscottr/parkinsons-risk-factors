"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { milesBetween, findNearby, describeDistance, pickUSPlace } = require("../site/nearby.js");

const pt = (lon, lat, props = {}) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: props });

test("milesBetween matches a known distance", () => {
  // Wichita, KS to Kansas City, MO is about 175 miles in a straight line.
  const d = milesBetween(37.6872, -97.3301, 39.0997, -94.5786);
  assert.ok(d > 165 && d < 185, String(d));
  assert.strictEqual(milesBetween(40, -75, 40, -75), 0);
});

test("findNearby filters by radius and sorts nearest first", () => {
  const layers = {
    tri: { features: [pt(-75.0, 40.0, { id: "far" }), pt(-75.01, 40.0, { id: "near" })] },
    sf: { features: [pt(-75.05, 40.0, { id: "mid" }), pt(-80, 40, { id: "out" })] },
  };
  const got = findNearby(layers, 40.0, -75.02, 5);
  assert.deepStrictEqual(got.map((x) => x.props.id), ["near", "far", "mid"]);
  assert.strictEqual(got[2].kind, "sf");
});

test("describeDistance reads naturally", () => {
  assert.strictEqual(describeDistance(0.05), "less than 0.1 mile away");
  assert.strictEqual(describeDistance(1.04), "1.0 mile away");
  assert.strictEqual(describeDistance(2.26), "2.3 miles away");
  assert.strictEqual(describeDistance(12.4), "12 miles away");
});

test("pickUSPlace ignores non-US matches", () => {
  const photon = {
    features: [
      pt(2.35, 48.85, { countrycode: "FR", name: "Paris" }),
      pt(-95.55, 33.66, { countrycode: "US", name: "Paris", city: "Paris", state: "Texas", postcode: "75460" }),
    ],
  };
  assert.deepStrictEqual(pickUSPlace(photon), { label: "Paris, Texas, 75460", lat: 33.66, lon: -95.55 });
  assert.strictEqual(pickUSPlace({ features: [] }), null);
});
