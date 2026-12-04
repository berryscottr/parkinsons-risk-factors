"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { milesBetween, findNearby, describeDistance, pickUSPlace, usPlaces, parseQuery, matchPlaces, openAround, cellsAround, nearestTract, describePercentile, countyLabel, inPolygon, areasAt, aState, STATE_KIND, stateCoverage, confidence, isCurrent,
  statusIn, yearsActive, airPounds, markFor, heatWeight, lisaKind, shareText, resolveTheme, BASEMAP, basemapPaint, recolorBasemap, statusDuring, historyText, duringText,
  airPoints, distanceWeight, concernPoints, concernLevel } = require("../site/nearby.js");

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
  assert.deepStrictEqual(pickUSPlace(photon), { label: "Paris, Texas, 75460", area: "Paris, Texas", lat: 33.66, lon: -95.55 });
  assert.strictEqual(pickUSPlace({ features: [] }), null);
});

test("cellsAround matches the Python cell keys and covers the circle", () => {
  assert.deepStrictEqual(cellsAround(37.5, -97.5, 1), ["37_-98"]);
  // Near a corner, a 10-mile circle reaches four cells.
  assert.deepStrictEqual(cellsAround(37.98, -97.02, 10).sort(), ["37_-97", "37_-98", "38_-97", "38_-98"]);
});

test("nearestTract picks the closest interior point and its county", () => {
  const rows = [["20173000100", 37.70, -97.30, 0.01, 40, 0.02, 60], ["20015020100", 37.90, -97.00, 0.5, 99, null, null]];
  const t = nearestTract(rows, 37.71, -97.31);
  assert.strictEqual(t.geoid, "20173000100");
  assert.strictEqual(t.county, "20173");
  assert.strictEqual(t.tcePct, 40);
  assert.strictEqual(nearestTract([], 0, 0), null);
});

test("describePercentile uses plain bands", () => {
  assert.strictEqual(describePercentile(97).band, "among the highest in the US");
  assert.strictEqual(describePercentile(80).band, "higher than most of the US");
  assert.strictEqual(describePercentile(50).band, "about average for the US");
  assert.deepStrictEqual(describePercentile(10), { band: "lower than most of the US", detail: "lower than where 90% of Americans live" });
  assert.strictEqual(describePercentile(null), null);
});

test("pickUSPlace accepts US territories", () => {
  const photon = { features: [pt(-66.1, 18.4, { countrycode: "PR", name: "San Juan", state: "Puerto Rico" })] };
  assert.strictEqual(pickUSPlace(photon).label, "San Juan, Puerto Rico");
});

test("countyLabel names counties the way locals do", () => {
  assert.strictEqual(countyLabel("42017", "Bucks"), "Bucks County");
  assert.strictEqual(countyLabel("22071", "Orleans"), "Orleans Parish");
  assert.strictEqual(countyLabel("02020", "Anchorage Municipality"), "Anchorage Municipality");
  assert.strictEqual(countyLabel("51760", "Richmond"), "the city of Richmond");
  assert.strictEqual(countyLabel("51087", "Henrico"), "Henrico County");
  assert.strictEqual(countyLabel("30031", ""), "this county");
  assert.strictEqual(countyLabel("11001", "District of Columbia"), "District of Columbia");
});

test("inPolygon respects holes and multipolygons", () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const hole = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]];
  const poly = { type: "Polygon", coordinates: [square, hole] };
  assert.equal(inPolygon(poly, 2, 2), true);
  assert.equal(inPolygon(poly, 5, 5), false); // in the hole
  assert.equal(inPolygon(poly, 11, 5), false);
  const multi = { type: "MultiPolygon", coordinates: [[square], [[[20, 20], [30, 20], [30, 30], [20, 20]]]] };
  assert.equal(inPolygon(multi, 28, 22), true);
});

test("areasAt returns the plumes over a point (lat, lon order)", () => {
  const fc = { features: [
    { geometry: { type: "Polygon", coordinates: [[[-74.1, 40.9], [-74.0, 40.9], [-74.0, 41.0], [-74.1, 41.0], [-74.1, 40.9]]] },
      properties: { id: "A" } },
    { geometry: null, properties: { id: "B" } },
  ] };
  assert.deepEqual(areasAt(fc, 40.95, -74.05).map((p) => p.id), ["A"]);
  assert.deepEqual(areasAt(fc, 40.95, -73.9), []);
});

