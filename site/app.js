"use strict";
/* global maplibregl, findNearby, describeDistance, pickUSPlace, cellsAround, nearestTract, describePercentile, countyLabel, areasAt, STATE_NAMES, aState, STATE_KIND, stateCoverage, confidence, isCurrent, statusIn, markFor, heatWeight, lisaKind, resolveTheme, statusDuring, historyText, duringText,
  CONCERN_MILES, LEVELS, concernPoints, concernLevel */

// Page colors live in style.css and change with the theme, so read them fresh whenever they're needed.
const cssVar = (name) => getComputedStyle(document.body).getPropertyValue(name).trim();
const surface = () => cssVar("--surface-1");
// Two kinds of marks, one color: confirmed is a filled dot, likely is a ring. Source details live in the popups.
const siteColor = () => cssVar("--series-2");
const plumeColor = () => cssVar("--series-3");
const LABEL = { confirmed: "Confirmed TCE/PCE", likely: "Likely TCE/PCE" };
const SHOW_FIRST = 12;
const FIRST_YEAR = 1970; // the slider's left end; records before the 1980s are rare
let LATEST = 2024; // newest year in the data; replaced from meta.json
let mapYear = null; // the year the map shows; null until the data loads
const STATUS_WORDS = { active: "active", past: "stopped or closed by then", before: "not yet in the records",
  unknown: "not covered by the records" };

// Theme: Auto follows the device; Light or Dark is the visitor's pick (theme.js applies a saved pick before paint).
const SCHEME = window.matchMedia("(prefers-color-scheme: dark)");
const themeChoice = () => document.documentElement.dataset.theme || "auto";
const isDark = () => resolveTheme(themeChoice(), SCHEME.matches) === "dark";
const ink = () => cssVar("--text-primary");
const basemap = () => `https://tiles.openfreemap.org/styles/${isDark() ? "dark" : "positron"}`;
// One orange ramp for the glow: denser records read darker on a light map and brighter on a dark one.
const heatColor = () => ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(244,114,48,0)",
  ...(isDark()
    ? [0.08, "rgba(110,44,11,0.55)", 0.25, "rgba(179,77,23,0.75)", 0.5, "rgba(243,149,79,0.85)", 0.75, "rgba(251,196,155,0.9)", 1, "rgba(253,227,207,0.95)"]
    : [0.08, "rgba(253,227,207,0.55)", 0.25, "rgba(251,196,155,0.75)", 0.5, "rgba(243,149,79,0.85)", 0.75, "rgba(209,96,36,0.9)", 1, "rgba(110,44,11,0.95)"])];
// Cluster wash: flat gray wherever cluster tracts are, nothing elsewhere.
const lisaColor = () => ["step", ["heatmap-density"], "rgba(0,0,0,0)", 0.06,
  isDark() ? "rgba(239,239,239,0.13)" : "rgba(25,25,25,0.16)"];
// Zoomed out, dots blend into a glow (a weighted heatmap); zoomed in, they separate into individual places.
const BLEND_FROM = 6.5; // dots start to appear
const BLEND_TO = 8.5; // the glow is gone
let shownBasemap = basemap();
const map = new maplibregl.Map({
  container: "map",
  style: shownBasemap, // follows the device's light or dark setting, like the page

  center: [-96, 38.5],
  zoom: window.innerWidth < 600 ? 2.6 : 3.4,
  attributionControl: { compact: true },
  cooperativeGestures: window.matchMedia("(pointer: coarse)").matches, // two fingers to pan on phones, so the page still scrolls
});
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const $ = (id) => document.getElementById(id);

// Theme switch. Changing it (or the device setting, under Auto) restyles the page at once and the map once it's up.
let onThemeChange = () => {};
for (const input of document.querySelectorAll('input[name="theme"]')) {
  input.checked = input.value === themeChoice();
  input.addEventListener("change", () => {
    const t = input.value;
    if (t === "auto") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
    try { if (t === "auto") localStorage.removeItem("theme"); else localStorage.setItem("theme", t); } catch (e) { /* not saved */ }
    onThemeChange();
  });
}
SCHEME.addEventListener("change", () => onThemeChange());

// All data-driven text goes in with textContent, never innerHTML.
function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function line(box, key, val) {
  const p = el("div");
  p.append(el("span", key + ": ", "k"), document.createTextNode(val));
  box.append(p);
}
const list = (v) => (Array.isArray(v) ? v : JSON.parse(v || "[]"));
const chemWords = (c) => list(c).join(" and ");
const pounds = (n) => `${fmt.format(n)} lb`;

