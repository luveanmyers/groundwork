/*
  map.js
  ------
  The Ideas map (LUV-9). This is the ONLY file that talks to Google
  Maps, the same way sync.js is the only file that talks to Firestore.
  app.js never touches Google directly: it hands this file plain data
  (pins and journeys) and gets plain callbacks back (hover, click, what's
  in view). Switching map providers one day means rewriting this file
  and nothing else. See Hard-to-Change entry 16.

  Things that shape this file:

  - Billing is per MAP LOAD: every `new google.maps.Map()` counts. The
    app redraws the Ideas tab often (every edit, every sync), so the map
    is created ONCE per page and its element is moved into each new
    redraw instead of being rebuilt. Only pins and lines are redrawn.

  - Google's terms don't allow storing its map for offline use, so with
    no signal the map area says so and the list keeps working (the
    phone's offline sketch map is LUV-15).

  - Positions come from OpenStreetMap's lookup service (geocode.js), so
    OpenStreetMap is credited in the map's corner, as its terms ask.

  - Pins that sit too close together on screen merge into a cluster
    bubble with a count; clicking it zooms in. Done here in a few lines
    rather than with Google's add-on library, to keep the app free of
    extra downloads.
*/

const MAP_CLUSTER_PX = 44;

let mapLoadPromise = null;
let gmap = null;          // the one google.maps.Map for this page
let mapEl = null;         // its element, moved between redraws
let mapHandlers = {};
let mapItems = [];        // [{ id, kind: "pin"|"route", marker, el, lat, lng, extras }]
let mapClusterMarkers = [];
let mapActiveId = null;
let mapFitPending = true;
let mapFallback = null;   // where an empty map centres (the trip's destination)

