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

// Photon (photon.komoot.io) results -> { label, lat, lon } or null. US results only.
function pickUSPlace(photon) {
  const f = (photon.features || []).find((x) => (x.properties || {}).countrycode === "US");
  if (!f) return null;
  const p = f.properties;
  const parts = [p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street || p.name, p.city || p.county, p.state, p.postcode];
  const label = [...new Set(parts.filter(Boolean))].join(", ");
  return { label, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
}

if (typeof module !== "undefined") module.exports = { milesBetween, findNearby, describeDistance, pickUSPlace };