function triPopup(p) {
  const box = el("div");
  box.append(el("h3", p.name));
  line(box, "Where", `${p.city || ""}, ${p.state || ""}`);
  line(box, "Chemicals", chemWords(p.chems));
  if (p.tce_air_lbs_total) line(box, "TCE to air", `${pounds(p.tce_air_lbs_total)} since ${p.first_year}, ${pounds(p.tce_air_lbs_last)} in ${p.last_year}`);
  if (p.pce_air_lbs_total) line(box, "PCE to air", `${pounds(p.pce_air_lbs_total)} since ${p.first_year}, ${pounds(p.pce_air_lbs_last)} in ${p.last_year}`);
  if (p.sector) line(box, "Industry", p.sector);
  box.append(el("p", historyText("tri", p, LATEST)));
  return box;
}
function sfPopup(p) {
  const box = el("div");
  box.append(el("h3", p.name));
  line(box, "Where", `${p.city || ""}, ${p.state || ""}`);
  line(box, "Chemicals", chemWords(p.chems));
  line(box, "Found in", list(p.media).join(", "));
  line(box, "Status", p.npl_status || "");
  if (p.latest_decision_fy) line(box, "Latest cleanup decision", String(p.latest_decision_fy));
  line(box, "EPA ID", p.epa_id);
  box.append(el("p", historyText("sf", p, LATEST)));
  return box;
}
function stateStatus(p) {
  if (p.kind === "urgent") return p.open ? "Still being addressed, per the state's records." : "The state lists the building or well as addressed.";
  if (p.kind === "dry_cleaner") return `Status: ${p.status[0].toLowerCase()}${p.status.slice(1)}.`;
  if (p.kind === "chlorinated" && p.state === "MI") return `State's risk rating: ${p.status}.`;
  if (p.kind === "health") return "";
  return `Status: ${p.status}.`;
}
function stateNotes(p) {
  const notes = [];
  const site = p.kind === "cleanup" || p.kind === "health" || p.kind === "potential";
  const concern = p.kind === "potential" ? "a possible concern" : "a concern";
  if (site && p.indoor_air) notes.push(`Indoor air is listed as ${concern}, which means vapor getting into buildings.`);
  else if (site && p.vapor) notes.push(`Soil vapor is listed as ${concern}; vapor can move into nearby buildings.`);
  if (site && p.drinking_water) notes.push(`Groundwater used for drinking water is listed as ${concern}.`);
  if (p.kind === "chlorinated" && p.detail && p.state === "VT") notes.push(`Source: ${p.detail.toLowerCase()}.`);
  return notes;
}
function recordLink(p) {
  const text = { CA: "State record", FL: "State documents", VT: "State record", MI: "Michigan's site map",
    GA: "State site summary (PDF)", MO: "State record", WI: "State record", CT: "State record",
    OK: p.url.endsWith(".pdf") ? "State brownfield certificate (PDF)" : null,
    TN: "Tennessee's health reports on these sites",
    IN: p.url.startsWith("https://ecm.idem.in.gov/") ? "Land-use restriction document" : null,
    NY: `Look up site ${p.id} in DEC's database` }[p.state];
  if (!p.url) return el("span", "");
  const a = el("a", text || "About this state program");
  a.href = p.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function stPopup(p) {
  const box = el("div");
  box.append(el("h3", p.name || "Unnamed site"));
  line(box, "Where", [p.city, p.state].filter(Boolean).join(", "));
  box.append(el("p", STATE_KIND[p.kind](p)));
  if (stateStatus(p)) box.append(el("p", stateStatus(p)));
  for (const n of stateNotes(p)) box.append(el("p", n));
  box.append(el("p", historyText(p.kind === "chlorinated" ? "chl" : "st", p, LATEST)));
  box.append(recordLink(p));
  return box;
}
const POPUP = { tri: triPopup, sf: sfPopup, st: stPopup, chl: stPopup };
// When the map shows a past year, say where the place stood that year.
function withYear(layer, p, box) {
  if (mapYear != null && mapYear < LATEST) {
    box.append(el("p", `In ${mapYear}: ${STATUS_WORDS[statusIn(layer, p, mapYear, LATEST)]}.`, "when"));
  }
  return box;
}
// Popups and cards open with the plain label, so the source never has to be decoded from a color.
function withLabel(layer, props, box) {
  box.prepend(el("p", LABEL[confidence(layer, props)], `tag ${confidence(layer, props)}`));
  return box;
}

function plumePopup(p) {
  const box = el("div");
  box.append(el("h3", "Mapped groundwater contamination"));
  box.append(el("p", `New Jersey has mapped groundwater here with ${chemWords(p.chems)} above state standards.`));
  if (p.name) line(box, "Source", p.name);
  if (p.since) line(box, "Mapped since", String(p.since));
  return box;
}

// Plain-language card for the results list.
function card(item, span) {
  const p = item.props;
  const li = el("li", null, "card");
  const h = el("h3");
  const conf = confidence(item.kind, p);
  h.append(el("span", null, `dot ${conf}`), document.createTextNode(p.name || "Unnamed site"));
  li.append(h, el("p", [LABEL[conf], describeDistance(item.miles), [p.city, p.state].filter(Boolean).join(", ")]
    .filter(Boolean).join(" · "), "dist"));
  if (item.kind === "tri") {
    const lbs = (p.tce_air_lbs_last || 0) + (p.pce_air_lbs_last || 0);
    const total = (p.tce_air_lbs_total || 0) + (p.pce_air_lbs_total || 0);
    li.append(el("p", lbs > 0
      ? `A facility that reported releasing ${chemWords(p.chems)} into the air: ${pounds(lbs)} in ${p.last_year}.`
      : `A facility that reported ${chemWords(p.chems)} to EPA, with no air release in ${p.last_year}` +
        (total > 0 ? ` (${pounds(total)} since ${p.first_year}).` : ".")));
    li.append(el("p", historyText("tri", p, LATEST), "status"));
  } else if (item.kind === "st" || item.kind === "chl") {
    li.append(el("p", STATE_KIND[p.kind](p)));
    if (stateStatus(p)) li.append(el("p", stateStatus(p), "status"));
    for (const n of stateNotes(p)) li.append(el("p", n, "status"));
    li.append(el("p", historyText(item.kind, p, LATEST), "status"));
    const link = el("p", null, "status");
    link.append(recordLink(p));
    li.append(link);
  } else {
    li.append(el("p", `A Superfund cleanup site where EPA found ${chemWords(p.chems)} in ${list(p.media).join(", ").toLowerCase()}.`));
    if (p.vapor) li.append(el("p", "EPA's records list soil gas, air or buildings, which means vapor getting into buildings was a concern here.", "status"));
    else if (p.groundwater) li.append(el("p", "Groundwater was affected. If you're on a private well nearby, a well test is a good idea.", "status"));
    li.append(el("p", historyText("sf", p, LATEST), "status"));
  }
  if (span) li.insertBefore(el("p", duringText(item.kind, p, span.from, span.to, LATEST), "when"), li.children[2]);
  const btn = el("button", "Show on map", "show");
  btn.type = "button";
  btn.addEventListener("click", () => {
    map.flyTo({ center: item.coords, zoom: Math.max(map.getZoom(), 13) });
    popup.setLngLat(item.coords).setDOMContent(withYear(item.kind, p, withLabel(item.kind, p, POPUP[item.kind](p)))).addTo(map);
    $("map").scrollIntoView({ behavior: "smooth", block: "center" });
  });
  li.append(btn);
  return li;
}


// ---- "Your area": modelled outdoor air and drinking water, loaded only when someone searches ----
const cellCache = new Map();
let cellIndex = null;
async function loadCell(key) {
  cellIndex = cellIndex || fetch("data/air/index.json").then((r) => r.json()).then((keys) => new Set(keys));
  if (!(await cellIndex).has(key)) return [];
  if (!cellCache.has(key)) {
    cellCache.set(key, fetch(`data/air/${key}.json`).then((r) => (r.ok ? r.json() : [])).catch(() => []));
  }
  return cellCache.get(key);
}
let waterPromise = null;
// LISA clusters (data/lisa.json), fetched the first time a search, the map toggle or the explainer needs them.
let lisaPromise = null;
$("concern-how").addEventListener("toggle", (e) => { if (e.target.open) loadLisa().catch(() => {}); });
function loadLisa() {
  lisaPromise = lisaPromise || fetch("data/lisa.json").then((r) => r.json()).then((lisa) => {
    $("lisa-share").textContent = `Today about ${lisa.cluster_share}% of Americans live in a cluster tract, and ` +
      `${lisa.outlier.length} tracts stand out from their neighbors.`;
    return lisa;
  });
  return lisaPromise;
}

function loadWater() {
  waterPromise = waterPromise || fetch("data/water_by_county.json").then((r) => r.json());
  return waterPromise;
}

function airCard(tract) {
  const c = el("div", null, "card area-card");
  c.append(el("h3", "Outdoor air (EPA estimate)"));
  if (!tract || tract.miles > 25) {
    c.append(el("p", "EPA has no outdoor air estimate for this location."));
    return c;
  }
  for (const [chem, pct] of [["TCE", tract.tcePct], ["PCE", tract.pcePct]]) {
    const d = describePercentile(pct);
    if (!d) continue;
    const p = el("p");
    p.append(el("strong", `${chem}: ${d.band}`), document.createTextNode(` (${d.detail}).`));
    c.append(p);
  }
  c.append(el("p", "These are EPA computer estimates of the 2020 yearly average for your census tract, not measurements, " +
    "and they don't cover earlier years. " +
    "In the 2025 study of older Americans, Parkinson's risk was about 10% higher in the areas with the most outdoor TCE " +
    "than in those with the least.", "status"));
  return c;
}

function waterCard(entry, fips, span) {
  const c = el("div", null, "card area-card");
  c.append(el("h3", "Drinking water"));
  const systems = entry ? entry.systems : [];
  const where = countyLabel(fips, entry && entry.name);
  if (!systems.length) {
    c.append(el("p", `No public water system serving ${where} has broken the federal TCE or PCE limit, as far as EPA records show.`));
    c.append(el("p", "Lower levels can still show up in your utility's yearly water report. Private wells aren't tracked; " +
      "a certified lab can test yours.", "status"));
    return c;
  }
  c.append(el("p", `${systems.length} public water ${systems.length === 1 ? "system" : "systems"} serving ${where} ` +
    `went over the federal TCE or PCE limit at some point. That doesn't mean your water comes from ${systems.length === 1 ? "it" : "one of them"}.`));
  const ul = el("ul", null, "systems");
  for (const s of systems.slice(0, 8)) {
    const li = el("li");
    li.append(el("strong", s.name));
    const years = s.first_year === s.last_year ? `in ${s.first_year}` : `between ${s.first_year} and ${s.last_year}`;
    const bits = [`${s.type} water system`, `${chemWords(s.chems)} over the limit ${years}`];
    if (s.pop) bits.push(`serves about ${fmt.format(s.pop)} people`);
    bits.push(s.open ? "not yet marked resolved" : "since resolved");
    if (!s.active) bits.push("no longer operating");
    if (span && s.first_year <= span.to && s.last_year >= span.from) bits.push("including years you lived here");
    li.append(document.createTextNode(`: ${bits.join("; ")}.`));
    ul.append(li);
  }
  c.append(ul);
  if (systems.length > 8) c.append(el("p", `And ${systems.length - 8} more.`, "status"));
  c.append(el("p", "Your bill or your utility's website names your water system. Its yearly water report shows current TCE " +
    "and PCE levels.", "status"));
  return c;
}

function plumeCard(areas) {
  const c = el("div", null, "card area-card plume-card");
  c.append(el("h3", "Groundwater under this spot"));
  const chems = [...new Set(areas.flatMap((a) => list(a.chems)))].sort();
  c.append(el("p", `This location is inside ${areas.length === 1 ? "an area" : `${areas.length} areas`} where New Jersey has ` +
    `mapped groundwater with ${chems.join(" and ")} above state standards. The state restricts using that groundwater ` +
    "for drinking until it's cleaned up."));
  const names = areas.map((a) => a.name).filter(Boolean).slice(0, 3);
  if (names.length) c.append(el("p", `Traced to: ${names.join("; ")}.`, "status"));
  c.append(el("p", "Public water is tested separately (see Drinking water). If you have a private well, test it. " +
    "If the groundwater is shallow, solvent vapor can also rise into basements; ask the NJ DEP whether vapor was checked nearby.", "status"));
  return c;
}

let plumesPromise = null;
function plumesAt(place) {
  // Only New Jersey has mapped plumes so far; skip the download elsewhere.
  if (place.lat < 38.8 || place.lat > 41.4 || place.lon < -75.6 || place.lon > -73.8) return Promise.resolve([]);
  plumesPromise = plumesPromise || fetch("data/nj_plumes.geojson").then((r) => r.json());
  return plumesPromise.then((fc) => areasAt(fc, place.lat, place.lon));
}

// ---- Concern level ----
let concernTable = null; // national ranking from data/concern.json
const LEVEL_TEXT = {
  no: "Nothing on the record here beyond the low background found across most of the country.",
  low: "A little on the record nearby, mostly small, far off or closed. Most Americans live at this level or lower.",
  mild: "Some records nearby. Worth a look at your water report, and a well test if you have a well.",
  moderate: "More on the record than most places. Worth the checks under \"What can I do,\" and asking your state about any " +
    "cleanup site close by.",
  high: "Among the most on the record in the US, with sources close by. Ask your state environmental agency whether homes " +
    "near the closest sites were tested for vapor or water.",
  critical: "A direct pathway is on the record: contaminated groundwater mapped under this spot, or an active confirmed " +
    "source within about a quarter mile. Contact your state environmental agency about testing.",
};
const LEVEL_NAME = (l) => l[0].toUpperCase() + l.slice(1);

function concernReasons(r, span) {
  const out = [];
  if (r.ground) out.push("Groundwater with TCE or PCE is mapped right under this spot.");
  if (r.sites >= 0.05 && r.top.length) {
    const names = r.top.filter((t) => t.pts >= 0.02).map((t) =>
      `${t.item.props.name || "an unnamed site"} (${describeDistance(t.item.miles).replace(" away", "")}` +
      `${t.status === "past" ? ", closed" : ""})`);
    if (names.length) out.push(`Nearby places, the closest and biggest first: ${names.join("; ")}.`);
  }
  if (r.air >= 0.05) out.push("Outdoor air: EPA's 2020 estimate here is among the higher ones in the US.");
  if (r.water >= 0.05) {
    out.push(span ? "Drinking water: a public system in this county went over the TCE or PCE limit during those years."
      : "Drinking water: a public system in this county went over the TCE or PCE limit.");
  }
  return out;
}

const LISA_TEXT = {
  cluster: "Part of a cluster: this census tract and its nearest neighbors all score above average today, more than " +
    "chance would explain (a LISA test). That points to a pattern across the area, not just one site.",
  outlier: "Stands out: this census tract scores well above its neighbors today (a LISA test), which usually means one " +
    "or two places close by rather than the whole area.",
};

function concernCard(r, span, lisa) {
  const c = el("div", null, "card area-card concern-card");
  const { score, level } = concernLevel(r, concernTable.breaks);
  const h = el("h3");
  h.append(document.createTextNode("Concern level: "), el("span", LEVEL_NAME(level), `level level-${level}`));
  c.append(h);
  const meter = el("div", null, "meter");
  meter.setAttribute("aria-hidden", "true");
  for (const l of LEVELS) {
    const step = el("span", null, `step${l === level ? " on" : ""}`);
    step.append(el("i", null, `seg level-${l}`), document.createTextNode(LEVEL_NAME(l)));
    meter.append(step);
  }
  c.append(meter);
  const shown = Math.min(score, 99); // "more than where 100% of Americans live" can't be true
  c.append(el("p", score === 0 ? "Score 0 of 100: nothing on the record adds to it."
    : `Score ${shown} of 100: more on the record than where ${shown}% of Americans live today.`, "score"));
  c.append(el("p", LEVEL_TEXT[level]));
  const reasons = concernReasons(r, span);
  if (lisa) reasons.push(LISA_TEXT[lisa]);
  if (reasons.length) {
    const ul = el("ul", null, "reasons");
    reasons.forEach((x) => ul.append(el("li", x)));
    c.append(ul);
  }
  if (span) {
    c.append(el("p", `For ${span.from === span.to ? span.from : `${span.from}–${span.to}`}: places as they were then. Air is ` +
      "a 2020 estimate, and records before the 1980s are thin.", "status"));
  }
  const note = el("p", "This isn't your chance of getting Parkinson's; records can't show what reached you. ", "status");
  const how = el("a", "How the concern level works");
  how.href = "#concern-how";
  how.addEventListener("click", () => { $("concern-how").open = true; });
  note.append(how);
  c.append(note);
  return c;
}

async function fillArea(slot, place) {
  try {
    const [rows, waterByCounty, plumes, lisa] = await Promise.all([
      Promise.all(cellsAround(place.lat, place.lon, 25).map(loadCell)).then((r) => r.flat()),
      loadWater(),
      plumesAt(place).catch(() => []),
      loadLisa().catch(() => null),
    ]);
    if (lastPlace !== place) return; // a newer search replaced this one
    const tract = nearestTract(rows, place.lat, place.lon);
    const entry = tract ? waterByCounty[tract.county] : null;
    const cards = [];
    if (concernTable) {
      const r = concernPoints({ nearby: findNearby(data, place.lat, place.lon, CONCERN_MILES), tract, water: entry, plumes,
        span: place.span, latest: LATEST });
      cards.push(concernCard(r, place.span, lisaKind(lisa, tract && tract.geoid)));
    }
    slot.replaceChildren(...cards, ...(plumes.length ? [plumeCard(plumes)] : []), airCard(tract),
      waterCard(entry, tract && tract.county, place.span));
    const st = tract && stateCoverage(tract.county);
    if (st && st.partial) {
      slot.append(el("p", `${st.name}'s cleanup list doesn't say which chemicals were found, so this map shows only its ` +
        "dry cleaners and any sites whose records name TCE or PCE. Other state-listed sites near you won't show up below. " +
        "Federal sites, air and water are still covered.", "status coverage"));
    } else if (st && !st.covered) {
      slot.append(el("p", `${st.name[0].toUpperCase()}${st.name.slice(1)}'s own cleanup records aren't on this map yet, so state-listed ` +
        "sites and most dry cleaners near you won't show up below. Federal sites, air and water are still covered.", "status coverage"));
    }
  } catch {
    slot.replaceChildren(el("p", "Couldn't load the air and water details. Try the search again.", "status"));
  }
}

let data = null;
const popup = new maplibregl.Popup({ closeButton: true, maxWidth: "300px" });
let here = null;
let lastPlace = null;

function circle(lon, lat, miles, steps = 64) {
  const coords = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    const dLat = (miles / 69) * Math.sin(a);
    const dLon = ((miles / 69) * Math.cos(a)) / Math.cos((lat * Math.PI) / 180);
    coords.push([lon + dLon, lat + dLat]);
  }
  return { type: "Feature", geometry: { type: "Polygon", coordinates: [coords] }, properties: {} };
}

