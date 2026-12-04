"use strict";
/* global maplibregl, findNearby, describeDistance, pickUSPlace, cellsAround, nearestTract, describePercentile, countyLabel, areasAt, STATE_NAMES, aState, stateCoverage, confidence, isCurrent */

const css = getComputedStyle(document.body);
const C1 = css.getPropertyValue("--series-1").trim();
const C2 = css.getPropertyValue("--series-2").trim();
const C3 = css.getPropertyValue("--series-3").trim();
const SURFACE = css.getPropertyValue("--surface-1").trim();
// Two kinds of marks: confirmed (filled, orange) and likely (hollow ring, blue). Source details live in the popups.
const CONFIRMED = C2;
const LIKELY = C1;
const LABEL = { confirmed: "Confirmed TCE/PCE", likely: "Likely TCE/PCE" };
const SHOW_FIRST = 12;

const map = new maplibregl.Map({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/positron",
  center: [-96, 38.5],
  zoom: window.innerWidth < 600 ? 2.6 : 3.4,
  attributionControl: { compact: true },
  cooperativeGestures: window.matchMedia("(pointer: coarse)").matches, // two fingers to pan on phones, so the page still scrolls
});
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const $ = (id) => document.getElementById(id);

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
  line(box, "Reported", `${p.first_year}–${p.last_year}`);
  if (p.sector) line(box, "Industry", p.sector);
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
  return box;
}
// State records: cleanup cases, New Jersey urgent cases, Tennessee health reviews, dry cleaners, chemical groups.
const STATE_KIND = {
  cleanup: (p) => `${aState(p.state)} cleanup case that lists ${chemWords(p.chems)} as a possible contaminant.`,
  urgent: (p) => p.drinking_water
    ? `${STATE_NAMES[p.state]} flagged ${chemWords(p.chems)} in a drinking water well here as an urgent case.`
    : `${STATE_NAMES[p.state]} flagged ${chemWords(p.chems)} vapor getting into a building here as an urgent case.`,
  dry_cleaner: (p) => (p.state === "AZ" ? "A dry cleaner in Arizona's voluntary cleanup program. "
    : `A dry cleaner where ${STATE_NAMES[p.state]} confirmed contamination from dry-cleaning solvent. `) +
    "Most dry cleaners used PCE, but the record doesn't name the chemical.",
  health: (p) => `${STATE_NAMES[p.state]} health officials reviewed this site and list ${chemWords(p.chems)} among its chemicals.`,
  chlorinated: (p) => `${aState(p.state)} contaminated site that lists ` +
    `${p.state === "IN" ? "chlorinated compounds" : "chlorinated solvents"}, a chemical group that ` +
    "includes TCE and PCE. The record doesn't say which ones.",
};
function stateStatus(p) {
  if (p.kind === "urgent") return p.open ? "Still being addressed, per the state's records." : "The state lists the building or well as addressed.";
  if (p.kind === "dry_cleaner") return `Status: ${p.status.toLowerCase()}.`;
  if (p.kind === "chlorinated" && p.state === "MI") return `State's risk rating: ${p.status}.`;
  if (p.kind === "health") return "";
  return `Status: ${p.status}.`;
}
function stateNotes(p) {
  const notes = [];
  const site = p.kind === "cleanup" || p.kind === "health";
  if (site && p.indoor_air) notes.push("Indoor air is listed as a concern, which means vapor getting into buildings.");
  else if (site && p.vapor) notes.push("Soil vapor is listed as a concern; vapor can move into nearby buildings.");
  if (site && p.drinking_water) notes.push("Groundwater used for drinking water is listed as a concern.");
  if (p.kind === "chlorinated" && p.detail && p.state === "VT") notes.push(`Source: ${p.detail.toLowerCase()}.`);
  return notes;
}
function recordLink(p) {
  const text = { CA: "State record", FL: "State documents", VT: "State record", MI: "Michigan's site map",
    GA: "State site summary (PDF)", MO: "State record", WI: "State record",
    TN: "Tennessee's health reports on these sites",
    IN: p.url.startsWith("https://ecm.idem.in.gov/") ? "Land-use restriction document" : null,
    NY: `Look up site ${p.id} in DEC's database` }[p.state];
  const a = el("a", text || "About this state program");
  a.href = p.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function stPopup(p) {
  const box = el("div");
  box.append(el("h3", p.name || "Unnamed site"));
  line(box, "Where", `${p.city || ""}, ${p.state}`);
  box.append(el("p", STATE_KIND[p.kind](p)));
  if (stateStatus(p)) box.append(el("p", stateStatus(p)));
  for (const n of stateNotes(p)) box.append(el("p", n));
  box.append(recordLink(p));
  return box;
}
const POPUP = { tri: triPopup, sf: sfPopup, st: stPopup, chl: stPopup };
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
function card(item) {
  const p = item.props;
  const li = el("li", null, "card");
  const h = el("h3");
  const conf = confidence(item.kind, p);
  h.append(el("span", null, `dot ${conf}`), document.createTextNode(p.name || "Unnamed site"));
  li.append(h, el("p", `${LABEL[conf]} · ${describeDistance(item.miles)} · ${p.city || ""}, ${p.state || ""}`, "dist"));
  if (item.kind === "tri") {
    const lbs = (p.tce_air_lbs_last || 0) + (p.pce_air_lbs_last || 0);
    const total = (p.tce_air_lbs_total || 0) + (p.pce_air_lbs_total || 0);
    li.append(el("p", lbs > 0
      ? `A facility that reported releasing ${chemWords(p.chems)} into the air: ${pounds(lbs)} in ${p.last_year}.`
      : `A facility that reported ${chemWords(p.chems)} to EPA, with no air release in ${p.last_year}` +
        (total > 0 ? ` (${pounds(total)} since ${p.first_year}).` : ".")));
    li.append(el("p", p.active ? "Still reporting as of the latest data." : `Hasn't reported since ${p.last_year}.`, "status"));
  } else if (item.kind === "st" || item.kind === "chl") {
    li.append(el("p", STATE_KIND[p.kind](p)));
    if (stateStatus(p)) li.append(el("p", stateStatus(p), "status"));
    for (const n of stateNotes(p)) li.append(el("p", n, "status"));
    const link = el("p", null, "status");
    link.append(recordLink(p));
    li.append(link);
  } else {
    li.append(el("p", `A Superfund cleanup site where EPA found ${chemWords(p.chems)} in ${list(p.media).join(", ").toLowerCase()}.`));
    if (p.vapor) li.append(el("p", "EPA's records list soil gas, air or buildings, which means vapor getting into buildings was a concern here.", "status"));
    else if (p.groundwater) li.append(el("p", "Groundwater was affected. If you're on a private well nearby, a well test is a good idea.", "status"));
  }
  const btn = el("button", "Show on map", "show");
  btn.type = "button";
  btn.addEventListener("click", () => {
    map.flyTo({ center: item.coords, zoom: Math.max(map.getZoom(), 13) });
    popup.setLngLat(item.coords).setDOMContent(withLabel(item.kind, p, POPUP[item.kind](p))).addTo(map);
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
  c.append(el("p", "These are EPA computer estimates of the 2020 yearly average for your census tract, not measurements. " +
    "In the 2025 study of older Americans, Parkinson's risk was about 10% higher in the areas with the most outdoor TCE " +
    "than in those with the least.", "status"));
  return c;
}

function waterCard(entry, fips) {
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

async function fillArea(slot, place) {
  try {
    const [rows, waterByCounty, plumes] = await Promise.all([
      Promise.all(cellsAround(place.lat, place.lon, 25).map(loadCell)).then((r) => r.flat()),
      loadWater(),
      plumesAt(place).catch(() => []),
    ]);
    if (lastPlace !== place) return; // a newer search replaced this one
    const tract = nearestTract(rows, place.lat, place.lon);
    const entry = tract ? waterByCounty[tract.county] : null;
    slot.replaceChildren(...(plumes.length ? [plumeCard(plumes)] : []), airCard(tract), waterCard(entry, tract && tract.county));
    const st = tract && stateCoverage(tract.county);
    if (st && !st.covered) {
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

function showPlace(place) {
  lastPlace = place;
  const miles = Number($("radius").value);
  const found = findNearby(data, place.lat, place.lon, miles);
  const box = $("results");
  box.replaceChildren();
  box.append(el("h2", `Near ${place.label}`));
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
    const ol = el("ol");
    found.slice(0, SHOW_FIRST).forEach((x) => ol.append(card(x)));
    box.append(ol);
    box.append(el("p", "Distances are to one point per site. Large sites, such as military bases, can stretch for miles from that point.", "status"));
    if (found.length > SHOW_FIRST) {
      const more = el("button", `Show all ${found.length}`, "secondary more");
      more.type = "button";
      more.addEventListener("click", () => { found.slice(SHOW_FIRST).forEach((x) => ol.append(card(x))); more.remove(); });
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

// Load the site data right away, independent of the basemap, so search works even if tiles are slow.
const dataReady = Promise.all(
  ["data/tri_facilities.geojson", "data/superfund_sites.geojson", "data/state_sites.geojson", "data/chlorinated_sites.geojson",
    "data/meta.json"].map((u) => fetch(u).then((r) => r.json()))
).then(([tri, sf, st, chl, meta]) => {
  for (const f of tri.features) {
    const p = f.properties;
    p.air_total = (p.tce_air_lbs_total || 0) + (p.pce_air_lbs_total || 0);
  }
  data = { tri, sf, st, chl };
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
  map.addLayer({ id: "radius-fill", type: "fill", source: "radius", paint: { "fill-color": "#191919", "fill-opacity": 0.05 } });
  map.addLayer({ id: "radius-line", type: "line", source: "radius", paint: { "line-color": "#191919", "line-width": 1.5, "line-dasharray": [2, 2] } });

  // New Jersey groundwater plumes: drawn faintly under the points, fetched once the map is up.
  map.addSource("plumes", { type: "geojson", data: "data/nj_plumes.geojson" });
  map.addLayer({ id: "plumes", type: "fill", source: "plumes", minzoom: 7, paint: { "fill-color": C3, "fill-opacity": 0.18 } });
  map.addLayer({ id: "plumes-line", type: "line", source: "plumes", minzoom: 7, paint: { "line-color": C3, "line-width": 1 } });

  for (const [id, fc] of Object.entries({ chl, st, sf, tri })) map.addSource(id, { type: "geojson", data: fc });
  const size = ["interpolate", ["linear"], ["zoom"], 3, 3, 10, 8];
  const isLikely = { st: ["==", ["get", "kind"], "dry_cleaner"], chl: true, sf: false, tri: false };
  const current = {
    tri: ["==", ["to-string", ["get", "active"]], "true"],
    sf: ["!=", ["get", "npl_status"], "Deleted from the Final NPL"],
    st: ["==", ["to-string", ["get", "open"]], "true"],
    chl: ["==", ["to-string", ["get", "open"]], "true"],
  };
  const fade = (layer) => ["case", current[layer], 1, 0.45];
  for (const layer of ["chl", "st", "sf", "tri"]) {
    const likely = isLikely[layer];
    map.addLayer({
      id: layer, type: "circle", source: layer,
      paint: {
        // Facilities: area grows with pounds released to air (square-root scale), with a floor so small ones show.
        "circle-radius": layer === "tri"
          ? ["interpolate", ["linear"], ["sqrt", ["+", ["get", "air_total"], 1]], 1, 3, 100, 8, 1000, 18]
          : size,
        "circle-color": ["case", likely, SURFACE, CONFIRMED],
        "circle-opacity": ["case", likely, 0, ["*", 0.9, fade(layer)]],
        "circle-stroke-color": ["case", likely, LIKELY, SURFACE],
        "circle-stroke-width": ["case", likely, 2, 1],
        "circle-stroke-opacity": fade(layer),
      },
    });
  }
  const POINT_LAYERS = ["tri", "sf", "st", "chl"];

  function applyFilters() {
    const show = { confirmed: $("show-confirmed").checked, likely: $("show-likely").checked };
    const onlyCurrent = $("only-current").checked;
    for (const layer of POINT_LAYERS) {
      const conds = [];
      if (!show.likely) conds.push(["!", isLikely[layer]]);
      if (!show.confirmed) conds.push(isLikely[layer]);
      if (onlyCurrent) conds.push(current[layer]);
      map.setFilter(layer, conds.length ? ["all", ...conds] : null);
    }
    for (const id of ["plumes", "plumes-line"]) map.setLayoutProperty(id, "visibility", show.confirmed ? "visible" : "none");
  }
  for (const id of ["show-confirmed", "show-likely", "only-current"]) $(id).addEventListener("change", applyFilters);
  applyFilters();

  // One click handler for every layer so overlapping dots show the topmost one.
  map.on("click", (e) => {
    const [top] = map.queryRenderedFeatures(
      [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], // a little slack for fingers
      { layers: POINT_LAYERS }
    );
    if (top) {
      const box = withLabel(top.layer.id, top.properties, POPUP[top.layer.id](top.properties));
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
