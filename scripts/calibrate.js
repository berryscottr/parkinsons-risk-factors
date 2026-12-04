"use strict";
// Scores every census tract with the page's own concernPoints() and writes the national ranking the page uses.
//   node scripts/calibrate.js site/data
// Output: site/data/concern.json with
//   breaks: the points total at each 0.1% of the US population, lowest first (1001 values)
//   shares: the share of Americans at each concern level today
// and site/data/lisa.json: the tracts in LISA hot spots (see scripts/lisa.js)
const fs = require("node:fs");
const path = require("node:path");
const nb = require("../site/nearby.js");
const lisa = require("./lisa.js");

function load(dir) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8"));
  const layers = { tri: read("tri_facilities.geojson"), sf: read("superfund_sites.geojson"),
    st: read("state_sites.geojson"), chl: read("chlorinated_sites.geojson") };
  const tracts = [];
  for (const key of read("air/index.json")) for (const row of read(`air/${key}.json`)) tracts.push(row);
  return { layers, tracts, water: read("water_by_county.json"), plumes: read("nj_plumes.geojson"),
    latest: read("meta.json").tri_years[1] };
}

// Sites bucketed by 0.1-degree cell, so each tract checks only its neighborhood.
function gridIndex(layers) {
  const grid = new Map();
  for (const [kind, fc] of Object.entries(layers)) {
    for (const f of fc.features) {
      const [lon, lat] = f.geometry.coordinates;
      const k = `${Math.floor(lat * 10)}_${Math.floor(lon * 10)}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push({ kind, lat, lon, props: f.properties });
    }
  }
  return grid;
}

function nearbyFrom(grid, lat, lon, miles) {
  const out = [];
  const a0 = Math.floor(lat * 10);
  const b0 = Math.floor(lon * 10);
  const da = Math.ceil((miles / 69) * 10) + 1;
  const db = Math.ceil((miles / (69 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)))) * 10) + 1;
  for (let a = a0 - da; a <= a0 + da; a++) {
    for (let b = b0 - db; b <= b0 + db; b++) {
      for (const s of grid.get(`${a}_${b}`) || []) {
        const m = nb.milesBetween(lat, lon, s.lat, s.lon);
        if (m <= miles) out.push({ kind: s.kind, miles: m, props: s.props });
      }
    }
  }
  return out;
}

// Population-weighted quantiles: the total below which each 0.1% of people live.
function popBreaks(scored, steps = 1000) {
  const sorted = scored.filter((s) => s.pop > 0).sort((x, y) => x.total - y.total);
  const totalPop = sorted.reduce((n, s) => n + s.pop, 0);
  const breaks = [];
  let cum = 0;
  let i = 0;
  for (let k = 0; k <= steps; k++) {
    const target = (k / steps) * totalPop;
    while (i < sorted.length - 1 && cum + sorted[i].pop < target) { cum += sorted[i].pop; i++; }
    breaks.push(Math.round(sorted[i].total * 1000) / 1000);
  }
  return { breaks, totalPop };
}

function calibrate(dir) {
  const { layers, tracts, water, plumes, latest } = load(dir);
  const grid = gridIndex(layers);
  const scored = tracts.map(([geoid, lat, lon, , tcePct, , pcePct, pop]) => {
    const inNJ = geoid.startsWith("34");
    const result = nb.concernPoints({
      nearby: nearbyFrom(grid, lat, lon, nb.CONCERN_MILES),
      tract: { tcePct, pcePct },
      water: water[geoid.slice(0, 5)] || null,
      plumes: inNJ ? nb.areasAt(plumes, lat, lon) : [],
      latest,
    });
    return { geoid, lat, lon, pop: pop || 0, total: result.total, result };
  });
  const { breaks, totalPop } = popBreaks(scored);
  const shares = Object.fromEntries(nb.LEVELS.map((l) => [l, 0]));
  for (const s of scored) shares[nb.concernLevel(s.result, breaks).level] += s.pop / totalPop;
  for (const l of nb.LEVELS) shares[l] = Math.round(shares[l] * 1000) / 10;
  return { year: latest, tracts: scored.length, population: totalPop, shares, breaks, scored };
}

// LISA: tracts in a significant cluster of high scores, and tracts that stand out above quiet neighbors.
// Scores are log-scaled first so a few extreme tracts don't set the scale for everyone.
function lisaHotSpots(scored) {
  const neighbors = lisa.knn(scored.map((s) => [s.lat, s.lon]));
  const res = lisa.hotSpots(scored.map((s) => Math.log1p(s.total)), neighbors);
  const cluster = [];
  const outlier = [];
  let people = 0;
  res.forEach((r, i) => {
    if (!r.kind) return;
    const s = scored[i];
    const row = [s.geoid, Math.round(s.lat * 1e4) / 1e4, Math.round(s.lon * 1e4) / 1e4];
    if (r.kind === "cluster") { cluster.push(row); people += s.pop; } else outlier.push(row);
  });
  const population = scored.reduce((n, s) => n + s.pop, 0);
  return { k: lisa.K, perms: lisa.PERMS, alpha: lisa.ALPHA, tracts: scored.length,
    cluster_share: Math.round((1000 * people) / population) / 10, cluster, outlier };
}

if (require.main === module) {
  const dir = process.argv[2] || "site/data";
  const { scored, ...out } = calibrate(dir);
  fs.writeFileSync(path.join(dir, "concern.json"), JSON.stringify(out));
  const spots = lisaHotSpots(scored);
  fs.writeFileSync(path.join(dir, "lisa.json"), JSON.stringify({ year: out.year, ...spots }));
  console.log(JSON.stringify({ tracts: out.tracts, population: out.population, shares: out.shares,
    p50: out.breaks[500], p80: out.breaks[800], p92: out.breaks[920], p97: out.breaks[970], p995: out.breaks[995],
    max: out.breaks[1000], lisa: { clusters: spots.cluster.length, cluster_share: spots.cluster_share,
      outliers: spots.outlier.length } }));
}

module.exports = { popBreaks, nearbyFrom, gridIndex, calibrate, lisaHotSpots };