// The years someone lived at the searched place, from the optional fields; null if not given.
function livedSpan() {
  let from = parseInt($("from").value, 10);
  let to = parseInt($("to").value, 10);
  if (!from && !to) return null;
  if (!from) from = to;
  if (!to) to = from;
  if (from > to) [from, to] = [to, from];
  return { from: Math.max(1900, from), to: Math.min(LATEST, to) };
}

const ORDER = { active: 0, unknown: 1, past: 2 };
function showPlace(place) {
  lastPlace = place;
  const span = livedSpan();
  place.span = span;
  const miles = Number($("radius").value);
  const found = findNearby(data, place.lat, place.lon, miles);
  if (span) {
    // Places active while they lived there first, then ones the records can't place in time, then ones closed before.
    const rank = (x) => ORDER[statusDuring(x.kind, x.props, span.from, span.to, LATEST)];
    found.sort((a, b) => rank(a) - rank(b) || a.miles - b.miles);
    setMapYear(span.from < FIRST_YEAR ? FIRST_YEAR : Math.min(span.from, LATEST));
  }
  const box = $("results");
  box.replaceChildren();
  box.append(el("h2", span ? `Near ${place.label}, ${span.from === span.to ? span.from : `${span.from}–${span.to}`}` : `Near ${place.label}`));
  if (span && span.to < 1987) {
    box.append(el("p", "Few records reach back this far. Factory reporting began in 1987 and most cleanup records start in the " +
      "1980s or later, so places below may show as not covered for these years. Contamination found later may have been " +
      "there earlier.", "status"));
  }
  const area = el("div", null, "area");
  area.append(el("p", "Loading air and water details…", "status"));
  box.append(area);
  fillArea(area, place);
  box.append(el("h3", `Places within ${miles} mile${miles > 1 ? "s" : ""}`, "places-title"));
  const within = `within ${miles} mile${miles > 1 ? "s" : ""}`;
  const nConfirmed = found.filter((x) => confidence(x.kind, x.props) === "confirmed").length;
  const nLikely = found.length - nConfirmed;
  if (!found.length) {
    box.append(el("p", `No places with confirmed or likely TCE or PCE on this map ${within}.`, "summary"));
    box.append(el("p", "This map doesn't cover everything: most states don't publish which chemicals were found at each " +
      "site, and most former dry cleaners aren't in any database. Try a larger distance."));
  } else {
    const parts = [];
    if (nConfirmed) parts.push(`${nConfirmed} ${nConfirmed === 1 ? "place" : "places"} where records confirm TCE or PCE`);
    if (nLikely) {
      parts.push(nConfirmed ? `${nLikely} more where ${nLikely === 1 ? "it's" : "they're"} likely`
        : `${nLikely} ${nLikely === 1 ? "place" : "places"} where TCE or PCE is likely`);
    }
    box.append(el("p", `${within[0].toUpperCase()}${within.slice(1)}: ${parts.join(", and ")}. Being near one doesn't mean ` +
      "you were exposed. Each entry says what it is and what you can check.", "summary"));
    if (span) {
      const n = found.filter((x) => statusDuring(x.kind, x.props, span.from, span.to, LATEST) === "active").length;
      box.append(el("p", `${n} of these ${n === 1 ? "was" : "were"} active while you lived here, by their records. ` +
        "The map below is set to the year you moved in; drag the slider to see each year.", "summary"));
    }
    const ol = el("ol");
    found.slice(0, SHOW_FIRST).forEach((x) => ol.append(card(x, span)));
    box.append(ol);
    box.append(el("p", "Distances are to one point per site. Large sites, such as military bases, can stretch for miles from that point.", "status"));
    if (found.length > SHOW_FIRST) {
      const more = el("button", `Show all ${found.length}`, "secondary more");
      more.type = "button";
      more.addEventListener("click", () => { found.slice(SHOW_FIRST).forEach((x) => ol.append(card(x, span))); more.remove(); });
      box.append(more);
    }
  }

  if (!here) {
    const m = el("div", null, "you-are-here");
    m.setAttribute("aria-label", "Your search location");
    here = new maplibregl.Marker({ element: m });
  }
  here.setLngLat([place.lon, place.lat]).addTo(map);
  const ring = circle(place.lon, place.lat, miles);
  if (map.getSource("radius")) map.getSource("radius").setData(ring);
  const xs = ring.geometry.coordinates[0].map((c) => c[0]);
  const ys = ring.geometry.coordinates[0].map((c) => c[1]);
  map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 24, duration: 800 });
  box.scrollIntoView({ behavior: "smooth", block: "start" });
}

