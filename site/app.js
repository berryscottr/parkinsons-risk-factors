"use strict";

const css = getComputedStyle(document.body);
const C1 = css.getPropertyValue("--series-1").trim();
const C2 = css.getPropertyValue("--series-2").trim();
const SURFACE = css.getPropertyValue("--surface-1").trim();

const map = new maplibregl.Map({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/positron",
  center: [-96, 38.5],
  zoom: 3.4,
  attributionControl: { compact: true },
});
map.addControl(new maplibregl.NavigationControl(), "top-right");

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

// All popup text is set with textContent, never innerHTML: the data is public but not ours.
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
const chemLabel = (c) => (Array.isArray(c) ? c : JSON.parse(c || "[]")).join(" and ");

function triPopup(p) {
  const box = el("div");
  box.append(el("h3", p.name));
  line(box, "Where", `${p.city || ""}, ${p.state || ""}`);
  line(box, "Chemicals", chemLabel(p.chems));
  if (p.tce_air_lbs_total) line(box, "TCE to air", `${fmt.format(p.tce_air_lbs_total)} lb total, ${fmt.format(p.tce_air_lbs_last)} lb in ${p.last_year}`);
  if (p.pce_air_lbs_total) line(box, "PCE to air", `${fmt.format(p.pce_air_lbs_total)} lb total, ${fmt.format(p.pce_air_lbs_last)} lb in ${p.last_year}`);
  line(box, "Reported", `${p.first_year}–${p.last_year}`);
  if (p.sector) line(box, "Industry", p.sector);
  return box;
}
function sfPopup(p) {
  const box = el("div");
  box.append(el("h3", p.name));
  line(box, "Where", `${p.city || ""}, ${p.state || ""}`);
  line(box, "Chemicals", chemLabel(p.chems));
  const media = Array.isArray(p.media) ? p.media : JSON.parse(p.media || "[]");
  line(box, "Found in", media.join(", "));
  line(box, "Status", p.npl_status || "");
  if (p.latest_decision_fy) line(box, "Latest cleanup decision", `FY${p.latest_decision_fy}`);
  line(box, "EPA ID", p.epa_id);
  return box;
}

map.on("load", async () => {
  const [tri, sf, meta] = await Promise.all(
    ["data/tri_facilities.geojson", "data/superfund_sites.geojson", "data/meta.json"].map((u) => fetch(u).then((r) => r.json()))
  );
  for (const f of tri.features) {
    const p = f.properties;
    p.air_total = (p.tce_air_lbs_total || 0) + (p.pce_air_lbs_total || 0);
  }
  document.getElementById("meta").textContent =
    `${fmt.format(meta.tri_facilities)} facilities (TRI ${meta.tri_years[0]}–${meta.tri_years[1]}), ` +
    `${fmt.format(meta.superfund_sites)} Superfund sites. Built ${meta.built}.`;

  map.addSource("sf", { type: "geojson", data: sf });
  map.addSource("tri", { type: "geojson", data: tri });

  map.addLayer({
    id: "sf", type: "circle", source: "sf",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 4, 10, 9],
      "circle-color": C2,
      "circle-stroke-color": ["case", ["get", "vapor"], "#191919", SURFACE],
      "circle-stroke-width": ["case", ["get", "vapor"], 2, 1],
      "circle-opacity": 0.9,
    },
  });
  map.addLayer({
    id: "tri", type: "circle", source: "tri",
    paint: {
      // Area grows with pounds released (square-root scale), floor 3px so small emitters stay visible.
      "circle-radius": ["interpolate", ["linear"], ["sqrt", ["+", ["get", "air_total"], 1]],
        1, 3, 100, 8, 1000, 18],
      "circle-color": C1,
      "circle-stroke-color": SURFACE,
      "circle-stroke-width": 1,
      "circle-opacity": 0.8,
    },
  });

  const popup = new maplibregl.Popup({ closeButton: true, maxWidth: "300px" });
  // One handler for both layers so overlapping dots show the topmost one, not whichever fired last.
  const render = { tri: triPopup, sf: sfPopup };
  map.on("click", (e) => {
    const layers = ["tri", "sf"].filter((id) => map.getLayoutProperty(id, "visibility") !== "none");
    const [top] = map.queryRenderedFeatures(e.point, { layers });
    if (!top) return;
    popup.setLngLat(e.lngLat).setDOMContent(render[top.layer.id](top.properties)).addTo(map);
  });
  for (const layer of ["tri", "sf"]) {
    map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
  }

  const vis = (id, on) => map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  document.getElementById("show-tri").addEventListener("change", (e) => vis("tri", e.target.checked));
  document.getElementById("show-sf").addEventListener("change", (e) => vis("sf", e.target.checked));
  document.getElementById("active-only").addEventListener("change", (e) =>
    map.setFilter("tri", e.target.checked ? ["==", ["get", "active"], true] : null));
});
