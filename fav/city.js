// 我的城市 (city.html?c=seoul|chengdu): districts coloured by how many places I've been to, stats, rankings, timeline.
// Data = favorites with status been (plus 想去 for the "not yet" lists). Visitors only see public places; if a city has
// none, districts stay uncoloured so the colours can't reveal where I spend my days.
(function () {
  const OWNER_UID = 'X8BxRGYdemf6Wwb9MtQcLAxpy5q2';
  const EMU = !/github\.io$/.test(location.hostname) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const CATS = { food: ['utensils', '餐馆', '#E8613C'], cafe: ['coffee', '咖啡', '#9A6B3F'], bar: ['wine', '酒吧', '#7B5BC9'], spot: ['camera', '景点', '#0B7A8C'], stay: ['bed-double', '住宿', '#C98A0B'], shop: ['shopping-bag', '购物', '#C2397A'], other: ['star', '其他', '#4A5966'] };
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, cls = '') => `<i data-lucide="${n}"${cls ? ` class="${cls}"` : ''}></i>`;
  const icons = root => { try { lucide.createIcons({ attrs: { 'stroke-width': 1.75 }, root }); } catch (e) {} };
  let toastT = 0; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); };

  const slug = new URLSearchParams(location.search).get('c') === 'chengdu' ? 'chengdu' : 'seoul', CITY = FavDistricts.CITIES[slug];
  document.title = `${CITY.zh} · 我的城市 · Faro 的旅行`;
  document.querySelectorAll('.ct-switch a').forEach(a => { if (a.dataset.c === slug) a.setAttribute('aria-current', 'page'); });

  /* ---------- map ---------- */
  const map = L.map('map', { zoomControl: false }).setView(CITY.center, CITY.zoom);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'tiles', attribution: '&copy; OpenStreetMap contributors · 区界 © OpenStreetMap contributors' }).addTo(map);
  const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#0B7A8C';
  const grey = () => getComputedStyle(document.documentElement).getPropertyValue('--ink-2').trim() || '#4A5966';
  let geo = null, layer = null, pins = L.layerGroup().addTo(map), favs = [], user = null, owner = false, db = null, sel = null, month = null;

  // label point: centroid of the largest ring, or the bounds centre when that falls outside
  function labelPoint(f) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const ring = polys.map(p => p[0]).sort((a, b) => b.length - a.length)[0];
    let x = 0, y = 0, a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const k = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; a += k; x += (ring[j][0] + ring[i][0]) * k; y += (ring[j][1] + ring[i][1]) * k; }
    const c = a ? [y / (3 * a), x / (3 * a)] : null;
    if (c && FavDistricts.inFeature(f, c[0], c[1])) return c;
    const b = L.geoJSON(f).getBounds().getCenter(); return [b.lat, b.lng];
  }

  /* ---------- data helpers ---------- */
  const stOf = f => f.status === 'want' ? 'want' : 'been';
  const visitsOf = f => Array.isArray(f.visits) && f.visits.length ? f.visits : (f.visitedAt ? [f.visitedAt] : []);
  const nVisits = f => Math.max(1, visitsOf(f).length);
  const firstDate = f => visitsOf(f).slice().sort()[0] || (f.at ? new Date(f.at).toISOString().slice(0, 10) : '');
  const distCache = {};
  const distOf = f => f.district || (distCache[f.id] !== undefined ? distCache[f.id] : (distCache[f.id] = ((FavDistricts.locate(geo, f.lat, f.lng) || {}).properties || {}).name || ''));
  const label = name => { const ft = geo && geo.features.find(x => x.properties.name === name); if (!ft) return esc(name); const p = ft.properties; return p.zh && p.zh !== p.name ? `${esc(p.zh)} <small>${esc(p.name)}</small>` : esc(p.name); };
  const plain = name => { const ft = geo && geo.features.find(x => x.properties.name === name); return ft ? (ft.properties.zh || name) : name; };
  function inCity() { return favs.filter(f => f.city === CITY.zh || (geo && FavDistricts.locate(geo, f.lat, f.lng))); }

  /* ---------- draw ---------- */
  function draw() {
    if (!geo) return;
    const all = inCity(), been = all.filter(f => stOf(f) === 'been'), want = all.filter(f => stOf(f) === 'want');
    const hide = !owner && !been.length;   // visitors + no public check-ins: no colours at all
    const per = {}; been.forEach(f => { const d = distOf(f); if (d) per[d] = (per[d] || 0) + 1; });
    const tier = n => !n ? 0 : n === 1 ? 0.22 : n <= 3 ? 0.4 : n <= 7 ? 0.6 : 0.8;
    if (layer) map.removeLayer(layer);
    layer = L.geoJSON(geo, {
      style: f => { const n = hide ? 0 : per[f.properties.name] || 0, on = sel === f.properties.name;
        return { color: on ? accent() : grey(), weight: on ? 3 : 1.4, opacity: on ? 1 : 0.75, fillColor: n ? accent() : grey(), fillOpacity: n ? tier(n) : 0.1 }; },
      onEachFeature: (f, l) => {
        l.bindTooltip(`${esc(f.properties.zh || f.properties.name)}${f.properties.zh && f.properties.zh !== f.properties.name ? `<small>${esc(f.properties.name)}</small>` : ''}`,
          { permanent: true, direction: 'center', className: 'lbl', interactive: false });
        l.on('add', () => l.getTooltip().setLatLng(labelPoint(f)));
        l.on('click', () => { sel = f.properties.name; month = null; draw(); if (innerWidth < 768) setSheet('half'); $('#scroll').scrollTop = 0; });
      } }).addTo(map);
    fitLabels();
    pins.clearLayers();
    all.forEach(f => { const [i, , c] = CATS[f.category] || CATS.other;
      L.marker([f.lat, f.lng], { icon: L.divIcon({ className: '', html: `<div class="mk sm${stOf(f) === 'want' ? ' want' : ''}" style="--c:${c}">${ic(i)}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] }) })
        .bindPopup(`<b>${esc(f.name)}</b><br>${stOf(f) === 'want' ? '想去' : `${f.rating}★ · 去过 ${nVisits(f)} 次`}${distOf(f) ? ' · ' + esc(plain(distOf(f))) : ''}`).addTo(pins); });
    icons($('#map'));
    $('#panel').innerHTML = sel ? detail(sel, been, want) : overview(all, been, want, per, hide);
    icons($('#panel'));
  }
  // hide a label when its district is too small on screen
  function fitLabels() { if (!layer) return; layer.eachLayer(l => { const b = l.getBounds(), w = map.latLngToContainerPoint(b.getNorthEast()).x - map.latLngToContainerPoint(b.getSouthWest()).x;
    const t = l.getTooltip(); if (t && t.getElement()) t.getElement().style.display = w < 46 ? 'none' : ''; }); }
  map.on('zoomend', fitLabels);

  const row = (f, right) => { const [i, , c] = CATS[f.category] || CATS.other;
    return `<li data-go="${esc(f.id)}"><span class="emo" style="--c:${c}">${ic(i)}</span><span><b>${esc(f.name)}</b><small>${esc([plain(distOf(f)), f.cuisine].filter(Boolean).join(' · '))}</small></span>${right}</li>`; };

  function overview(all, been, want, per, hide) {
    const nD = geo.features.length, visited = geo.features.filter(f => per[f.properties.name]).length;
    const rated = been.filter(f => f.rating > 0), avg = rated.length ? (rated.reduce((s, f) => s + f.rating, 0) / rated.length).toFixed(1) : '–';
    const ym = new Date().toISOString().slice(0, 7), thisMonth = been.filter(f => firstDate(f).startsWith(ym)).length;
    if (!been.length && !owner) return `<h1 class="ct-h1">${CITY.zh} · 我的城市</h1><p class="ct-note">这里还没有公开的打卡。</p>`;
    const cats = Object.entries(CATS).map(([k, [i, n, c]]) => [n, c, been.filter(f => (f.category in CATS ? f.category : 'other') === k).length]).filter(x => x[2]);
    const maxC = Math.max(1, ...cats.map(x => x[2]));
    const often = been.slice().sort((a, b) => nVisits(b) - nVisits(a) || b.rating - a.rating).slice(0, 10);
    const best = been.slice().sort((a, b) => b.rating - a.rating || nVisits(b) - nVisits(a)).slice(0, 10);
    // timeline: months from the first check-in (at most the last 24) to now
    const months = []; const first = been.map(firstDate).filter(Boolean).sort()[0];
    if (first) { let d = new Date(first.slice(0, 7) + '-01T00:00:00'); const end = new Date(ym + '-01T00:00:00');
      while (d <= end) { months.push(d.toISOString().slice(0, 7)); d = new Date(d.getFullYear(), d.getMonth() + 1, 1, 12); } }
    const tl = months.slice(-24).map(m => [m, been.filter(f => firstDate(f).startsWith(m)).length]), maxT = Math.max(1, ...tl.map(x => x[1]));
    const greyD = geo.features.filter(f => !per[f.properties.name]).map(f => [f.properties.name, want.filter(w => distOf(w) === f.properties.name).length]);
    return `<h1 class="ct-h1">${CITY.zh} · 我的城市</h1>
      ${owner ? '<p class="ct-note">你看到的包括仅自己可见的地点。</p>' : ''}
      <div class="nums"><div><b>${been.length}</b><small>去过的地方</small></div><div><b>${hide ? '–' : visited}<small> / ${nD}</small></b><small>去过的区</small></div>
        <div><b>${avg}</b><small>平均评分</small></div><div><b>${thisMonth}</b><small>这个月新去</small></div></div>
      ${cats.length ? `<h2 class="sec2">分类</h2><div class="bars">${cats.map(([n, c, k]) => `<div class="bar" style="--c:${c}"><span>${n}</span><span class="track"><i style="width:${k / maxC * 100}%"></i></span><b>${k}</b></div>`).join('')}</div>` : ''}
      ${often.length ? `<h2 class="sec2">最常去</h2><ol class="rank">${often.map(f => row(f, `<span class="v">${nVisits(f)} 次</span>`)).join('')}</ol>` : ''}
      ${best.length ? `<h2 class="sec2">最推荐</h2><ol class="rank">${best.map(f => row(f, `<span class="v star">${f.rating}★</span>`)).join('')}</ol>` : ''}
      ${tl.length ? `<h2 class="sec2">时间线 <small class="sub">每月新打卡</small></h2><div class="tl" role="group" aria-label="每月新打卡">${tl.map(([m, k]) =>
        `<button type="button" data-m="${m}" class="${k ? '' : 'zero'}${month === m ? ' on' : ''}" aria-label="${m} 新去 ${k} 个"><i style="height:${Math.max(3, k / maxT * 70)}px"></i>${+m.slice(5)}</button>`).join('')}</div>
        ${month ? `<ol class="rank">${been.filter(f => firstDate(f).startsWith(month)).map(f => row(f, `<span class="v">${esc(firstDate(f).slice(5))}</span>`)).join('') || '<li>这个月没有新去的地方</li>'}</ol>` : ''}` : ''}
      ${!hide && greyD.length ? `<h2 class="sec2">还没去过的区 <small class="sub">${greyD.length} 个</small></h2><div class="grey">${greyD.map(([d, w]) =>
        `<button type="button" data-d="${esc(d)}">${esc(plain(d))}${w ? `<small>· 这里有 ${w} 个想去的地方</small>` : ''}</button>`).join('')}</div>` : ''}`;
  }

  function detail(name, been, want) {
    const here = been.filter(f => distOf(f) === name).sort((a, b) => b.rating - a.rating || nVisits(b) - nVisits(a)), w = want.filter(f => distOf(f) === name);
    const rated = here.filter(f => f.rating > 0), avg = rated.length ? (rated.reduce((s, f) => s + f.rating, 0) / rated.length).toFixed(1) : '–';
    return `<button type="button" class="btn btn-sm d-back" data-back>${ic('arrow-left', 'i18')}返回${CITY.zh}</button>
      <h1 class="ct-h1">${label(name)}</h1>
      <div class="nums" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div><b>${here.length}</b><small>去过的地方</small></div><div><b>${avg}</b><small>平均评分</small></div><div><b>${w.length}</b><small>想去</small></div></div>
      ${here.length ? `<h2 class="sec2">去过</h2><ol class="rank">${here.map(f => row(f, `<span class="v star">${f.rating}★</span>`)).join('')}</ol>` : '<p class="ct-note">这个区还没打卡。</p>'}
      ${w.length ? `<h2 class="sec2">想去</h2><ol class="rank">${w.map(f => row(f, '<span class="v">想去</span>')).join('')}</ol>` : ''}`;
  }

  $('#panel').addEventListener('click', e => {
    const go = e.target.closest('[data-go]'), m = e.target.closest('[data-m]'), d = e.target.closest('[data-d]');
    if (e.target.closest('[data-back]')) { sel = null; draw(); }
    if (go) { const f = favs.find(x => x.id === go.dataset.go); if (f) { if (innerWidth < 768) setSheet('min'); map.setView([f.lat, f.lng], 16); } }
    if (m) { month = month === m.dataset.m ? null : m.dataset.m; draw(); }
    if (d) { sel = d.dataset.d; draw(); $('#scroll').scrollTop = 0; }
  });

  /* ---------- phone: draggable panel (min / half / full) ---------- */
  const side = $('#side'), handle = $('#handle');
  const SHEET = { min: () => 150, half: () => Math.round(innerHeight * .46), full: () => innerHeight - 70 };
  let sheetState = 'half', dragY = null, dragStart = 0, moved = false;
  function setSheet(st) { sheetState = st; document.documentElement.style.setProperty('--peek', innerWidth < 768 ? SHEET[st]() + 'px' : '0px'); setTimeout(() => map.invalidateSize(), 340); }
  handle.addEventListener('click', () => { if (!moved) setSheet(sheetState === 'min' ? 'half' : sheetState === 'half' ? 'full' : 'min'); });
  handle.addEventListener('pointerdown', e => { dragY = e.clientY; dragStart = SHEET[sheetState](); moved = false; side.classList.add('drag'); handle.setPointerCapture(e.pointerId); });
  handle.addEventListener('pointermove', e => { if (dragY === null) return; const dy = dragY - e.clientY; if (Math.abs(dy) > 4) moved = true;
    document.documentElement.style.setProperty('--peek', Math.max(110, Math.min(SHEET.full(), dragStart + dy)) + 'px'); });
  handle.addEventListener('pointerup', e => { if (dragY === null) return; side.classList.remove('drag'); const h = dragStart + (dragY - e.clientY); dragY = null;
    if (moved) setSheet(Object.keys(SHEET).sort((a, b) => Math.abs(SHEET[a]() - h) - Math.abs(SHEET[b]() - h))[0]); setTimeout(() => { moved = false; }, 0); });
  addEventListener('resize', () => setSheet(sheetState));
  setSheet('half'); icons(document);

  /* ---------- auth + data ---------- */
  function drawAuth() {
    const a = $('#auth');
    a.innerHTML = user && !user.isAnonymous ? '' : `<button class="btn btn-sm" id="signIn">${ic('log-in', 'i18')}登录</button>`; icons(a);
    if ($('#signIn')) $('#signIn').onclick = () => (EMU ? firebase.auth().signInWithEmailAndPassword('owner@example.com', 'emulator-only') : firebase.auth().signInWithPopup(new firebase.auth.GoogleAuthProvider())).catch(er => toast('登录失败：' + er.code));
  }
  let unsub = null;
  function subscribe() {
    if (unsub) unsub();
    const col = db.collection('favorites');
    unsub = (owner ? col : col.where('private', '==', false)).onSnapshot(s => { favs = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(f => typeof f.lat === 'number' && typeof f.lng === 'number'); draw(); },
      () => { $('#panel').innerHTML = '<p class="ct-note">无法读取收藏，检查一下网络。</p>'; });
  }
  const loadScript = src => new Promise((res, rej) => { const el = document.createElement('script'); el.src = src; el.async = false; el.onload = res; el.onerror = () => rej(new Error(src)); document.head.appendChild(el); });
  FavDistricts.load(slug).then(g => { geo = g; draw(); map.fitBounds(layer.getBounds(), { padding: [16, 16] }); }).catch(() => { $('#panel').innerHTML = '<p class="ct-note">区界数据读不出来。</p>'; });
  (async () => {
    const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
    try { for (const s of [SDK + 'firebase-app-compat.js', SDK + 'firebase-auth-compat.js', SDK + 'firebase-firestore-compat.js', 'firebase-config.js']) await loadScript(s); }
    catch (e) { $('#panel').innerHTML = '<p class="ct-note">无法连接数据库。如果你在中国大陆，可能需要开启 VPN。</p>'; return; }
    if (!firebase.apps.length) firebase.initializeApp(window.FIREBASE_CONFIG);
    if (EMU) { firebase.auth().useEmulator('http://127.0.0.1:9199', { disableWarnings: true }); firebase.firestore().useEmulator('127.0.0.1', 8080); }
    db = firebase.firestore();
    firebase.auth().onAuthStateChanged(u => { user = u; owner = !!u && u.uid === OWNER_UID; drawAuth(); subscribe(); });
  })();
})();