function showMessage(text) {
  const box = $("results");
  box.replaceChildren(el("p", text, "summary"));
}

async function geocode(q) {
  // Bias toward the US; we still keep only US matches.
  const url = `https://photon.komoot.io/api/?limit=5&lang=en&lat=39.5&lon=-98.35&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`search failed (${r.status})`);
  return pickUSPlace(await r.json());
}

$("search").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("q").value.trim();
  if (!q) return;
  showMessage("Searching…");
  try {
    await dataReady;
    const place = await geocode(q);
    if (place) showPlace(place);
    else showMessage("We couldn't find that place in the US. Try adding the city and state, or a ZIP code.");
  } catch {
    showMessage("The location search isn't responding right now. Try again in a minute, or use the map directly.");
  }
});

$("locate").addEventListener("click", () => {
  if (!navigator.geolocation) return showMessage("Your browser can't share its location. Try typing an address instead.");
  showMessage("Finding your location…");
  navigator.geolocation.getCurrentPosition(
    (pos) => dataReady.then(() => showPlace({ label: "your location", lat: pos.coords.latitude, lon: pos.coords.longitude })),
    () => showMessage("We couldn't get your location. You can type an address instead."),
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
  );
});

$("radius").addEventListener("change", () => { if (lastPlace) showPlace(lastPlace); });

// Size and fade every dot for the map's year, then redraw.
let mapReady = false;
const heat = { type: "FeatureCollection", features: [] };
function restyle() {
  if (!data) return;
  const year = mapYear == null ? LATEST : mapYear;
  heat.features = [];
  for (const [layer, fc] of Object.entries(data)) {
    for (const f of fc.features) {
      const m = markFor(layer, f.properties, year, LATEST);
      f.properties._r = Math.round(m.r * 10) / 10;
      f.properties._o = m.o;
      f.properties._s = m.status;
      const c = confidence(layer, f.properties);
      heat.features.push({ type: "Feature", geometry: f.geometry, properties: { w: heatWeight(layer, m, c), c, _s: m.status } });
    }
    if (mapReady) map.getSource(layer).setData(fc);
  }
  if (mapReady) map.getSource("heat").setData(heat);
}
let pending = null;
function setMapYear(year) {
  mapYear = year;
  $("year").value = String(year);
  $("year-out").textContent = year >= LATEST ? "now" : String(year);
  if (pending) return;
  pending = setTimeout(() => { pending = null; restyle(); }, 120); // dragging fires many events; redraw a few times a second
}
$("year").addEventListener("input", (e) => setMapYear(Number(e.target.value)));

// Load the site data right away, independent of the basemap, so search works even if tiles are slow.
const dataReady = Promise.all(
  ["data/tri_facilities.geojson", "data/superfund_sites.geojson", "data/state_sites.geojson", "data/chlorinated_sites.geojson",
    "data/meta.json", "data/concern.json"].map((u) => fetch(u).then((r) => r.json()))
).then(([tri, sf, st, chl, meta, concern]) => {
  concernTable = concern;
  const dist = LEVELS.map((l) => `${l} ${concern.shares[l] < 0.1 ? "under 0.1" : concern.shares[l]}%`);
  $("concern-dist").textContent = `How Americans' homes fall across the levels today, by census tract: ${dist.join(", ")}. ` +
    "Critical depends on the exact spot (a plume underfoot, or a source within about a quarter mile), so tract-wide scores " +
    "rarely reach it.";
  for (const f of tri.features) {
    const p = f.properties;
    p.air_total = (p.tce_air_lbs_total || 0) + (p.pce_air_lbs_total || 0);
  }
  data = { tri, sf, st, chl };
  LATEST = meta.tri_years[1];
  const slider = $("year");
  slider.max = String(LATEST);
  slider.value = String(LATEST);
  const ticks = document.querySelectorAll(".ticks span");
  [1987, 2000].forEach((y, i) => { ticks[i + 1].style.left = `${(100 * (y - FIRST_YEAR)) / (LATEST - FIRST_YEAR)}%`; });
  restyle();
  const nLikely = [...st.features.map((f) => confidence("st", f.properties)), ...chl.features.map(() => "likely")]
    .filter((c) => c === "likely").length;
  const nConfirmed = tri.features.length + sf.features.length + st.features.length + chl.features.length - nLikely;
  $("meta").textContent = `${fmt.format(nConfirmed)} places with confirmed TCE or PCE and ${fmt.format(nLikely)} where ` +
    `it's likely. Updated ${meta.built}.`;
  return data;
});