test("stateCoverage says whether a state's own records are on the map", () => {
  assert.deepEqual(stateCoverage("36061"), { name: "New York", covered: true, partial: false });
  assert.deepEqual(stateCoverage("42017"), { name: "Pennsylvania", covered: false, partial: true });
  assert.deepEqual(stateCoverage("11001"), { name: "the District of Columbia", covered: false, partial: false });
  assert.equal(stateCoverage(null), null);
  assert.deepEqual(stateCoverage("47157"), { name: "Tennessee", covered: true, partial: false });
  assert.deepEqual(stateCoverage("55025"), { name: "Wisconsin", covered: true, partial: false });
  assert.equal(stateCoverage("99001"), null);
});

test("confidence: named TCE/PCE is confirmed; dry cleaners and chemical groups are likely", () => {
  assert.equal(confidence("tri", {}), "confirmed");
  assert.equal(confidence("sf", {}), "confirmed");
  assert.equal(confidence("st", { kind: "cleanup" }), "confirmed");
  assert.equal(confidence("st", { kind: "health" }), "confirmed");
  assert.equal(confidence("st", { kind: "urgent" }), "confirmed");
  assert.equal(confidence("st", { kind: "dry_cleaner" }), "likely");
  assert.equal(confidence("chl", { kind: "chlorinated" }), "likely");
});

test("isCurrent per layer", () => {
  assert.equal(isCurrent("tri", { active: true }), true);
  assert.equal(isCurrent("tri", { active: false }), false);
  assert.equal(isCurrent("sf", { npl_status: "Deleted from the Final NPL" }), false);
  assert.equal(isCurrent("sf", { npl_status: "Currently on the Final NPL" }), true);
  assert.equal(isCurrent("st", { open: "true" }), true); // MapLibre may hand back strings
  assert.equal(isCurrent("chl", { open: false }), false);
});

test("aState picks a or an", () => {
  assert.equal(aState("IN"), "An Indiana");
  assert.equal(aState("AZ"), "An Arizona");
  assert.equal(aState("NY"), "A New York");
});

test("state sentences follow each source's own wording", () => {
  const say = (p) => STATE_KIND[p.kind](p);
  const ca = say({ kind: "potential", state: "CA", chems: ["PCE"] });
  assert.match(ca, /potential contaminant of concern/);
  assert.match(say({ kind: "potential", state: "NY", chems: ["TCE"] }), /known or thought/);
  assert.match(say({ kind: "cleanup", state: "GA", chems: ["PCE", "TCE"] }), /among the regulated substances/);
  assert.equal(say({ kind: "cleanup", state: "MO", chems: ["TCE"], found_in: "groundwater, soil" }),
    "A Missouri cleanup site. State records list TCE in groundwater and soil here.");
  assert.match(say({ kind: "cleanup", state: "NM", chems: ["PCE"], detail: "Superfund Oversight Program" }), /Superfund/);
  assert.match(say({ kind: "chlorinated", state: "MI" }), /^A Michigan .*chlorinated volatile organic compounds/);
  assert.match(say({ kind: "dry_cleaner", state: "WI" }), /Wisconsin paid/);
  // "possible" is reserved for what the source itself hedges.
  for (const st of ["GA", "AZ", "MO", "NM"]) {
    assert.doesNotMatch(say({ kind: "cleanup", state: st, chems: '["PCE"]', detail: "" }), /possible|potential/);
  }
});

test("potential-only records count as likely", () => {
  assert.equal(confidence("st", { kind: "potential" }), "likely");
});

