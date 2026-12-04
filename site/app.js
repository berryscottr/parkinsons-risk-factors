"use strict";
/* global maplibregl, findNearby, describeDistance, matchPlaces, parseQuery, openAround, cellsAround, nearestTract, describePercentile, countyLabel, areasAt, STATE_NAMES, aState, STATE_KIND, stateCoverage, confidence, isCurrent, statusIn, markFor, heatWeight, lisaKind, shareText, resolveTheme, basemapPaint, recolorBasemap, statusDuring, historyText, duringText,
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
const mode = () => (isDark() ? "dark" : "light");
// One basemap (OpenFreeMap positron) recolored with our own light or dark palette (BASEMAP in nearby.js).
const BASEMAP_URL = "https://tiles.openfreemap.org/styles/positron";
// One orange ramp for the glow: denser records read darker on a light map and brighter on a dark one.
const heatColor = () => ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(244,114,48,0)",
  ...(isDark()
    ? [0.08, "rgba(110,44,11,0.55)", 0.25, "rgba(179,77,23,0.75)", 0.5, "rgba(243,149,79,0.85)", 0.75, "rgba(251,196,155,0.9)", 1, "rgba(253,227,207,0.95)"]
    : [0.08, "rgba(253,227,207,0.55)", 0.25, "rgba(251,196,155,0.75)", 0.5, "rgba(243,149,79,0.85)", 0.75, "rgba(209,96,36,0.9)", 1, "rgba(110,44,11,0.95)"])];
// Cluster wash: flat gray wherever cluster tracts are, nothing elsewhere.
const lisaColor = () => ["step", ["heatmap-density"], "rgba(0,0,0,0)", 0.06,
  isDark() ? "rgba(237,240,244,0.13)" : "rgba(25,25,25,0.16)"];
// Zoomed out, dots blend into a glow (a weighted heatmap); zoomed in, they separate into individual places.
const BLEND_FROM = 6.5; // dots start to appear
const BLEND_TO = 8.5; // the glow is gone
let shownMode = mode();
const map = new maplibregl.Map({
  container: "map",
  center: [-96, 38.5],
  zoom: window.innerWidth < 600 ? 2.6 : 3.4,
  attributionControl: { compact: true },
  cooperativeGestures: window.matchMedia("(pointer: coarse)").matches, // two fingers to pan on phones, so the page still scrolls
});
// The basemap arrives already in the page's theme.
map.setStyle(BASEMAP_URL, { transformStyle: (prev, next) => recolorBasemap(next, shownMode) });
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
// The longer explanation behind a card, folded away under "Details" so the card itself stays short.
function more(...items) {
  const d = el("details", null, "more");
  d.append(el("summary", "Details"));
  for (const x of items) d.append(typeof x === "string" ? el("p", x) : x);
  return d;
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
    const facts = [];
    if (p.tce_air_lbs_total) facts.push(`TCE to air: ${pounds(p.tce_air_lbs_total)} since ${p.first_year}.`);
    if (p.pce_air_lbs_total) facts.push(`PCE to air: ${pounds(p.pce_air_lbs_total)} since ${p.first_year}.`);
    if (p.sector) facts.push(`Industry: ${p.sector}.`);
    facts.push("Pounds are what the facility reported to EPA's Toxics Release Inventory. Air releases thin out with distance.");
    li.append(more(...facts));
  } else if (item.kind === "st" || item.kind === "chl") {
    li.append(el("p", STATE_KIND[p.kind](p)));
    li.append(el("p", historyText(item.kind, p, LATEST), "status"));
    const link = el("p");
    link.append(recordLink(p));
    li.append(more(...[stateStatus(p), ...stateNotes(p)].filter(Boolean), link));
  } else {
    li.append(el("p", `A Superfund cleanup site where EPA found ${chemWords(p.chems)} in ${list(p.media).join(", ").toLowerCase()}.`));
    li.append(el("p", historyText("sf", p, LATEST), "status"));
    const notes = [`EPA site ID ${p.epa_id}. Status: ${p.npl_status || "unknown"}.`];
    if (p.vapor) notes.unshift("EPA's records list soil gas, air or buildings, which means vapor getting into buildings was a concern here.");
    else if (p.groundwater) notes.unshift("Groundwater was affected. If you're on a private well nearby, a well test is a good idea.");
    li.append(more(...notes));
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
  c.append(el("p", "EPA's 2020 estimate, not a measurement.", "status"));
  c.append(more("These are EPA computer estimates of the 2020 yearly average for your census tract, not measurements, " +
    "and they don't cover earlier years.",
  "In a 2025 study of older Americans, Parkinson's risk was about 10% higher in the areas with the most outdoor TCE " +
    "than in those with the least."));
  return c;
}

function waterCard(entry, fips, span) {
  const c = el("div", null, "card area-card");
  c.append(el("h3", "Drinking water"));
  const systems = entry ? entry.systems : [];
  const where = countyLabel(fips, entry && entry.name);
  if (!systems.length) {
    c.append(el("p", `No public water system in ${where} went over the TCE or PCE limit, per EPA records.`));
    c.append(el("p", "Private wells aren't tracked. A certified lab can test yours.", "status"));
    c.append(more("This is matched by county, not by your address, and counts only times a system went over the federal " +
      "limit (5 parts per billion). Lower levels can still show up in your utility's yearly water quality report."));
    return c;
  }
  c.append(el("p", `${systems.length} public water ${systems.length === 1 ? "system" : "systems"} in ${where} ` +
    `went over the TCE or PCE limit at some point. Yours may not be ${systems.length === 1 ? "it" : "one of them"}.`));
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
  c.append(el("p", "Your water bill names your system.", "status"));
  c.append(more("This is matched by county, not by your address, so your home may get water from a different system. " +
    "Your utility's yearly water quality report shows current TCE and PCE levels."));
  return c;
}

function plumeCard(areas) {
  const c = el("div", null, "card area-card plume-card");
  c.append(el("h3", "Groundwater under this spot"));
  const chems = [...new Set(areas.flatMap((a) => list(a.chems)))].sort();
  c.append(el("p", `New Jersey has mapped groundwater here with ${chems.join(" and ")} above state standards.`));
  const names = areas.map((a) => a.name).filter(Boolean).slice(0, 3);
  if (names.length) c.append(el("p", `Traced to: ${names.join("; ")}.`, "status"));
  c.append(el("p", "If you have a well, test it. Ask the NJ DEP whether basements nearby were checked for vapor.", "status"));
  c.append(more("New Jersey restricts using this groundwater for drinking until it's cleaned up. Public water is tested " +
    "separately (see Drinking water). If the groundwater is shallow, solvent vapor can rise into basements, much like radon."));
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
  no: "Nothing notable on the record here.",
  low: "A little on the record nearby. Most Americans live at this level or lower.",
  mild: "Some records nearby. Check your water report, and test your well if you have one.",
  moderate: "More on the record than most places. See \"What can I do\" below.",
  high: "Among the most on the record in the US. Ask your state environmental agency whether homes nearby were tested.",
  critical: "Contamination is mapped right here or very close by. Contact your state environmental agency about testing.",
};
const LEVEL_NAME = (l) => l[0].toUpperCase() + l.slice(1);

function concernReasons(r, span) {
  const out = [];
  if (r.ground) out.push("Contaminated groundwater is mapped under this spot.");
  if (r.sites >= 0.05 && r.top.length) {
    const names = r.top.filter((t) => t.pts >= 0.02).map((t) =>
      `${t.item.props.name || "an unnamed site"} (${describeDistance(t.item.miles).replace(" away", "")}` +
      `${t.status === "past" ? ", closed" : ""})`);
    if (names.length) out.push(`Nearby: ${names.join("; ")}.`);
  }
  if (r.air >= 0.05) out.push("Outdoor air: higher than most of the US.");
  if (r.water >= 0.05) {
    out.push(span ? "Drinking water: a county system went over the limit in those years."
      : "Drinking water: a county system went over the limit.");
  }
  return out;
}

const LISA_TEXT = {
  cluster: "Part of a cluster: the surrounding area scores high too.",
  outlier: "Stands out: higher than the area around it, likely from one or two places close by.",
};

function concernCard(r, span, lisa, place) {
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
  c.append(el("p", score === 0 ? "Score 0 of 100."
    : `Score ${shown} of 100: more than where ${shown}% of Americans live.`, "score"));
  c.append(el("p", LEVEL_TEXT[level]));
  const reasons = concernReasons(r, span);
  if (lisa) reasons.push(LISA_TEXT[lisa]);
  if (reasons.length) {
    const ul = el("ul", null, "reasons");
    reasons.forEach((x) => ul.append(el("li", x)));
    c.append(ul);
  }
  if (span) {
    c.append(el("p", `For ${span.from === span.to ? span.from : `${span.from}–${span.to}`}: places as they were then.`, "status"));
  }
  const why = [score === 0 ? "Nothing on the record near this spot adds to the score."
    : `The score ranks what's on the record near this spot against everywhere Americans live: ${shown} means more ` +
      `than where ${shown}% of Americans live today.`,
  "It counts nearby places (closer, active, confirmed and bigger ones count more), mapped groundwater under the spot, " +
    "EPA's outdoor air estimate and county water records."];
  if (lisa === "cluster") why.push("Cluster: this census tract and its nearest neighbors all score above average, more than " +
    "chance would explain (a statistical test called LISA). That points to a pattern across the area, not just one site.");
  if (lisa === "outlier") why.push("Stands out: this census tract scores well above its neighbors (a LISA test), which " +
    "usually means one or two places close by rather than the whole area.");
  if (span) why.push("For past years the map shows places as they were then, but the air estimate is from 2020, and records " +
    "before the 1980s are thin.");
  why.push("Records can't show what reached your home or your body, and Parkinson's depends on age, genes and much more.");
  c.append(more(...why));
  const note = el("p", "Not your chance of getting Parkinson's. ", "status");
  const how = el("a", "How the concern level works");
  how.href = "#concern-how";
  how.addEventListener("click", () => { $("concern-how").open = true; });
  note.append(how);
  c.append(note);
  c.append(shareButton({ area: place.area, level, score, url: SITE_URL }));
  return c;
}

// The usual share glyph (three linked dots), drawn inline so it follows the button's text color.
function shareIcon() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  for (const [cx, cy] of [[18, 5], [6, 12], [18, 19]]) {
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("cx", cx); c.setAttribute("cy", cy); c.setAttribute("r", "3");
    c.setAttribute("fill", "currentColor");
    svg.append(c);
  }
  for (const [x1, y1, x2, y2] of [[8.6, 10.5, 15.4, 6.5], [8.6, 13.5, 15.4, 17.5]]) {
    const l = document.createElementNS(NS, "line");
    l.setAttribute("x1", x1); l.setAttribute("y1", y1); l.setAttribute("x2", x2); l.setAttribute("y2", y2);
    svg.append(l);
  }
  return svg;
}

// Share: the phone's share menu where there is one, otherwise copy the text. Only the town goes in, never the street.
const SITE_URL = location.origin + location.pathname;
function shareButton(info) {
  const wrap = el("div");
  const btn = el("button", null, "share");
  btn.type = "button";
  btn.append(shareIcon(), document.createTextNode("Share these results"));
  const done = el("p", null, "status share-done");
  done.setAttribute("role", "status");
  btn.addEventListener("click", async () => {
    const msg = shareText(info);
    if (navigator.share) {
      try { await navigator.share(msg); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    try {
      await navigator.clipboard.writeText(`${msg.text}\n${msg.url}`);
      done.textContent = "Copied. Paste it into a text message or email.";
    } catch {
      done.textContent = "Couldn't copy. Select and copy the text above instead.";
    }
  });
  wrap.append(btn, done);
  return wrap;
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
      cards.push(concernCard(r, place.span, lisaKind(lisa, tract && tract.geoid), place));
    }
    slot.replaceChildren(...cards, ...(plumes.length ? [plumeCard(plumes)] : []), airCard(tract),
      waterCard(entry, tract && tract.county, place.span));
    const st = tract && stateCoverage(tract.county);
    if (st && st.partial) {
      slot.append(el("p", `${st.name}'s records don't list chemicals, so some state sites near you may be missing.`, "status coverage"),
        more(`${st.name}'s cleanup list doesn't say which chemicals were found, so this map shows only its dry cleaners and ` +
          "any sites whose records name TCE or PCE. Federal sites, air and water are still covered."));
    } else if (st && !st.covered) {
      slot.append(el("p", `${st.name[0].toUpperCase()}${st.name.slice(1)}'s own records aren't on this map yet, so state sites ` +
        "and dry cleaners near you may be missing.", "status coverage"),
        more("Most states don't publish which chemicals were found at each cleanup site. Federal sites, air and water are " +
          "still covered here. No dot near you doesn't mean nothing is there."));
    }
  } catch {
    slot.replaceChildren(el("p", "Couldn't load these details. Try the search again.", "status"));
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
  if (!$("use-years").checked) return null;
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
  const all = el("button", "Show all details", "secondary all-details");
  all.type = "button";
  all.setAttribute("aria-pressed", "false");
  all.addEventListener("click", () => {
    const open = all.getAttribute("aria-pressed") !== "true";
    all.setAttribute("aria-pressed", String(open));
    all.textContent = open ? "Hide details" : "Show all details";
    for (const d of box.querySelectorAll("details.more")) d.open = open;
  });
  box.append(all);
  box.append(el("h2", span ? `Near ${place.label}, ${span.from === span.to ? span.from : `${span.from}–${span.to}`}` : `Near ${place.label}`));
  if (span && span.to < 1987) {
    box.append(el("p", "Few records go back before the 1980s.", "status"), more("Factory reporting began in 1987 and most " +
      "cleanup records start in the 1980s or later, so places may show as not covered for these years. Contamination found " +
      "later may have been there earlier."));
  }
  const area = el("div", null, "area");
  area.append(el("p", "Loading air and water details…", "status"));
  box.append(area);
  fillArea(area, place);
  box.append(el("h3", `Places within ${miles} mile${miles > 1 ? "s" : ""}`, "places-title"));
  const within = `within ${miles} mile${miles > 1 ? "s" : ""}`;
  const nConfirmed = found.filter((x) => confidence(x.kind, x.props) === "confirmed").length;
  const nLikely = found.length - nConfirmed;
  place.counts = { confirmed: nConfirmed, likely: nLikely, miles };
  if (!found.length) {
    box.append(el("p", `None on the map ${within}. The map doesn't have every site; try a larger distance.`, "summary"),
      more("Most states don't publish which chemicals were found at each site, and most former dry cleaners aren't in any " +
        "database."));
  } else {
    const parts = [];
    if (nConfirmed) parts.push(`${nConfirmed} confirmed`);
    if (nLikely) parts.push(`${nLikely} likely`);
    box.append(el("p", `${parts.join(" and ")} ${within}. Being near one doesn't mean you were exposed.`, "summary"),
      more("Confirmed: a government record names TCE or PCE at that place. Likely: records point to them but don't confirm it, " +
        "such as dry cleaners (most used PCE). Distances are to one point per site; large sites, such as military bases, can " +
        "stretch for miles from that point."));
    if (span) {
      const n = found.filter((x) => statusDuring(x.kind, x.props, span.from, span.to, LATEST) === "active").length;
      box.append(el("p", `${n} ${n === 1 ? "was" : "were"} active while you lived there. The map shows the year you moved in.`, "summary"));
    }
    const ol = el("ol");
    found.slice(0, SHOW_FIRST).forEach((x) => ol.append(card(x, span)));
    box.append(ol);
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

// Photon place search, biased toward the US; only US matches are kept.
async function photon(q, limit, signal, layer) {
  const only = layer ? `&layer=${layer}` : "";
  const url = `https://photon.komoot.io/api/?limit=${limit}&lang=en&lat=39.5&lon=-98.35${only}&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { referrerPolicy: "no-referrer", signal });
  if (!r.ok) throw new Error(`search failed (${r.status})`);
  return r.json();
}
// Exact matches only (see matchPlaces). When nothing matches, ask again for streets only (without the house
// number); a street found that way is marked approx, since a street is close enough for what's nearby.
async function findPlaces(q, n, signal) {
  const exact = matchPlaces(await photon(q, 15, signal), q, n);
  if (exact.length) return exact;
  const { num, rest } = parseQuery(q);
  const streets = matchPlaces(await photon(rest, 10, signal, "street"), rest, n);
  return num ? streets.map((p) => ({ ...p, approx: true })) : streets;
}
async function geocode(q) {
  return (await findPlaces(q, 1, AbortSignal.timeout(8000)))[0] || null;
}

// ---- Suggestions while typing (an ARIA combobox) ----
// One request after a short pause in typing, at least 3 characters, and the previous request is cancelled.
const qBox = $("q");
const sugList = $("suggestions");
let sugPlaces = [];
let sugActive = -1;
let sugTimer = null;
let sugAbort = null;
function hideSuggestions() {
  sugList.hidden = true;
  sugList.replaceChildren();
  sugPlaces = [];
  sugActive = -1;
  qBox.setAttribute("aria-expanded", "false");
  qBox.removeAttribute("aria-activedescendant");
}
function markActive(i) {
  sugActive = i;
  [...sugList.children].forEach((li, j) => li.setAttribute("aria-selected", String(j === i)));
  if (i >= 0) qBox.setAttribute("aria-activedescendant", `sug-${i}`);
  else qBox.removeAttribute("aria-activedescendant");
}
function choose(place) {
  qBox.value = place.label;
  hideSuggestions();
  dataReady.then(() => showPlace(place));
}
function showSuggestions(places) {
  sugPlaces = places;
  sugList.replaceChildren();
  if (!places.length) return hideSuggestions();
  places.forEach((place, i) => {
    const li = el("li");
    li.id = `sug-${i}`;
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", "false");
    // Street (or place) first, then the town and state in a softer color.
    const [first, ...rest] = place.label.split(", ");
    li.append(el("span", first), el("span", rest.join(", "), "sub"));
    if (place.approx) li.append(el("span", "Street only: that house number isn't in the map data", "sub approx"));
    li.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus in the box
    li.addEventListener("click", () => choose(place));
    sugList.append(li);
  });
  sugList.hidden = false;
  qBox.setAttribute("aria-expanded", "true");
  sugActive = -1;
}
qBox.addEventListener("input", () => {
  clearTimeout(sugTimer);
  const text = qBox.value.trim();
  if (text.length < 3) return hideSuggestions();
  sugTimer = setTimeout(async () => {
    if (sugAbort) sugAbort.abort();
    sugAbort = new AbortController();
    try {
      const places = await findPlaces(text, 5, sugAbort.signal);
      if (qBox.value.trim() === text && document.activeElement === qBox) showSuggestions(places);
    } catch { /* a newer keystroke cancelled it, or the service is slow: just no suggestions */ }
  }, 300);
});
qBox.addEventListener("keydown", (e) => {
  if (sugList.hidden) return;
  if (e.key === "ArrowDown") { e.preventDefault(); markActive((sugActive + 1) % sugPlaces.length); }
  else if (e.key === "ArrowUp") { e.preventDefault(); markActive(sugActive <= 0 ? sugPlaces.length - 1 : sugActive - 1); }
  else if (e.key === "Enter" && sugActive >= 0) { e.preventDefault(); choose(sugPlaces[sugActive]); }
  else if (e.key === "Escape") hideSuggestions();
});
qBox.addEventListener("blur", () => setTimeout(hideSuggestions, 150));