map.on("load", async () => {
  const { tri, sf, st, chl } = await dataReady;

  // If someone searched before the basemap finished loading, draw their circle now.
  const ring = lastPlace ? circle(lastPlace.lon, lastPlace.lat, Number($("radius").value)) : null;
  map.addSource("radius", { type: "geojson", data: ring || { type: "FeatureCollection", features: [] } });
  map.addLayer({ id: "radius-fill", type: "fill", source: "radius", paint: { "fill-color": ink(), "fill-opacity": 0.05 } });
  map.addLayer({ id: "radius-line", type: "line", source: "radius", paint: { "line-color": ink(), "line-width": 1.5, "line-dasharray": [2, 2] } });

  // The glow: one orange scale from clear to deep, the same family as the dots, so it reads without telling hues apart.
  map.addSource("heat", { type: "geojson", data: heat });
  map.addLayer({
    id: "heat", type: "heatmap", source: "heat", maxzoom: BLEND_TO + 0.5,
    paint: {
      "heatmap-weight": ["get", "w"],
      // Gentle when zoomed out, so dense record-keeping states (Michigan, California) glow without saturating.
      "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 3, 0.18, 6, 0.45, BLEND_TO, 1.1],
      "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 3, 6, 6, 12, BLEND_TO, 20],
      "heatmap-color": heatColor(),
      "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], BLEND_FROM, 0.9, BLEND_TO, 0],
    },
  });

  // LISA clusters: one flat gray wash over the area the cluster tracts cover (a heatmap cut at one density, so
  // overlapping tracts merge into a single shape), off until asked for.
  map.addSource("lisa", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "lisa", type: "heatmap", source: "lisa", layout: { visibility: "none" },
    paint: {
      "heatmap-weight": 1,
      "heatmap-intensity": 1,
      // About a mile around each tract's center, so neighboring city tracts join up.
      "heatmap-radius": ["interpolate", ["exponential", 2], ["zoom"], 3, 4, 7, 6, 10, 24, 13, 190],
      "heatmap-color": lisaColor(),
      "heatmap-opacity": 1,
    },
  });

  // New Jersey groundwater plumes: drawn faintly under the points, fetched once the map is up.
  map.addSource("plumes", { type: "geojson", data: "data/nj_plumes.geojson" });
  map.addLayer({ id: "plumes", type: "fill", source: "plumes", minzoom: 7, paint: { "fill-color": plumeColor(), "fill-opacity": 0.18 } });
  map.addLayer({ id: "plumes-line", type: "line", source: "plumes", minzoom: 7, paint: { "line-color": plumeColor(), "line-width": 1 } });

  // Each feature's id is its index, so a click finds the full record (arrays and all) in `data`.
  for (const [id, fc] of Object.entries({ chl, st, sf, tri })) map.addSource(id, { type: "geojson", data: fc, generateId: true });
  // _r and _o (size and opacity for the map's year) are set by restyle(); size also grows with zoom.
  const size = ["interpolate", ["linear"], ["zoom"], 3, ["*", 0.45, ["get", "_r"]], 7, ["get", "_r"], 12, ["*", 1.6, ["get", "_r"]]];
  const isLikely = { st: ["in", ["get", "kind"], ["literal", ["dry_cleaner", "potential"]]], chl: true, sf: false, tri: false };
  const current = ["!=", ["get", "_s"], "past"];
  const fade = () => ["get", "_o"];
  for (const layer of ["chl", "st", "sf", "tri"]) {
    const likely = isLikely[layer];
    map.addLayer({
      id: layer, type: "circle", source: layer, minzoom: BLEND_FROM, // hidden dots shouldn't catch clicks
      paint: {
        "circle-radius": size,
        "circle-color": ["case", likely, surface(), siteColor()],
        // Dots fade in as the glow fades out.
        "circle-opacity": ["interpolate", ["linear"], ["zoom"], BLEND_FROM, 0, BLEND_TO, ["case", likely, 0, fade(layer)]],
        "circle-stroke-color": ["case", likely, siteColor(), surface()],
        "circle-stroke-width": ["case", likely, 2, 1],
        "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], BLEND_FROM, 0, BLEND_TO, fade(layer)],
      },
    });
  }
  const POINT_LAYERS = ["tri", "sf", "st", "chl"];

  // If the device switches between light and dark while the page is open, swap the basemap and keep our layers.
  const OWN = ["radius", "heat", "lisa", "plumes", "chl", "st", "sf", "tri"];
  function matchScheme() {
    if (basemap() === shownBasemap) return;
    shownBasemap = basemap();
    // MapLibre diffs the two styles (no style.load event), so the mode-dependent paints are set here.
    const paint = {
      "radius-fill": { "fill-color": ink() },
      "radius-line": { "line-color": ink() },
      heat: { "heatmap-color": heatColor() },
      lisa: { "heatmap-color": lisaColor() },
      plumes: { "fill-color": plumeColor() },
      "plumes-line": { "line-color": plumeColor() },
    };
    for (const layer of POINT_LAYERS) {
      paint[layer] = {
        "circle-color": ["case", isLikely[layer], surface(), siteColor()],
        "circle-stroke-color": ["case", isLikely[layer], siteColor(), surface()],
      };
    }
    map.setStyle(basemap(), {
      transformStyle: (prev, next) => {
        if (!prev) return next;
        const sources = { ...next.sources };
        for (const id of OWN) if (prev.sources[id]) sources[id] = prev.sources[id];
        const ours = prev.layers.filter((l) => OWN.includes(l.source))
          .map((l) => (paint[l.id] ? { ...l, paint: { ...l.paint, ...paint[l.id] } } : l));
        return { ...next, sources, layers: [...next.layers, ...ours] };
      },
    });
  }
  onThemeChange = matchScheme;
  matchScheme(); // in case the theme changed while the map was loading

  function applyFilters() {
    const show = { confirmed: $("show-confirmed").checked, likely: $("show-likely").checked };
    const onlyCurrent = $("only-current").checked;
    for (const layer of POINT_LAYERS) {
      const conds = [];
      if (!show.likely) conds.push(["!", isLikely[layer]]);
      if (!show.confirmed) conds.push(isLikely[layer]);
      if (onlyCurrent) conds.push(current);
      map.setFilter(layer, conds.length ? ["all", ...conds] : null);
    }
    const heatConds = [];
    if (!show.likely) heatConds.push(["!=", ["get", "c"], "likely"]);
    if (!show.confirmed) heatConds.push(["!=", ["get", "c"], "confirmed"]);
    if (onlyCurrent) heatConds.push(current);
    map.setFilter("heat", heatConds.length ? ["all", ...heatConds] : null);
    for (const id of ["plumes", "plumes-line"]) map.setLayoutProperty(id, "visibility", show.confirmed ? "visible" : "none");
  }
  for (const id of ["show-confirmed", "show-likely", "only-current"]) $(id).addEventListener("change", applyFilters);
  let lisaDrawn = false;
  $("show-lisa").addEventListener("change", async (e) => {
    if (e.target.checked) {
      const lisa = await loadLisa();
      if (!lisaDrawn) {
        map.getSource("lisa").setData({ type: "FeatureCollection", features: lisa.cluster.map(([g, lat, lon]) =>
          ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { g } })) });
        lisaDrawn = true;
      }
    }
    map.setLayoutProperty("lisa", "visibility", e.target.checked ? "visible" : "none");
  });
  applyFilters();
  mapReady = true;
  restyle();

  // One click handler for every layer so overlapping dots show the topmost one.
  map.on("click", (e) => {
    const [top] = map.queryRenderedFeatures(
      [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], // a little slack for fingers
      { layers: POINT_LAYERS }
    );
    if (top) {
      const p = data[top.layer.id].features[top.id].properties;
      const box = withYear(top.layer.id, p, withLabel(top.layer.id, p, POPUP[top.layer.id](p)));
      return popup.setLngLat(e.lngLat).setDOMContent(box).addTo(map);
    }
    if (map.getLayoutProperty("plumes", "visibility") === "none") return;
    const [plume] = map.queryRenderedFeatures(e.point, { layers: ["plumes"] });
    if (plume) popup.setLngLat(e.lngLat).setDOMContent(plumePopup(plume.properties)).addTo(map);
  });
  for (const layer of POINT_LAYERS) {
    map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
  }
});
