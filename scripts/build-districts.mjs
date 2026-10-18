// Download district boundaries once from OpenStreetMap (Overpass, ODbL) and save simplified GeoJSON for city.html:
//   data/districts-seoul.geojson    서울 25 구        (properties: name 韩文, zh 中文)
//   data/districts-chengdu.geojson  成都 20 区县      (properties: name 中文, zh 中文)
// Run:  node scripts/build-districts.mjs   (no npm packages; Node 18+)
// The page only reads these local files and never asks an external service for boundaries.
import { writeFileSync, mkdirSync } from 'node:fs';

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];   // public servers get busy: retry, then the mirror
const CITIES = {
  seoul: { q: 'rel["name"="서울특별시"]["admin_level"="4"];rel(r:"subarea")["admin_level"="6"];out geom;', zh: t => t['name:zh-Hans'] || t['name:zh'] || t.name },
  chengdu: { q: 'rel["name"="成都市"]["admin_level"="5"];rel(r:"subarea")["admin_level"="6"];out geom;', zh: t => t.name },
};
const MAX_POINTS = 400;   // per district, after simplification

const key = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
// join way pieces into closed rings
function rings(ways) {
  const left = ways.map(w => w.slice()), out = [];
  while (left.length) {
    let ring = left.shift();
    for (let guard = 0; key(ring[0]) !== key(ring[ring.length - 1]) && guard < 10000; guard++) {
      const end = key(ring[ring.length - 1]);
      const i = left.findIndex(w => key(w[0]) === end || key(w[w.length - 1]) === end);
      if (i < 0) break;   // broken ring: keep what we have and close it
      const w = left.splice(i, 1)[0];
      ring = ring.concat(key(w[0]) === end ? w.slice(1) : w.slice().reverse().slice(1));
    }
    if (key(ring[0]) !== key(ring[ring.length - 1])) ring.push(ring[0]);
    if (ring.length >= 4) out.push(ring);
  }
  return out;
}
// Douglas–Peucker on [lng, lat]
function dp(pts, eps) {
  if (pts.length < 3) return pts;
  let idx = 0, max = 0; const [a, b] = [pts[0], pts[pts.length - 1]];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1e-12;
    const d = Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len;
    if (d > max) { max = d; idx = i; }
  }
  if (max <= eps) return [a, b];
  return dp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(dp(pts.slice(idx), eps));
}
// a closed ring starts and ends at the same point, so split it at the vertex farthest from the start first
function dpRing(ring, eps) {
  let far = 1, max = 0; ring.forEach((p, i) => { const d = Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1]); if (d > max) { max = d; far = i; } });
  return dp(ring.slice(0, far + 1), eps).slice(0, -1).concat(dp(ring.slice(far), eps));
}
const inside = (pt, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
  const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };

async function build(slug, { q, zh }) {
  let r;
  for (let i = 0; i < 6; i++) {
    r = await fetch(OVERPASS[i % 2], { method: 'POST', headers: { 'User-Agent': 'faro-trip-districts/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent('[out:json][timeout:180];' + q) }).catch(() => ({ ok: false, status: 'network' }));
    if (r.ok) break;
    console.log(`${slug}: Overpass ${r.status}, retrying…`); await new Promise(res => setTimeout(res, 10000 * (i + 1)));
  }
  if (!r.ok) throw new Error(`${slug}: Overpass ${r.status}`);
  const rels = (await r.json()).elements.filter(e => e.type === 'relation');
  const features = rels.map(rel => {
    const ways = role => rel.members.filter(m => m.type === 'way' && m.role === role && m.geometry).map(m => m.geometry.map(g => [g.lon, g.lat]));
    const outers = rings(ways('outer')), inners = rings(ways('inner'));
    const polys = outers.map(o => [o]); inners.forEach(h => { const p = polys.find(pp => inside(h[0], pp[0])); if (p) p.push(h); });
    // simplify until the district has at most MAX_POINTS points
    let eps = 0.00005, out;
    for (;;) {
      out = polys.map(p => p.map(ring => dpRing(ring, eps).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)])).filter(ring => ring.length >= 4)).filter(p => p.length);
      if (out.reduce((n, p) => n + p.reduce((m, ring) => m + ring.length, 0), 0) <= MAX_POINTS || eps > 0.01) break;
      eps *= 1.4;
    }
    const t = rel.tags;
    return { type: 'Feature', properties: { name: t.name, zh: zh(t), osm: rel.id }, geometry: out.length === 1 ? { type: 'Polygon', coordinates: out[0] } : { type: 'MultiPolygon', coordinates: out } };
  }).filter(f => f.geometry.coordinates.length).sort((a, b) => a.properties.zh.localeCompare(b.properties.zh, 'zh'));
  mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../data/districts-${slug}.geojson`, import.meta.url),
    JSON.stringify({ type: 'FeatureCollection', attribution: '区界 © OpenStreetMap contributors (ODbL)', features }) + '\n');
  console.log(`${slug}: ${features.length} districts, ${features.reduce((n, f) => n + JSON.stringify(f.geometry).split('],[').length, 0)} points`);
}

for (const [slug, c] of Object.entries(CITIES)) { await build(slug, c); await new Promise(r => setTimeout(r, 5000)); }   // be gentle with Overpass
