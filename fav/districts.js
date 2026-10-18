// District boundaries for the cities I live in (data/districts-*.geojson, built by scripts/build-districts.mjs from OSM)
// and point-in-polygon lookup. Browser: window.FavDistricts; Node: require (for tests).
(function (root) {
  const CITIES = { seoul: { zh: '首尔', file: 'data/districts-seoul.geojson', center: [37.5665, 126.978], zoom: 11 },
    chengdu: { zh: '成都', file: 'data/districts-chengdu.geojson', center: [30.66, 104.06], zoom: 9 } };
  const slugOf = city => Object.keys(CITIES).find(k => CITIES[k].zh === city) || null;

  // ray casting; ring = [[lng, lat], …]
  function inRing(lng, lat, ring) {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  const inPolygon = (lng, lat, poly) => inRing(lng, lat, poly[0]) && !poly.slice(1).some(h => inRing(lng, lat, h));
  function inFeature(f, lat, lng) {
    const g = f.geometry; return g.type === 'Polygon' ? inPolygon(lng, lat, g.coordinates) : g.coordinates.some(p => inPolygon(lng, lat, p));
  }
  // district name as stored in favorites.district: Seoul uses the Korean official name, Chengdu Chinese
  const districtName = f => f.properties.name;
  const locate = (geo, lat, lng) => (geo && geo.features || []).find(f => inFeature(f, lat, lng)) || null;

  const cache = {};
  function load(slug) {
    if (!cache[slug]) cache[slug] = fetch(CITIES[slug].file).then(r => { if (!r.ok) throw new Error(slug); return r.json(); });
    return cache[slug];
  }
  // district for a saved place in 首尔 / 成都 (null elsewhere or outside every district)
  async function districtFor(city, lat, lng) {
    const slug = slugOf(city); if (!slug) return null;
    try { const f = locate(await load(slug), lat, lng); return f ? districtName(f) : null; } catch (e) { return null; }
  }
  const api = { CITIES, slugOf, locate, inFeature, districtName, load, districtFor };
  root.FavDistricts = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
