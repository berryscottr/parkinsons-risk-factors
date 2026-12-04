"use strict";
// Pure helpers for the address lookup. Loaded by the page and by `node --test`.

const EARTH_MILES = 3958.8;

function milesBetween(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r;
  const dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_MILES * Math.asin(Math.min(1, Math.sqrt(a)));
}

// layers: { kind: FeatureCollection }. Returns features within maxMiles, nearest first.
function findNearby(layers, lat, lon, maxMiles) {
  const out = [];
  for (const [kind, fc] of Object.entries(layers)) {
    for (const f of fc.features) {
      const [flon, flat] = f.geometry.coordinates;
      // Cheap box test before the trig: 1 degree of latitude is about 69 miles.
      if (Math.abs(flat - lat) * 69 > maxMiles) continue;
      const miles = milesBetween(lat, lon, flat, flon);
      if (miles <= maxMiles) out.push({ kind, miles, props: f.properties, coords: [flon, flat] });
    }
  }
  return out.sort((a, b) => a.miles - b.miles);
}

function describeDistance(miles) {
  if (miles < 0.1) return "less than 0.1 mile away";
  if (miles < 10) return `${miles.toFixed(1)} miles away`.replace(/^1\.0 miles/, "1.0 mile");
  return `${Math.round(miles)} miles away`;
}