test("dry cleaners say which state list they come from", () => {
  const say = (state) => STATE_KIND.dry_cleaner({ kind: "dry_cleaner", state });
  assert.match(say("CT"), /possibly contaminated/);
  assert.match(say("SC"), /ranked for cleanup/);
  assert.match(say("NC"), /^A dry cleaner where North Carolina confirmed/);
  for (const st of ["CT", "IL", "PA", "SC"]) assert.match(say(st), /doesn't name the chemical/);
  assert.match(STATE_KIND.cleanup({ kind: "cleanup", state: "NV", chems: ["PCE"] }), /^A Nevada cleanup case/);
});

// A plant that reported every year 1987-2024 versus one that stopped after 1998.
const longPlant = { years: Array.from({ length: 38 }, (_, i) => 1987 + i), air: Array(38).fill(5000), active: true,
  first_year: 1987, last_year: 2024 };
const shortPlant = { years: [1997, 1998], air: [5000, 5000], active: false, first_year: 1997, last_year: 1998 };

test("statusIn follows the record's years", () => {
  assert.strictEqual(statusIn("tri", shortPlant, 1990, 2024), "before");
  assert.strictEqual(statusIn("tri", shortPlant, 1998, 2024), "active");
  assert.strictEqual(statusIn("tri", shortPlant, 2005, 2024), "past");
  assert.strictEqual(statusIn("tri", shortPlant, 2024, 2024), "past");
  const openCase = { start: 1995, end: null, open: true };
  assert.strictEqual(statusIn("st", openCase, 2010, 2024), "active");
  assert.strictEqual(statusIn("st", openCase, 1980, 2024), "before");
  const closedCase = { start: 1995, end: 2003, open: false };
  assert.strictEqual(statusIn("st", closedCase, 2003, 2024), "active");
  assert.strictEqual(statusIn("st", closedCase, 2004, 2024), "past");
  // No dates: only today's status is known.
  assert.strictEqual(statusIn("st", { open: true }, 1990, 2024), "unknown");
  assert.strictEqual(statusIn("st", { open: true }, 2024, 2024), "active");
  assert.strictEqual(statusIn("chl", { open: false, end: 2003 }, 2000, 2024), "unknown");
  assert.strictEqual(statusIn("chl", { open: false, end: 2003 }, 2010, 2024), "past");
  // Superfund: on the list until deleted.
  const deleted = { start: 1983, end: 1996, npl_status: "Deleted from the Final NPL" };
  assert.strictEqual(statusIn("sf", deleted, 1990, 2024), "active");
  assert.strictEqual(statusIn("sf", deleted, 2000, 2024), "past");
});

test("markFor: decades of releases outweigh a short run, and stopped places shrink", () => {
  const now = (p) => markFor("tri", p, 2024, 2024);
  assert.ok(now(longPlant).r > 7, String(now(longPlant).r));
  assert.ok(now(shortPlant).r < 3 && now(shortPlant).o < 0.5);
  // In 1998 the short-run plant was active, but had released far less than the long-running one.
  assert.ok(markFor("tri", shortPlant, 1998, 2024).r < markFor("tri", longPlant, 1998, 2024).r);
  // Cleanup cases grow with years open.
  const a = markFor("st", { start: 2020, open: true }, 2024, 2024).r;
  const b = markFor("st", { start: 1990, open: true }, 2024, 2024).r;
  assert.ok(b > a);
  assert.strictEqual(markFor("st", { open: true }, 1990, 2024).status, "unknown");
});

test("yearsActive and airPounds count only the record's years", () => {
  assert.strictEqual(yearsActive("st", { start: 1995, end: 2003, open: false }, 2010, 2024), 9);
  assert.strictEqual(yearsActive("st", { open: true }, 2010, 2024), null);
  assert.strictEqual(airPounds(longPlant, 1990, 1999), 50000);
  assert.strictEqual(airPounds({ years: "[2001,2002]", air: "[10,20]" }, 2002, 2002), 20); // arrays as JSON strings
});

test("statusDuring and duringText describe the years someone lived nearby", () => {
  assert.strictEqual(statusDuring("tri", shortPlant, 1990, 2000, 2024), "active");
  assert.strictEqual(statusDuring("tri", shortPlant, 2001, 2010, 2024), "past");
  assert.strictEqual(statusDuring("st", { open: true }, 1970, 1980, 2024), "unknown");
  assert.match(duringText("tri", longPlant, 1990, 1991, 2024), /10,000 lb of TCE and PCE into the air \(1990 to 1991\)\.$/);
  // Only the years on record: reporting began in 1987.
  assert.strictEqual(duringText("tri", longPlant, 1975, 1988, 2024),
    "While you lived here: it reported releasing 10,000 lb of TCE and PCE into the air (1987 to 1988). " +
    "Reporting began in 1987, so earlier years aren't recorded.");
  assert.match(duringText("sf", { start: 1982, npl_status: "Currently on the Final NPL" }, 1975, 1990, 2024),
    /on EPA's Superfund list \(1982 to 1990\)\. The contamination was there before it was listed/);
  assert.match(duringText("st", { start: 1999, end: 2001, open: false }, 2000, 2010, 2024), /open cleanup case \(2000 to 2001\)\.$/);
  assert.strictEqual(duringText("tri", shortPlant, 2001, 2010, 2024), "Stopped or closed before you lived here.");
  assert.match(duringText("st", { start: 1999, open: true }, 1970, 1980, 2024), /starts in 1999, after you lived here/);
  assert.match(duringText("st", { open: true }, 1970, 1980, 2024), /doesn't say/);
});

test("historyText reads the record plainly", () => {
  assert.strictEqual(historyText("tri", longPlant, 2024),
    "Reported to EPA every year from 1987 (the first year of reporting) to 2024, and still reporting.");
  assert.strictEqual(historyText("tri", shortPlant, 2024), "Reported to EPA every year from 1997 to 1998.");
  assert.strictEqual(historyText("sf", { start: 1983, built: 2002, end: null, npl_status: "Currently on the Final NPL" }, 2024),
    "Proposed for the Superfund list in 1983; cleanup systems built by 2002; still on the list.");
  assert.strictEqual(historyText("st", { start: 1995, end: 2003, open: false }, 2024), "Case opened in 1995 and closed in 2003.");
  assert.strictEqual(historyText("st", { start: 2000, open: true }, 2024), "Case opened in 2000 and still open (25 years).");
  assert.strictEqual(historyText("chl", { open: false }, 2024), "Closed. The record doesn't give dates.");
});

// ---- Concern level ----
// Shaped like the real national curve: half the country at 0, 2 points at the 97th percentile, 5 at the top.
const breaks = Array.from({ length: 1001 }, (_, k) => (k < 500 ? 0 : k < 800 ? (k - 500) / 600
  : k < 970 ? 0.5 + ((k - 800) / 170) * 1.5 : 2 + ((k - 970) / 30) * 3));
const near = (kind, miles, props) => ({ kind, miles, props });
const activeSf = { name: "Plant", start: 1985, end: null, npl_status: "Currently on the Final NPL", vapor: true };

test("airPoints is zero for ordinary air and modest at the top", () => {
  assert.strictEqual(airPoints(50), 0);
  assert.strictEqual(airPoints(74), 0);
  assert.ok(airPoints(99) > 0.8 && airPoints(99) <= 1);
  assert.strictEqual(airPoints(null), 0);
});

test("distanceWeight falls off within a mile", () => {
  assert.ok(distanceWeight(0) === 1 && distanceWeight(0.4) === 0.5);
  assert.ok(distanceWeight(1) < 0.2 && distanceWeight(3) < 0.02);
});

test("nothing on the record is 'no' concern with a score of 0", () => {
  const r = concernPoints({ latest: 2024 });
  assert.strictEqual(r.total, 0);
  assert.deepStrictEqual(concernLevel(r, breaks), { score: 0, level: "no" });
});

test("closer, active, confirmed sources count more than far, closed or likely ones", () => {
  const pts = (items) => concernPoints({ nearby: items, latest: 2024 }).total;
  assert.ok(pts([near("sf", 0.2, activeSf)]) > pts([near("sf", 2, activeSf)]));
  assert.ok(pts([near("sf", 0.5, activeSf)]) >
    pts([near("sf", 0.5, { ...activeSf, end: 1999, npl_status: "Deleted from the Final NPL" })]));
  assert.ok(pts([near("st", 0.5, { kind: "cleanup", open: true })]) > pts([near("st", 0.5, { kind: "dry_cleaner", open: true })]));
  assert.strictEqual(pts([near("sf", 3.5, activeSf)]), 0); // beyond the 3-mile reach
});

test("county water alone and tract air alone can't make 'high'", () => {
  const water = { systems: [{ type: "community", open: true, first_year: 2010, last_year: 2024 }] };
  const r = concernPoints({ tract: { tcePct: 100, pcePct: 100 }, water, latest: 2024 });
  assert.ok(r.total >= 2, String(r.total));
  assert.strictEqual(concernLevel(r, breaks).level, "moderate");
});

test("critical needs a direct pathway, such as a mapped plume underfoot", () => {
  const items = [near("sf", 0.1, activeSf), near("tri", 0.3, { years: [2024], air: [40000], active: true })];
  const withoutPlume = concernPoints({ nearby: items, latest: 2024 });
  const withPlume = concernPoints({ nearby: items, plumes: [{ chems: ["TCE"] }], latest: 2024 });
  assert.ok(withoutPlume.direct); // an active confirmed Superfund site 0.1 mile away
  assert.strictEqual(concernLevel(withPlume, breaks).level, "critical");
  const farOnly = concernPoints({ nearby: [near("sf", 0.6, activeSf), near("sf", 0.7, activeSf), near("sf", 0.8, activeSf)],
    tract: { tcePct: 100, pcePct: 100 }, latest: 2024 });
  assert.ok(!farOnly.direct && concernLevel(farOnly, breaks).level !== "critical");
});

test("years lived use what was active then", () => {
  const plant = { years: [1988, 1989, 1990], air: [90000, 90000, 90000], active: false };
  const then = concernPoints({ nearby: [near("tri", 0.3, plant)], span: { from: 1985, to: 1995 }, latest: 2024 });
  const now = concernPoints({ nearby: [near("tri", 0.3, plant)], latest: 2024 });
  assert.ok(then.total > now.total * 3, `${then.total} vs ${now.total}`);
  assert.strictEqual(then.top[0].status, "active");
});

test("heatWeight: active confirmed places glow most; closed and likely ones glow less; big factories more", () => {
  const active = { status: "active", r: 6 };
  assert.strictEqual(heatWeight("st", active, "confirmed"), 1);
  assert.ok(heatWeight("st", active, "likely") < heatWeight("st", active, "confirmed"));
  assert.ok(heatWeight("st", { status: "past", r: 2.5 }, "confirmed") < heatWeight("st", { status: "unknown", r: 4 }, "confirmed"));
  assert.strictEqual(heatWeight("tri", { status: "active", r: 22 }, "confirmed"), 3); // capped
  assert.strictEqual(heatWeight("tri", { status: "active", r: 1 }, "confirmed"), 0.5); // floored
  assert.strictEqual(heatWeight("tri", { status: "past", r: 2.5 }, "confirmed"), 0.12); // size counts only while active
});

test("lisaKind: looks a tract up in the LISA results", () => {
  const lisa = { cluster: [["17031010100", 41.9, -87.6]], outlier: [["06037101110", 34.2, -118.2]] };
  assert.strictEqual(lisaKind(lisa, "17031010100"), "cluster");
  assert.strictEqual(lisaKind(lisa, "06037101110"), "outlier");
  assert.strictEqual(lisaKind(lisa, "36061000100"), null);
  assert.strictEqual(lisaKind(null, "17031010100"), null);
});

test("resolveTheme: a picked theme wins; Auto follows the device", () => {
  assert.strictEqual(resolveTheme("light", true), "light");
  assert.strictEqual(resolveTheme("dark", false), "dark");
  assert.strictEqual(resolveTheme("auto", true), "dark");
  assert.strictEqual(resolveTheme("auto", false), "light");
  assert.strictEqual(resolveTheme(undefined, false), "light");
});

// Positron's layers that set a color (OpenFreeMap, 2026-12): each must get one from our palette.
const POSITRON_COLORED = ["background","park","water","landcover_ice_shelf","landcover_glacier","landuse_residential","landcover_wood","waterway","building","tunnel_motorway_casing","tunnel_motorway_inner","aeroway-taxiway","aeroway-runway-casing","aeroway-area","aeroway-runway","road_area_pier","road_pier","highway_path","highway_minor","highway_major_casing","highway_major_inner","highway_major_subtle","highway_motorway_casing","highway_motorway_inner","highway_motorway_subtle","railway_transit","railway_transit_dashline","railway_service","railway_service_dashline","railway","railway_dashline","highway_motorway_bridge_casing","highway_motorway_bridge_inner","boundary_3","boundary_2","boundary_disputed","waterway_line_label","water_name_point_label","water_name_line_label","highway-name-path","highway-name-minor","highway-name-major","airport","label_other","label_village","label_town","label_state","label_city","label_city_capital","label_country_3","label_country_2","label_country_1"];

test("basemapPaint: every colored positron layer gets our light and dark colors", () => {
  for (const id of POSITRON_COLORED) {
    for (const mode of ["light", "dark"]) {
      const paint = basemapPaint(id, mode);
      assert.ok(paint, `${id} has no role`);
      for (const v of Object.values(paint)) assert.match(v, /^#[0-9a-f]{6}$/, `${id} ${mode}`);
    }
  }
  assert.strictEqual(basemapPaint("highway-shield-us-interstate", "light"), null); // icons stay as they are
  assert.deepStrictEqual(basemapPaint("water", "dark"), { "fill-color": BASEMAP.dark.water });
  assert.strictEqual(basemapPaint("highway_motorway_casing", "light")["line-color"], BASEMAP.light.casing);
});

test("recolorBasemap: swaps colors and keeps everything else", () => {
  const style = { version: 8, layers: [
    { id: "background", type: "background", paint: { "background-color": "#fff" } },
    { id: "water", type: "fill", paint: { "fill-color": "#ccc", "fill-opacity": 0.5 } },
    { id: "road_shield_us", type: "symbol", layout: { "icon-image": "x" } },
  ] };
  const out = recolorBasemap(style, "dark");
  assert.strictEqual(out.layers[0].paint["background-color"], BASEMAP.dark.land);
  assert.deepStrictEqual(out.layers[1].paint, { "fill-color": BASEMAP.dark.water, "fill-opacity": 0.5 });
  assert.strictEqual(out.layers[2], style.layers[2]);
  assert.strictEqual(style.layers[0].paint["background-color"], "#fff"); // the input is untouched
});

test("shareText: just the town and state, the level and score (capped at 99), and the link", () => {
  const m = shareText({ area: "Oak Park, Illinois", level: "moderate", score: 94, url: "https://example.org/map/" });
  assert.strictEqual(m.url, "https://example.org/map/");
  assert.strictEqual(m.text, "Parkinson's Risk Factor Map: Oak Park, Illinois. Concern level: Moderate, 94 of 100 (not a chance of getting Parkinson's).");
  const none = shareText({ area: "", level: "critical", score: 100, url: "u" });
  assert.match(none.text, /: my area\. Concern level: Critical, 99 of 100/);
});

test("usPlaces: US matches only, no repeats, at most n", () => {
  const f = (cc, name, city, state, lon, lat) => ({ geometry: { coordinates: [lon, lat] }, properties: { countrycode: cc, name, city, state } });
  const photon = { features: [
    f("US", "Main Street", "Springfield", "Illinois", -89.6, 39.8),
    f("CA", "Main Street", "Toronto", "Ontario", -79.4, 43.7),
    f("US", "Main Street", "Springfield", "Illinois", -89.61, 39.81), // same label
    f("US", "Main Street", "Springfield", "Missouri", -93.3, 37.2),
    f("US", "Main Street", "Springfield", "Oregon", -123.0, 44.0),
  ] };
  const got = usPlaces(photon, 2);
  assert.deepStrictEqual(got.map((p) => p.label), ["Main Street, Springfield, Illinois", "Main Street, Springfield, Missouri"]);
  assert.strictEqual(got[1].area, "Springfield, Missouri");
  assert.deepStrictEqual(usPlaces({}), []);
});

test("usPlaces: a town result shares as the town, not its county", () => {
  const town = { geometry: { coordinates: [-87.8, 41.9] }, properties: { countrycode: "US", name: "Oak Park", county: "Cook County", state: "Illinois" } };
  const street = { geometry: { coordinates: [-87.8, 41.9] }, properties: { countrycode: "US", housenumber: "1", street: "Elm St", county: "Cook County", state: "Illinois" } };
  assert.strictEqual(usPlaces({ features: [town] })[0].area, "Oak Park, Illinois");
  assert.strictEqual(usPlaces({ features: [street] })[0].area, "Cook County, Illinois");
});

test("parseQuery: ZIP codes, house numbers, and plain names", () => {
  assert.deepStrictEqual(parseQuery(" 60302 "), { zip: "60302", num: null, rest: "60302" });
  assert.strictEqual(parseQuery("60302-1234").zip, "60302");
  assert.deepStrictEqual(parseQuery("123B Main St, Springfield, IL"), { zip: null, num: "123b", rest: "Main St, Springfield, IL" });
  assert.strictEqual(parseQuery("42nd Street, New York").num, null); // a street name, not a house number
  assert.deepStrictEqual(parseQuery("Oak Park, IL"), { zip: null, num: null, rest: "Oak Park, IL" });
});

test("matchPlaces: exact house numbers only, no random houses for a town, ZIP areas for a ZIP", () => {
  const f = (props, lon = -87.8, lat = 41.9) => ({ geometry: { coordinates: [lon, lat] }, properties: { countrycode: "US", state: "Illinois", ...props } });
  const photon = { features: [
    f({ type: "city", name: "Oak Park" }),
    f({ type: "house", housenumber: "1115", street: "North Boulevard", city: "Oak Park" }),
    f({ type: "house", housenumber: "123", street: "Main Street", city: "Springfield" }),
    f({ type: "house", housenumber: "125", street: "Main Street", city: "Springfield" }),
    f({ type: "street", name: "Main Street", city: "Springfield" }),
    f({ type: "other", name: "60302", city: "Oak Park" }),
    f({ type: "street", name: "60302", state: "Montana" }),
    f({ type: "house", housenumber: "123", street: "David Street", city: "Springfield" }),
    f({ type: "other", housenumber: "615", street: "Garfield Street", city: "Oak Park" }),
    f({ type: "other", osm_key: "waterway", name: "Springfield Creek" }),
  ] };
  assert.deepStrictEqual(matchPlaces(photon, "Oak Park, IL").map((p) => p.label),
    ["Oak Park, Illinois", "Main Street, Springfield, Illinois", "60302, Oak Park, Illinois", "60302, Montana"]);
  assert.deepStrictEqual(matchPlaces(photon, "123 Main St, Springfield").map((p) => p.label), ["123 Main Street, Springfield, Illinois"]);
  assert.deepStrictEqual(matchPlaces(photon, "124 Main St, Springfield"), []);
  assert.deepStrictEqual(matchPlaces(photon, "60302").map((p) => p.label), ["60302, Oak Park, Illinois"]);
  assert.deepStrictEqual(matchPlaces({}, "x"), []);
  // The number must be on the typed street; partial street names match while typing.
  assert.deepStrictEqual(matchPlaces(photon, "123 Mai").map((p) => p.label), ["123 Main Street, Springfield, Illinois"]);
  assert.deepStrictEqual(matchPlaces(photon, "123 N Main Street").map((p) => p.label), ["123 Main Street, Springfield, Illinois"]);
  // A town typed after the comma must match too.
  assert.deepStrictEqual(matchPlaces(photon, "123 Main St, Springfield, IL").map((p) => p.label), ["123 Main Street, Springfield, Illinois"]);
  assert.deepStrictEqual(matchPlaces(photon, "123 Main St, Durand, IL"), []);
  assert.deepStrictEqual(matchPlaces(photon, "Anywhere, Montana").map((p) => p.label), ["60302, Montana"]);
});

test("openAround opens every folded section around a link target", () => {
  const outer = { tagName: "DETAILS", open: false, parentElement: null };
  const ul = { tagName: "UL", parentElement: outer };
  const inner = { tagName: "DETAILS", open: false, parentElement: ul };
  const li = { tagName: "LI", parentElement: inner };
  openAround(li);
  assert.strictEqual(inner.open, true);
  assert.strictEqual(outer.open, true);
  openAround(null); // no target: nothing happens
});