$("search").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("q").value.trim();
  if (!q) return;
  clearTimeout(sugTimer);
  hideSuggestions();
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

// Links to a section folded inside Learn more ("What to do", "What these mean") open it on the way there.
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest('a[href^="#"]');
  const target = a && document.getElementById(a.getAttribute("href").slice(1));
  if (target) openAround(target);
});
if (location.hash.length > 1) {
  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (target) { openAround(target); target.scrollIntoView(); }
}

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
// "I lived there in the past": show the year boxes only when it's on, and redo the search when it changes.
$("use-years").addEventListener("change", (e) => {
  $("years").hidden = !e.target.checked;
  if (e.target.checked) $("from").focus();
  if (lastPlace) showPlace(lastPlace);
});
for (const id of ["from", "to"]) $(id).addEventListener("change", () => { if (lastPlace && livedSpan()) showPlace(lastPlace); });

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
    id: "lisa", type: "heatmap", source: "lisa", minzoom: 6, layout: { visibility: "none" }, // zoomed out, the glow says enough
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
  // Theme change: repaint the basemap and our layers in place (no style reload, nothing flickers).
  function matchScheme() {
    if (mode() === shownMode) return;
    shownMode = mode();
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
    for (const l of map.getStyle().layers) {
      const props = paint[l.id] || basemapPaint(l.id, shownMode);
      if (props) for (const [k, v] of Object.entries(props)) map.setPaintProperty(l.id, k, v);
    }
  }
  onThemeChange = matchScheme;
  matchScheme(); // in case the theme changed while the map was loading

  function applyFilters() {
    const show = { confirmed: $("show-confirmed").checked, likely: $("show-likely").checked };
    const onlyCurrent = !$("show-closed").checked;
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
  for (const id of ["show-confirmed", "show-likely", "show-closed"]) $(id).addEventListener("change", applyFilters);
  let lisaDrawn = false;
  async function showLisa(on) {
    if (on && !lisaDrawn) {
      const lisa = await loadLisa().catch(() => null);
      if (!lisa) return;
      map.getSource("lisa").setData({ type: "FeatureCollection", features: lisa.cluster.map(([g, lat, lon]) =>
        ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { g } })) });
      lisaDrawn = true;
    }
    map.setLayoutProperty("lisa", "visibility", $("show-lisa").checked ? "visible" : "none");
  }
  $("show-lisa").addEventListener("change", (e) => showLisa(e.target.checked));
  showLisa($("show-lisa").checked);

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