// Photon (photon.komoot.io) results -> { label, lat, lon } or null. US states and territories only
// (Photon gives Puerto Rico, Guam and the others their own country codes).
const US_CODES = new Set(["US", "PR", "GU", "VI", "AS", "MP"]);
function toPlace(f) {
  const p = f.properties;
  const parts = [p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street || p.name, p.city || p.county, p.state, p.postcode];
  const label = [...new Set(parts.filter(Boolean))].join(", ");
  // area: just the town and state, for sharing results without a street address.
  // A street address has a city (or at least a county); a town result is itself the place.
  const town = p.city || (p.street || p.housenumber ? p.county : p.name) || p.county;
  const area = [...new Set([town, p.state].filter(Boolean))].join(", ");
  return { label, area, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
}

// Up to n distinct US places from a Photon response, best match first (for suggestions while typing).
function usPlaces(photon, n = 5) {
  const out = [];
  const seen = new Set();
  for (const f of photon.features || []) {
    if (!US_CODES.has((f.properties || {}).countrycode)) continue;
    const place = toPlace(f);
    if (!place.label || seen.has(place.label)) continue;
    seen.add(place.label);
    out.push(place);
    if (out.length >= n) break;
  }
  return out;
}

// What someone typed: a lone ZIP code, a leading house number ("123 Main St", "12B Elm"), or neither.
function parseQuery(q) {
  const s = String(q || "").trim();
  if (/^\d{5}(-\d{4})?$/.test(s)) return { zip: s.slice(0, 5), num: null, rest: s };
  const m = s.match(/^(\d+[a-z]?)\s+(.+)$/i);
  return m ? { zip: null, num: m[1].toLowerCase(), rest: m[2] } : { zip: null, num: null, rest: s };
}

// Photon guesses freely: "123 Main St" brings back 125 Main St or 123 Oak St, and a town brings back random houses
// in it. Keep only real matches: with a house number, that exact house; a ZIP, that ZIP area; otherwise no single
// houses (towns, ZIPs and streets only). Up to n distinct US places, best match first.
// The words that name a street, without "St", "Ave", "North" and the like: "N Main St" -> ["main"].
const STREET_FILLER = new Set(("n s e w ne nw se sw north south east west northeast northwest southeast southwest " +
  "st street ave av avenue rd road dr drive blvd boulevard ln lane ct court pl place way hwy highway pkwy parkway " +
  "ter terrace cir circle").split(" "));
function streetWords(s) {
  return String(s || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STREET_FILLER.has(w));
}
// Does a result's street match what was typed? Every typed word must start a word of the street, so
// "Penn" matches Pennsylvania Avenue while someone is still typing.
function sameStreet(typed, street) {
  const want = streetWords(typed);
  const have = streetWords(street);
  return want.every((w) => have.some((h) => h.startsWith(w)));
}
// Does a result sit in the town typed after the first comma? Words of 3+ letters must each start a word of its
// city, county or state ("Springfield, IL" checks Springfield; two-letter state codes are left to Photon).
function sameTown(typed, p) {
  const want = String(typed || "").split(",").slice(1).join(" ").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const have = [p.city, p.county, p.district, p.locality, p.state, p.postcode, p.name].join(" ").toLowerCase().split(/[^a-z0-9]+/);
  return want.every((w) => have.some((h) => h.startsWith(w)));
}
const AREA_KEYS = new Set(["place", "boundary", "highway"]); // towns, counties, ZIPs and streets; not creeks or shops

function matchPlaces(photon, query, n = 5) {
  const { zip, num, rest } = parseQuery(query);
  const typedStreet = rest.split(",")[0];
  const ok = (p) => {
    if (zip) return p.type !== "house" && p.type !== "street" && (p.name === zip || p.postcode === zip);
    if (num) return String(p.housenumber || "").toLowerCase() === num && sameStreet(typedStreet, p.street) && sameTown(rest, p);
    return !p.housenumber && p.type !== "house" && (!p.osm_key || AREA_KEYS.has(p.osm_key)) && sameTown(rest, p);
  };
  return usPlaces({ features: (photon.features || []).filter((f) => ok(f.properties || {})) }, n);
}

function pickUSPlace(photon) {
  return usPlaces(photon, 1)[0] || null;
}

// 1-degree grid cells covering a circle; matches cell_key() in src/solventmap/air.py.
function cellsAround(lat, lon, miles) {
  const dLat = miles / 69;
  const dLon = miles / (69 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const keys = new Set();
  for (let a = Math.floor(lat - dLat); a <= Math.floor(lat + dLat); a++) {
    for (let b = Math.floor(lon - dLon); b <= Math.floor(lon + dLon); b++) keys.add(`${a}_${b}`);
  }
  return [...keys];
}

// rows: [geoid, lat, lon, tce, tce_pct, pce, pce_pct]. Nearest tract interior point.
function nearestTract(rows, lat, lon) {
  let best = null;
  let bestMiles = Infinity;
  for (const r of rows) {
    const m = milesBetween(lat, lon, r[1], r[2]);
    if (m < bestMiles) { bestMiles = m; best = r; }
  }
  if (!best) return null;
  return { geoid: best[0], county: best[0].slice(0, 5), miles: bestMiles,
    tce: best[3], tcePct: best[4], pce: best[5], pcePct: best[6] };
}

// Population percentile -> plain words. pct = share of Americans living where the level is lower.
function describePercentile(pct) {
  if (pct == null) return null;
  const p = Math.round(pct);
  if (p >= 95) return { band: "among the highest in the US", detail: `higher than where ${p}% of Americans live` };
  if (p >= 75) return { band: "higher than most of the US", detail: `higher than where ${p}% of Americans live` };
  if (p >= 25) return { band: "about average for the US", detail: `higher than where ${p}% of Americans live` };
  return { band: "lower than most of the US", detail: `lower than where ${100 - p}% of Americans live` };
}

// "Bucks" -> "Bucks County", but Louisiana parishes, Alaska boroughs and Virginia's independent cities differ.
function countyLabel(fips, name) {
  if (!name) return "this county";
  if (/(County|Parish|Borough|Census Area|Municipality|Municipio|city|City)/.test(name)) return name;
  const st = String(fips).slice(0, 2);
  if (st === "22") return `${name} Parish`;
  if (st === "02" || st === "11") return name; // Alaska areas; District of Columbia
  if (st === "72") return `${name} Municipio`;
  if (st === "51" && Number(String(fips).slice(2)) >= 510) return `the city of ${name}`;
  return `${name} County`;
}

// Ray casting: is [lon, lat] inside a GeoJSON Polygon or MultiPolygon (holes respected)?
function inRing(ring, lon, lat) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inPolygon(geometry, lon, lat) {
  const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  return polys.some(([outer, ...holes]) => inRing(outer, lon, lat) && !holes.some((h) => inRing(h, lon, lat)));
}
// Properties of every polygon in fc that contains the point.
function areasAt(fc, lat, lon) {
  return fc.features.filter((f) => f.geometry && inPolygon(f.geometry, lon, lat)).map((f) => f.properties);
}

const STATE_NAMES = { AZ: "Arizona", CA: "California", CT: "Connecticut", FL: "Florida", GA: "Georgia", IL: "Illinois",
  IN: "Indiana", KY: "Kentucky", MI: "Michigan", MO: "Missouri", NC: "North Carolina", NJ: "New Jersey", NM: "New Mexico",
  NV: "Nevada", NY: "New York", OH: "Ohio", OK: "Oklahoma", PA: "Pennsylvania", SC: "South Carolina", TN: "Tennessee", VT: "Vermont",
  WI: "Wisconsin" };

// "confirmed": a government record names TCE or PCE at the site.
// "likely": records show solvent contamination but don't name TCE or PCE (dry cleaners, "chlorinated solvents").
function confidence(layer, props) {
  if (layer === "chl") return "likely";
  if (layer === "st" && (props.kind === "dry_cleaner" || props.kind === "potential")) return "likely";
  return "confirmed";
}
// Still an issue today: open cleanups, facilities still reporting, Superfund sites still on the list.
function isCurrent(layer, props) {
  if (layer === "tri") return props.active === true || props.active === "true";
  if (layer === "sf") return !/Deleted/i.test(props.npl_status || "");
  return props.open === true || props.open === "true";
}

// ---- Time: what each record says about when a place was a source ----
// Arrays come back from map features as JSON strings, so read them either way.
const arr = (v) => (Array.isArray(v) ? v : v ? JSON.parse(v) : []);
const yearOrNull = (v) => (v == null || v === "" || v === "null" ? null : Number(v));

// The years a record covers: first and last year it was a known source, as far as the record says.
// Factories: the years they reported to EPA's Toxics Release Inventory (which began in 1987).
// Superfund: proposed for the list until deleted from it. State cases: opened until closed.
// start or end can be null when the record doesn't say.
function recordYears(layer, p) {
  if (layer === "tri") {
    const ys = arr(p.years);
    return { start: ys.length ? ys[0] : yearOrNull(p.first_year), end: isCurrent(layer, p) ? null : yearOrNull(p.last_year) };
  }
  return { start: yearOrNull(p.start), end: isCurrent(layer, p) ? null : yearOrNull(p.end) };
}

// Where a place stood in a given year:
//   "active"  - the record shows it as a source that year (reporting releases, or an open case)
//   "past"    - it had stopped reporting, or its case was closed, by then
//   "before"  - the year is earlier than its first record (it may already have been there; the record can't say)
//   "unknown" - the record has no dates that cover that year
// `latest` is the newest year in the data: in that year, today's open or closed status decides.
function statusIn(layer, p, year, latest) {
  const { start, end } = recordYears(layer, p);
  const now = isCurrent(layer, p);
  if (year >= latest) return now ? "active" : "past";
  if (start != null && year < start) return "before";
  if (end != null && year > end) return "past";
  if (start != null) return "active";
  return "unknown";
}

// Years it had been an active source by `year`, counting the first year; null without a start year.
function yearsActive(layer, p, year, latest) {
  const { start, end } = recordYears(layer, p);
  if (start == null || year < start) return null;
  const last = Math.min(year, end != null ? end : latest, latest);
  return Math.max(1, last - start + 1);
}

// TCE + PCE pounds released to air from `from` through `to` (factories only).
function airPounds(p, from, to) {
  const ys = arr(p.years);
  const lbs = arr(p.air);
  let total = 0;
  ys.forEach((y, i) => { if (y >= from && y <= to) total += Number(lbs[i]) || 0; });
  return total;
}

// Dot size (pixels at mid zoom) and opacity for a year. Bigger means more: more pounds released so far for factories,
// more years as an open case for everything else. Closed or stopped places shrink; years without records fade.
function markFor(layer, p, year, latest) {
  const status = statusIn(layer, p, year, latest);
  if (status === "past") return { status, r: 2.5, o: 0.35 };
  if (status === "before" || status === "unknown") return { status, r: 4, o: 0.4 };
  if (layer === "tri") {
    // Dot area tracks pounds released so far (radius grows with the square root), capped so the largest stay readable.
    const r = Math.min(22, 3 + Math.sqrt(airPounds(p, 0, year)) / 90);
    return { status, r, o: 0.9 };
  }
  const yrs = yearsActive(layer, p, year, latest);
  const r = yrs == null ? 5 : Math.min(10, 4 + 1.2 * Math.log2(1 + yrs));
  return { status, r, o: 0.9 };
}

// Weight of one place in the zoomed-out glow: active places count fully, stopped or closed ones barely, likely ones
// less than confirmed ones, and active factories more the more they've released (0.5x to 3x, from the dot size).
const HEAT_STATUS = { active: 1, before: 0.35, unknown: 0.35, past: 0.12 };
function heatWeight(layer, mark, conf) {
  const size = layer === "tri" && mark.status === "active" ? Math.min(3, Math.max(0.5, mark.r / 6)) : 1;
  return HEAT_STATUS[mark.status] * (conf === "confirmed" ? 1 : 0.4) * size;
}

// LISA result for a census tract (data/lisa.json from scripts/lisa.js): "cluster" when it sits in a significant
// cluster of high scores, "outlier" when it stands out above quieter neighbors, else null.
function lisaKind(lisa, geoid) {
  if (!lisa || !geoid) return null;
  if (!lisa._index) {
    lisa._index = new Map();
    for (const [g] of lisa.cluster || []) lisa._index.set(g, "cluster");
    for (const [g] of lisa.outlier || []) lisa._index.set(g, "outlier");
  }
  return lisa._index.get(geoid) || null;
}

// Basemap palettes, applied over OpenFreeMap's positron layers. Our own mid-tone colors: neutral land, muted blue
// water, parks barely green (orange and green are hard to tell apart for many people), and slate rather than black
// at night. The land stays quiet and low in chroma so the orange data marks carry the color.
const BASEMAP = {
  light: {
    land: "#ebe9e4", residential: "#e5e2dc", park: "#d9e3cf", wood: "#d6e0cc", ice: "#f5f6f6",
    water: "#aac6dd", building: "#dcd8d0", buildingLine: "#cdc8bf", aeroway: "#f3f2ef",
    path: "#f6f5f2", minor: "#ffffff", major: "#ffffff", motorway: "#fdfcfa", casing: "#cbc6bc", rail: "#c6c1b8",
    boundary: "#9a968f", label: "#3c4043", labelMinor: "#6b6b6b", labelHalo: "#ffffff", waterLabel: "#3f6a94",
  },
  dark: {
    land: "#2c3440", residential: "#2f3743", park: "#2f3d3b", wood: "#2e3c3a", ice: "#38424e",
    water: "#1c2532", building: "#353e4b", buildingLine: "#3e4856", aeroway: "#333c48",
    path: "#353e4b", minor: "#3c4553", major: "#4a5465", motorway: "#59647a", casing: "#2c3440", rail: "#46505e",
    boundary: "#6d7887", label: "#d3d9e1", labelMinor: "#99a3b0", labelHalo: "#2c3440", waterLabel: "#88a4c6",
  },
};
const BASEMAP_ROLES = [
  [/^background$/, { "background-color": "land" }],
  [/^park$/, { "fill-color": "park" }],
  [/^landcover_wood$/, { "fill-color": "wood" }],
  [/^landcover_(ice_shelf|glacier)$/, { "fill-color": "ice" }],
  [/^landuse_residential$/, { "fill-color": "residential" }],
  [/^water$/, { "fill-color": "water" }],
  [/^waterway$/, { "line-color": "water" }],
  [/^building$/, { "fill-color": "building", "fill-outline-color": "buildingLine" }],
  [/^aeroway-area$/, { "fill-color": "aeroway" }],
  [/^aeroway-(taxiway|runway|runway-casing)$/, { "line-color": "aeroway" }],
  [/^road_area_pier$/, { "fill-color": "land" }],
  [/^road_pier$/, { "line-color": "land" }],
  [/^highway_path$/, { "line-color": "path" }],
  [/^highway_minor$/, { "line-color": "minor" }],
  [/_casing$/, { "line-color": "casing" }],
  [/^highway_major_(inner|subtle)$/, { "line-color": "major" }],
  [/^(tunnel_)?highway_motorway_(bridge_)?(inner|subtle)$|^tunnel_motorway_inner$/, { "line-color": "motorway" }],
  [/^railway(_transit|_service)?$/, { "line-color": "rail" }],
  [/^railway.*_dashline$/, { "line-color": "land" }],
  [/^boundary_/, { "line-color": "boundary" }],
  [/^water(way_line|_name_(point|line))_label$/, { "text-color": "waterLabel", "text-halo-color": "labelHalo" }],
  [/^(highway-name-|airport$)/, { "text-color": "labelMinor", "text-halo-color": "labelHalo" }],
  [/^label_/, { "text-color": "label", "text-halo-color": "labelHalo" }],
];
// The paint colors to set on one basemap layer for "light" or "dark", or null if we leave it alone.
function basemapPaint(layerId, mode) {
  const pal = BASEMAP[mode];
  for (const [re, props] of BASEMAP_ROLES) {
    if (re.test(layerId)) return Object.fromEntries(Object.entries(props).map(([k, key]) => [k, pal[key]]));
  }
  return null;
}
// A whole style recolored (used when the basemap first loads).
function recolorBasemap(style, mode) {
  return { ...style, layers: style.layers.map((l) => {
    const paint = basemapPaint(l.id, mode);
    return paint ? { ...l, paint: { ...l.paint, ...paint } } : l;
  }) };
}

// The message someone can send a relative: the town and state (never the street), the level and score, a short
// caveat and the site's address. Nothing more, so it reads at a glance.
function shareText({ area, level, score, url }) {
  const name = level[0].toUpperCase() + level.slice(1);
  const text = `Parkinson's Risk Factor Map: ${area || "my area"}. Concern level: ${name}, ${Math.min(score, 99)} of 100 (not a chance of getting Parkinson's).`;
  return { title: "Parkinson's Risk Factor Map", text, url };
}

// Open every closed <details> around an element, so a link into a folded section shows it.
function openAround(node) {
  for (let n = node; n; n = n.parentElement) if (n.tagName === "DETAILS") n.open = true;
}

// Light or dark for a theme choice ("auto", "light" or "dark") and the device's setting.
function resolveTheme(choice, systemDark) {
  if (choice === "light" || choice === "dark") return choice;
  return systemDark ? "dark" : "light";
}

// Over the years someone lived nearby: "active" if the record shows it active in any of them, else "unknown" if
// any year isn't covered by the record, else "past" (closed or stopped before they arrived).
function statusDuring(layer, p, from, to, latest) {
  let sawUnknown = false;
  for (let y = from; y <= to; y++) {
    const s = statusIn(layer, p, y, latest);
    if (s === "active") return "active";
    if (s !== "past") sawUnknown = true;
  }
  return sawUnknown ? "unknown" : "past";
}

// One plain sentence on a place's history, from what its record says.
function historyText(layer, p, latest) {
  const { start, end } = recordYears(layer, p);
  if (layer === "tri") {
    const ys = arr(p.years);
    const first = ys[0];
    const last = ys[ys.length - 1];
    const all = ys.length === last - first + 1;
    const since = first === 1987 ? "1987 (the first year of reporting)" : String(first);
    const span = first === last ? `in ${first} only` : all ? `every year from ${since} to ${last}` : `in ${ys.length} years between ${since} and ${last}`;
    return `Reported to EPA ${span}${isCurrent(layer, p) ? ", and still reporting" : ""}.`;
  }
  if (layer === "sf") {
    if (start == null) return "Not on EPA's Superfund list with dates; cleaned up under a separate agreement with EPA.";
    const parts = [`Proposed for the Superfund list in ${start}`];
    if (p.built != null && p.built !== "null") parts.push(`cleanup systems built by ${p.built}`);
    parts.push(end != null ? `taken off the list in ${end}` : "still on the list");
    return `${parts.join("; ")}.`;
  }
  const open = isCurrent(layer, p);
  if (start != null && open) return `Case opened in ${start} and still open (${latest - start + 1} years).`;
  if (start != null && end != null) {
    return end === start ? `Case opened and closed in ${start}.` : `Case opened in ${start} and closed in ${end}.`;
  }
  if (start != null) return `Case opened in ${start}; now closed.`;
  if (end != null) return `Closed in ${end}. The record doesn't say when the case began.`;
  return open ? "Still open. The record doesn't say when the case began." : "Closed. The record doesn't give dates.";
}

// What a place was doing during the years someone lived nearby, in a sentence.
function duringText(layer, p, from, to, latest) {
  const s = statusDuring(layer, p, from, to, latest);
  const { start } = recordYears(layer, p);
  if (s === "active") {
    // Name only the years the record covers, not every year someone gave.
    const on = [];
    for (let y = from; y <= to; y++) if (statusIn(layer, p, y, latest) === "active") on.push(y);
    const a = on[0];
    const b = on[on.length - 1];
    const span = a === b ? String(a) : `${a} to ${b}`;
    const earlier = a > from;
    if (layer === "tri") {
      const lbs = Math.round(airPounds(p, a, b));
      const what = lbs > 0 ? `it reported releasing ${new Intl.NumberFormat("en-US").format(lbs)} lb of TCE and PCE into the air`
        : "it reported using TCE or PCE, with no air release reported";
      const note = earlier && a === 1987 ? " Reporting began in 1987, so earlier years aren't recorded." : "";
      return `While you lived here: ${what} (${span}).${note}`;
    }
    if (layer === "sf") {
      return `While you lived here: on EPA's Superfund list (${span}).` +
        (earlier ? " The contamination was there before it was listed, but the record doesn't say since when." : "");
    }
    return `While you lived here: an open cleanup case (${span}).` +
      (earlier ? ` Contamination found in ${a} may have been there earlier.` : "");
  }
  if (s === "past") return "Stopped or closed before you lived here.";
  if (start != null && start > to) {
    return layer === "tri"
      ? `It first reported to EPA in ${start}, after you lived here. Reporting began in 1987, and it may have used ` +
        "these solvents earlier without reporting."
      : `Its record starts in ${start}, after you lived here. Contamination found then may have been there earlier.`;
  }
  return "The record doesn't say whether it was active while you lived here.";
}

// ---- Concern level for a searched place ----
// Not a chance of getting Parkinson's: nobody can compute that from records. It's how much the records show around a
// place (air, water, ground and nearby sources), as points, ranked against where Americans live today.
// The same function scores every census tract at build time (scripts/calibrate.js), so the page and the national
// ranking can't drift apart.

const CONCERN_MILES = 3; // sites farther than this add nothing
const LEVELS = ["no", "low", "mild", "moderate", "high", "critical"];

// Outdoor air: nothing below the 75th percentile (ordinary background), rising toward the top of the country.
function airPoints(pct) {
  if (pct == null || pct < 75) return 0;
  // The 2025 Medicare study found about 10% higher risk from the lowest to the highest areas: a real but modest
  // difference, so even the top of the country adds less than a confirmed site next door.
  return ((pct - 75) / 25) ** 2;
}

// How much a nearby place counts at a distance: about 1 right next door, 0.4 at half a mile, 0.14 at a mile.
// Vapor and air thin out fast; groundwater can travel farther, which the 3-mile reach allows for.
function distanceWeight(miles) {
  return 1 / (1 + (miles / 0.4) ** 2);
}

// How big a source a place is, before distance and status.
function sourceSize(kind, p, span, latest) {
  if (kind === "tri") {
    let lbs = 0;
    if (span) {
      let n = 0;
      for (let y = span.from; y <= span.to; y++) if (statusIn("tri", p, y, latest) === "active") n++;
      lbs = n ? airPounds(p, span.from, span.to) / n : 0;
    }
    if (!lbs) { // today, or a place that wasn't active then: its average year on record
      const ys = arr(p.years);
      lbs = ys.length ? airPounds(p, 0, 9999) / ys.length : 0;
      if (!span && isCurrent("tri", p)) lbs = airPounds(p, latest, latest) || lbs;
    }
    return 0.5 + Math.min(2.5, Math.sqrt(lbs) / 50);
  }
  if (kind === "sf") return 2 + (p.vapor === true || p.vapor === "true" ? 0.5 : 0);
  if (p.kind === "urgent") return 2;
  if (p.kind === "dry_cleaner" || p.kind === "chlorinated") return 0.8;
  const yes = (v) => v === true || v === "true";
  return 1 + (yes(p.indoor_air) || yes(p.vapor) ? 0.5 : 0) + (yes(p.drinking_water) ? 0.5 : 0);
}

const STATUS_WEIGHT = { active: 1, unknown: 0.4, before: 0.4, past: 0.2 };

// nearby: findNearby() results within CONCERN_MILES. tract: nearestTract() or null. water: the county's entry from
// water_by_county.json or null. plumes: mapped groundwater areas containing the point. span: years lived, or null
// for today. Returns points by pathway, the places that count most, and whether there's a direct pathway.
function concernPoints({ nearby = [], tract = null, water = null, plumes = [], span = null, latest }) {
  const air = tract ? airPoints(tract.tcePct) + 0.5 * airPoints(tract.pcePct) : 0;

  let waterPts = 0;
  for (const s of (water && water.systems) || []) {
    const base = s.type === "community" ? 0.5 : 0.15; // a county link is loose, so these stay small
    if (span) waterPts += s.first_year <= span.to && s.last_year >= span.from ? base : 0;
    else waterPts += s.open ? base : base * 0.25;
  }
  waterPts = Math.min(1, waterPts);

  const ground = plumes.length ? 2 : 0;

  let raw = 0;
  let direct = ground > 0;
  const top = [];
  for (const item of nearby) {
    if (item.miles > CONCERN_MILES) continue;
    const status = span ? statusDuring(item.kind, item.props, span.from, span.to, latest)
      : statusIn(item.kind, item.props, latest, latest);
    const conf = confidence(item.kind, item.props) === "confirmed" ? 1 : item.kind === "chl" ? 0.4 : 0.5;
    const pts = conf * STATUS_WEIGHT[status] * sourceSize(item.kind, item.props, span, latest) * distanceWeight(item.miles);
    raw += pts;
    top.push({ item, pts, status });
    if (status === "active" && item.miles <= 0.25 && (conf === 1 || item.props.kind === "urgent")) direct = true;
  }
  // Many small sources add up, but not without limit: a dense city block shouldn't outrank a plume underfoot.
  const sites = 4 * (1 - Math.exp(-raw / 4));
  top.sort((a, b) => b.pts - a.pts);
  const total = air + waterPts + ground + sites;
  return { total, air, water: waterPts, ground, sites, direct, top: top.slice(0, 3) };
}

// breaks: totals at each 0.1% of the US population, lowest first (from calibrate.js). Score 0-100 = the share of
// Americans living where the total is lower. Level: by score, but each step up also needs enough on the record.
function concernLevel(result, breaks) {
  const t = result.total;
  let lo = 0;
  let hi = breaks.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (breaks[mid] < t) lo = mid + 1; else hi = mid; }
  const score = t < 0.05 ? 0 : Math.min(100, Math.round((100 * lo) / (breaks.length - 1)));
  let i = score < 50 ? 0 : score < 80 ? 1 : score < 92 ? 2 : score < 97 ? 3 : score < 99.5 ? 4 : 5;
  if (t < 0.1) i = 0;
  if (i >= 3 && t < 1) i = 2; // moderate needs at least a point of evidence
  if (i >= 4 && t < 2) i = 3; // high needs two
  // ...and high needs local evidence: county water and tract air are regional, so alone they stop at moderate.
  if (i >= 4 && result.sites + result.ground < 1) i = 3;
  if (i === 5 && !result.direct) i = 4; // critical needs a direct pathway: a plume underfoot or an active source next door
  return { score, level: LEVELS[i] };
}

// State FIPS code -> name, for saying when a state's own records aren't on the map yet.
const FIPS_STATES = {
  "01": "Alabama", "02": "Alaska", "04": "Arizona", "05": "Arkansas", "06": "California", "08": "Colorado", "09": "Connecticut",
  "10": "Delaware", "11": "the District of Columbia", "12": "Florida", "13": "Georgia", "15": "Hawaii", "16": "Idaho",
  "17": "Illinois", "18": "Indiana", "19": "Iowa", "20": "Kansas", "21": "Kentucky", "22": "Louisiana", "23": "Maine",
  "24": "Maryland", "25": "Massachusetts", "26": "Michigan", "27": "Minnesota", "28": "Mississippi", "29": "Missouri",
  "30": "Montana", "31": "Nebraska", "32": "Nevada", "33": "New Hampshire", "34": "New Jersey", "35": "New Mexico",
  "36": "New York", "37": "North Carolina", "38": "North Dakota", "39": "Ohio", "40": "Oklahoma", "41": "Oregon",
  "42": "Pennsylvania", "44": "Rhode Island", "45": "South Carolina", "46": "South Dakota", "47": "Tennessee", "48": "Texas",
  "49": "Utah", "50": "Vermont", "51": "Virginia", "53": "Washington", "54": "West Virginia", "55": "Wisconsin",
  "56": "Wyoming", "60": "American Samoa", "66": "Guam", "69": "the Northern Mariana Islands", "72": "Puerto Rico",
  "78": "the US Virgin Islands",
};
const COVERED_FIPS = new Set(["04", "06", "12", "13", "18", "26", "29", "34", "35", "36", "37", "47", "50", "55"]);
// States whose cleanup lists don't record chemicals: only their dry cleaners (and, in Nevada, records that name
// TCE or PCE) are on the map.
const PARTIAL_FIPS = new Set(["09", "17", "21", "32", "39", "40", "42", "45"]);
// County FIPS -> { name, covered, partial } for the state, or null if unknown.
// "An Indiana", "A New York": the article that goes before a state's name at the start of a sentence.
function aState(code) {
  const name = STATE_NAMES[code] || code;
  return `${/^[AEIOU]/.test(name) ? "An" : "A"} ${name}`;
}
function stateCoverage(countyFips) {
  const st = String(countyFips || "").slice(0, 2);
  if (!FIPS_STATES[st]) return null;
  return { name: FIPS_STATES[st], covered: COVERED_FIPS.has(st), partial: PARTIAL_FIPS.has(st) };
}

const chemList = (c) => (Array.isArray(c) ? c : JSON.parse(c || "[]")).join(" and ");
// What each state's record actually says. Each sentence follows the source's own wording, so it never claims more
// (or less) than the state does.
function andList(s) {
  const parts = s.split(", ");
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : s;
}
const CLEANUP_TEXT = {
  NV: (p, c) => `A Nevada cleanup case. The state's description of the contamination mentions ${c}.`,
  NM: (p, c) => (p.detail.startsWith("Superfund")
    ? `A New Mexico state Superfund site that lists ${c} as a contaminant of concern.`
    : `A New Mexico voluntary cleanup site whose recorded contamination includes ${c}.`),
  GA: (p, c) => `A site on Georgia's list of hazardous substance releases. Its state summary lists ${c} among the ` +
    "regulated substances there.",
  AZ: (p, c) => `An Arizona voluntary cleanup site that lists ${c} as a contaminant of concern.`,
  MO: (p, c) => (p.found_in ? `A Missouri cleanup site. State records list ${c} in ${andList(p.found_in)} here.`
    : `A Missouri cleanup site whose state records list ${c}.`),
};
// Dry cleaners: which list each state's record comes from, in that state's own terms.
const DRY_TEXT = {
  AZ: "A dry cleaner in Arizona's voluntary cleanup program. ",
  CT: "A dry cleaner on Connecticut's list of contaminated or possibly contaminated sites. ",
  IL: "A dry cleaner in Illinois's voluntary cleanup program. ",
  KY: "A former dry cleaner on Kentucky's brownfield list, with dry-cleaning chemicals noted. ",
  NV: "A dry cleaner where Nevada's cleanup records list a solvent release. ",
  OH: "A dry cleaner in Ohio's voluntary cleanup program. ",
  OK: "A former dry cleaner in Oklahoma's brownfield program. ",
  PA: "A dry cleaner in Pennsylvania's Land Recycling cleanup program. ",
  SC: "A dry cleaner ranked for cleanup by South Carolina's dry-cleaner cleanup fund. ",
  WI: "A dry cleaner where Wisconsin paid to clean up dry-cleaning solvent. ",
};
const STATE_KIND = {
  cleanup: (p) => (CLEANUP_TEXT[p.state] || ((q, c) => `${aState(q.state)} cleanup site whose records list ${c}.`))(
    p, chemList(p.chems)),
  potential: (p) => (p.state === "CA"
    ? `A California cleanup case that lists ${chemList(p.chems)} as a potential contaminant of concern. ` +
      "The record doesn't say whether it was found."
    : `A New York cleanup site where ${chemList(p.chems)} is listed among the wastes known or thought to be there. ` +
      "The record doesn't say which."),
  urgent: (p) => p.drinking_water
    ? `${STATE_NAMES[p.state]} flagged ${chemList(p.chems)} in a drinking water well here as an urgent case.`
    : `${STATE_NAMES[p.state]} flagged ${chemList(p.chems)} vapor getting into a building here as an urgent case.`,
  dry_cleaner: (p) => (DRY_TEXT[p.state] ||
    `A dry cleaner where ${STATE_NAMES[p.state]} confirmed contamination from dry-cleaning solvent. `) +
    "Most dry cleaners used PCE, but the record doesn't name the chemical.",
  health: (p) => `${STATE_NAMES[p.state]} health officials reviewed possible exposure at this site and list ` +
    `${chemList(p.chems)} among the chemicals involved.`,
  chlorinated: (p) => `${aState(p.state)} contaminated site that lists ` +
    `${{ IN: "chlorinated compounds", MI: "chlorinated volatile organic compounds" }[p.state] || "chlorinated solvents"}` +
    ", a chemical group that " +
    "includes TCE and PCE. The record doesn't say which ones.",
};

if (typeof module !== "undefined") {
  module.exports = { milesBetween, findNearby, describeDistance, pickUSPlace, usPlaces, parseQuery, matchPlaces, openAround, cellsAround, nearestTract, describePercentile,
    countyLabel, inPolygon, areasAt, STATE_NAMES, aState, STATE_KIND, stateCoverage, confidence, isCurrent,
    recordYears, statusIn, yearsActive, airPounds, markFor, heatWeight, lisaKind, shareText, resolveTheme, BASEMAP, basemapPaint, recolorBasemap, statusDuring, historyText, duringText,
    CONCERN_MILES, LEVELS, airPoints, distanceWeight, sourceSize, concernPoints, concernLevel };
}