// Loads Google's map code once, on first use. Google's own "callback"
// pattern: the script calls a named global function when it's ready.
function loadGoogleMaps() {
  if (mapLoadPromise) return mapLoadPromise;
  mapLoadPromise = new Promise((resolve, reject) => {
    const cfg = window.SETOUT_MAPS_CONFIG || {};
    if (!cfg.apiKey) return reject(new Error("No Maps key"));
    window.__setoutMapsReady = () => resolve(window.google.maps);
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(cfg.apiKey)}&v=weekly&libraries=marker,geometry&loading=async&callback=__setoutMapsReady`;
    s.async = true;
    s.onerror = () => { mapLoadPromise = null; reject(new Error("Google Maps couldn't load")); };
    document.head.appendChild(s);
  });
  return mapLoadPromise;
}

function mapMessageHtml(text) {
  return `<div class="mv-message">${text}</div>`;
}

// Draws (or redraws) the map inside `slot`.
//   data.pins:     [{ id, lat, lng, html, title, rough }]
//   data.routes:   [{ id, kind: "flight"|"transport", from:{lat,lng}, to:{lat,lng}, html, title, fromLabel, toLabel }]
//   data.fallback: { lat, lng } to centre on when there's nothing to show
//   data.messages: { offline, failed } text shown when the map can't load
//   handlers:      { onClick(id), onHover(id|null), onView(visibleIds, allInView) }
async function renderIdeasMap(slot, data, handlers) {
  mapHandlers = handlers || {};
  // The words come from app.js (data.messages), since what to suggest
  // depends on the screen: the laptop has the list beside the map, the
  // phone doesn't.
  const messages = data.messages || {};
  if (!navigator.onLine) {
    slot.innerHTML = mapMessageHtml(messages.offline || "The map needs a connection. Your ideas are all in the list.");
    return;
  }
  let maps;
  try {
    maps = await loadGoogleMaps();
  } catch (err) {
    slot.innerHTML = mapMessageHtml(messages.failed || "The map couldn't load right now. Your ideas are all in the list.");
    return;
  }
  // The slot may have been replaced by another redraw while Google loaded.
  if (!slot.isConnected) return;

  if (!gmap) {
    mapEl = document.createElement("div");
    mapEl.className = "mv-gmap";
    gmap = new maps.Map(mapEl, {
      mapId: window.SETOUT_MAPS_CONFIG.mapId,
      center: { lat: 56.8, lng: -4.2 },
      zoom: 6,
      disableDefaultUI: true,
      zoomControl: true,
      clickableIcons: false,
      gestureHandling: "greedy"
    });
    gmap.addListener("idle", () => { clusterMapItems(); reportMapView(); });
    gmap.addListener("click", () => mapHandlers.onHover && mapHandlers.onHover(null));
  }
  slot.innerHTML = "";
  slot.appendChild(mapEl);
  slot.insertAdjacentHTML("beforeend", `<div class="mv-credit">Locations © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors</div>`);

  drawMapItems(maps, data);
  mapFallback = data.fallback || null;
  if (mapFitPending) fitIdeasMap();
}

function drawMapItems(maps, data) {
  mapItems.forEach((item) => item.parts.forEach((p) => (p.setMap ? p.setMap(null) : (p.map = null))));
  mapItems = [];
  const { AdvancedMarkerElement } = maps.marker;

  (data.pins || []).forEach((pin) => {
    const el = document.createElement("div");
    el.className = `gpin${pin.id === mapActiveId ? " is-active" : ""}`;
    el.innerHTML = `<span class="gpin-label">${pin.title}</span>${pin.html}`;
    const marker = new AdvancedMarkerElement({ map: gmap, position: { lat: pin.lat, lng: pin.lng }, content: el, title: pin.titleText || "" });
    marker.addListener("click", () => mapHandlers.onClick && mapHandlers.onClick(pin.id));
    el.addEventListener("mouseenter", () => mapHandlers.onHover && mapHandlers.onHover(pin.id));
    el.addEventListener("mouseleave", () => mapHandlers.onHover && mapHandlers.onHover(null));
    const parts = [marker];
    // A pin found only by its region (say "Isle of Skye") sits at the
    // region's centre, so a soft circle says "somewhere around here".
    if (pin.rough) {
      parts.push(new maps.Circle({ map: gmap, center: { lat: pin.lat, lng: pin.lng }, radius: 9000,
        strokeColor: "#2E9C8A", strokeOpacity: 0.45, strokeWeight: 1, fillColor: "#2E9C8A", fillOpacity: 0.1, clickable: false }));
    }
    mapItems.push({ id: pin.id, kind: "pin", lat: pin.lat, lng: pin.lng, marker, el, parts });
  });

  (data.routes || []).forEach((route) => {
    const color = route.kind === "flight" ? "#5363E8" : "#3A8FC4";
    const path = [route.from, route.to];
    const line = new maps.Polyline({
      map: gmap, path, geodesic: route.kind === "flight",
      strokeColor: color, strokeOpacity: route.kind === "flight" ? 0 : 0.95, strokeWeight: 3.2,
      // Flights are dashed: Google draws dashes as a repeated symbol.
      icons: route.kind === "flight"
        ? [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 1, strokeColor: color, strokeWeight: 2.6, scale: 3 }, offset: "0", repeat: "14px" }]
        : []
    });
    line.addListener("click", () => mapHandlers.onClick && mapHandlers.onClick(route.id));
    // The flight's marker sits halfway along its curved (great-circle) path.
    const mid = maps.geometry.spherical.interpolate(route.from, route.to, 0.5);
    const tag = document.createElement("div");
    tag.className = `groute${route.id === mapActiveId ? " is-active" : ""}`;
    tag.style.setProperty("--c", color);
    tag.innerHTML = `<span class="gpin-label">${route.title}</span>${route.html}`;
    const midMarker = new AdvancedMarkerElement({ map: gmap, position: mid, content: tag, title: route.titleText || "" });
    midMarker.addListener("click", () => mapHandlers.onClick && mapHandlers.onClick(route.id));
    tag.addEventListener("mouseenter", () => mapHandlers.onHover && mapHandlers.onHover(route.id));
    tag.addEventListener("mouseleave", () => mapHandlers.onHover && mapHandlers.onHover(null));
    const ends = [[route.from, route.fromLabel], [route.to, route.toLabel]].map(([pos, label]) => {
      const e = document.createElement("div");
      e.className = "groute-end";
      e.style.setProperty("--c", color);
      e.innerHTML = `<i></i>${label ? `<b>${label}</b>` : ""}`;
      return new AdvancedMarkerElement({ map: gmap, position: pos, content: e });
    });
    mapItems.push({ id: route.id, kind: "route", lat: mid.lat(), lng: mid.lng(), marker: midMarker, el: tag, parts: [line, midMarker, ...ends], ends: [route.from, route.to] });
  });
  clusterMapItems();
}

// Zooms to fit everything showing. With nothing to show, centres on the
// trip's destination (or Scotland-sized default) instead.
function fitIdeasMap(fallback) {
  if (fallback !== undefined) mapFallback = fallback;
  fallback = mapFallback;
  if (!gmap) return;
  mapFitPending = false;
  const pts = [];
  mapItems.forEach((item) => (item.ends ? pts.push(...item.ends) : pts.push({ lat: item.lat, lng: item.lng })));
  if (!pts.length) {
    if (fallback) { gmap.setCenter(fallback); gmap.setZoom(8); }
    return;
  }
  if (pts.length === 1) { gmap.setCenter(pts[0]); gmap.setZoom(12); return; }
  const bounds = new google.maps.LatLngBounds();
  pts.forEach((p) => bounds.extend(p));
  gmap.fitBounds(bounds, 70);
}

// The next redraw re-fits (used when the stage selection changes).
function refitIdeasMapNextDraw() {
  mapFitPending = true;
}

// Greedy on-screen clustering: walk the pins, and fold any pin within
// MAP_CLUSTER_PX of an earlier one into that one's group.
function clusterMapItems() {
  if (!gmap || !gmap.getProjection()) return;
  mapClusterMarkers.forEach((m) => (m.map = null));
  mapClusterMarkers = [];
  const proj = gmap.getProjection();
  const scale = Math.pow(2, gmap.getZoom());
  const groups = [];
  mapItems.filter((i) => i.kind === "pin").forEach((item) => {
    const p = proj.fromLatLngToPoint(new google.maps.LatLng(item.lat, item.lng));
    const x = p.x * scale, y = p.y * scale;
    const g = groups.find((gr) => Math.hypot(gr.x - x, gr.y - y) < MAP_CLUSTER_PX);
    if (g) g.items.push(item); else groups.push({ x, y, items: [item] });
  });
  groups.forEach((g) => {
    const clustered = g.items.length > 1 && !g.items.some((i) => i.id === mapActiveId);
    g.items.forEach((i) => (i.marker.map = clustered ? null : gmap));
    if (!clustered) return;
    const el = document.createElement("div");
    el.className = "gcluster";
    el.innerHTML = g.items.slice(0, 2).map((i) => i.el.querySelector(".cat-tile").outerHTML).join("") + `<b>${g.items.length}</b>`;
    const bounds = new google.maps.LatLngBounds();
    g.items.forEach((i) => bounds.extend({ lat: i.lat, lng: i.lng }));
    const marker = new google.maps.marker.AdvancedMarkerElement({ map: gmap, position: bounds.getCenter(), content: el, zIndex: 50 });
    marker.addListener("click", () => gmap.fitBounds(bounds, 90));
    mapClusterMarkers.push(marker);
  });
}

// Tells app.js which cards are in view, so the list can follow the map.
function reportMapView() {
  if (!gmap || !mapHandlers.onView) return;
  const b = gmap.getBounds();
  if (!b) return;
  const inView = mapItems.filter((item) => (item.ends ? item.ends.some((e) => b.contains(e)) : b.contains({ lat: item.lat, lng: item.lng })));
  mapHandlers.onView(inView.map((i) => i.id), inView.length === mapItems.length);
}

// Highlights one pin or journey (from hovering its card in the list).
function highlightIdeasMapItem(id) {
  mapActiveId = id;
  mapItems.forEach((item) => {
    item.el.classList.toggle("is-active", item.id === id);
    item.marker.zIndex = item.id === id ? 100 : null;
  });
  clusterMapItems();
}

window.setoutMap = { render: renderIdeasMap, fit: fitIdeasMap, refitNextDraw: refitIdeasMapNextDraw, highlight: highlightIdeasMapItem };
