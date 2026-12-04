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
function pickUSPlace(photon) {
  const f = (photon.features || []).find((x) => US_CODES.has((x.properties || {}).countrycode));
  if (!f) return null;
  const p = f.properties;
  const parts = [p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street || p.name, p.city || p.county, p.state, p.postcode];
  const label = [...new Set(parts.filter(Boolean))].join(", ");
  return { label, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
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
  module.exports = { milesBetween, findNearby, describeDistance, pickUSPlace, cellsAround, nearestTract, describePercentile,
    countyLabel, inPolygon, areasAt, STATE_NAMES, aState, STATE_KIND, stateCoverage, confidence, isCurrent };
}
