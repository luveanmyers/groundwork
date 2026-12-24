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
    bubble with a count; clicking it opens a list of the cards inside
    (LUV-99), since pins found from the same region sit on exactly the
    same spot and no amount of zooming would pull them apart. Done here
    in a few lines rather than with Google's add-on library, to keep the
    app free of extra downloads.

  - A pin is "lit" (bigger, title showing) while you hover it, or while
    its card is open (LUV-99: before, the title vanished as soon as the
    mouse moved off the pin you'd clicked). A lit pin is never folded
    into a cluster.
*/

const MAP_CLUSTER_PX = 44;

let mapLoadPromise = null;
let gmap = null;          // the one google.maps.Map for this page
let mapEl = null;         // its element, moved between redraws
let mapHandlers = {};
let mapItems = [];        // [{ id, kind: "pin"|"route", marker, el, lat, lng, extras }]
let mapClusterMarkers = [];
let mapActiveId = null;   // hovered (a pin, or its card in the list)
let mapSelectedId = null; // its card is open: the panel, or the phone preview
let mapClusterList = null; // the open cluster list: { key, el }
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
//   data.selectedId: the card that's open, whose pin stays lit
//   handlers:      { onClick(id), onHover(id|null), onMapClick(), onView(visibleIds, allInView) }
// Pins also carry `stage` (shown in a cluster's list).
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
      gestureHandling: "greedy",
      // Zoomed out on a tall screen, the world is shorter than the map,
      // and Google fills the rest with gray. This keeps the top and bottom
      // of the world at the edges instead (LUV-112). -180 to 180 leaves
      // sideways dragging free.
      restriction: { latLngBounds: { north: 85, south: -85, west: -180, east: 180 }, strictBounds: true },
      isFractionalZoomEnabled: true
    });
    gmap.addListener("idle", () => { clusterMapItems(); reportMapView(); });
    gmap.addListener("click", () => {
      closeClusterList();
      if (mapHandlers.onHover) mapHandlers.onHover(null);
      if (mapHandlers.onMapClick) mapHandlers.onMapClick();
    });
    // The list sits over the cluster it came from, so moving the map
    // closes it rather than leaving it pointing at the wrong place.
    gmap.addListener("dragstart", closeClusterList);
    gmap.addListener("zoom_changed", closeClusterList);
  }
  slot.innerHTML = "";
  slot.appendChild(mapEl);
  slot.insertAdjacentHTML("beforeend", `<div class="mv-credit">Locations © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors</div>`);

  mapSelectedId = data.selectedId || null;
  mapClusterList = null; // the redraw replaced the slot it was in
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
    el.className = `gpin${isLit(pin.id) ? " is-active" : ""}`;
    el.innerHTML = `<span class="gpin-label">${pin.title}</span>${pin.html}`;
    const marker = new AdvancedMarkerElement({ map: gmap, position: { lat: pin.lat, lng: pin.lng }, content: el, title: pin.titleText || "", zIndex: isLit(pin.id) ? 100 : null });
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
    mapItems.push({ id: pin.id, kind: "pin", lat: pin.lat, lng: pin.lng, marker, el, parts, title: pin.title, tile: pin.html, stage: pin.stage || "" });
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
    tag.className = `groute${isLit(route.id) ? " is-active" : ""}`;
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
// A lit pin (hovered, or its card open) stays out of the groups, so it
// always shows on its own with its title.
function clusterMapItems() {
  if (!gmap || !gmap.getProjection()) return;
  mapClusterMarkers.forEach((m) => (m.map = null));
  mapClusterMarkers = [];
  const proj = gmap.getProjection();
  const scale = Math.pow(2, gmap.getZoom());
  const groups = [];
  mapItems.filter((i) => i.kind === "pin").forEach((item) => {
    if (isLit(item.id)) { item.marker.map = gmap; return; }
    const p = proj.fromLatLngToPoint(new google.maps.LatLng(item.lat, item.lng));
    const x = p.x * scale, y = p.y * scale;
    const g = groups.find((gr) => Math.hypot(gr.x - x, gr.y - y) < MAP_CLUSTER_PX);
    if (g) g.items.push(item); else groups.push({ x, y, items: [item] });
  });
  const keys = new Set();
  groups.forEach((g) => {
    const clustered = g.items.length > 1;
    g.items.forEach((i) => (i.marker.map = clustered ? null : gmap));
    if (!clustered) return;
    const key = g.items.map((i) => i.id).sort().join("|");
    keys.add(key);
    const el = document.createElement("div");
    el.className = "gcluster";
    el.innerHTML = g.items.slice(0, 2).map((i) => i.el.querySelector(".cat-tile").outerHTML).join("") + `<b>${g.items.length}</b>`;
    const bounds = new google.maps.LatLngBounds();
    g.items.forEach((i) => bounds.extend({ lat: i.lat, lng: i.lng }));
    const marker = new google.maps.marker.AdvancedMarkerElement({ map: gmap, position: bounds.getCenter(), content: el, zIndex: 50 });
    marker.addListener("click", () => toggleClusterList(g.items, bounds, key));
    mapClusterMarkers.push(marker);
  });
  // The cluster the open list came from broke up (a hovered card was
  // pulled out of it, say): the list would be out of date, so close it.
  if (mapClusterList && !keys.has(mapClusterList.key)) closeClusterList();
}

/* ---- A cluster's list of cards (LUV-99) ---- */
// Opens over the cluster on a laptop, and as a sheet at the bottom of
// the map on a phone (the CSS moves it). It's plain HTML laid over the
// map, not a Google marker, so clicks on it never reach the map.
function toggleClusterList(items, bounds, key) {
  const wasOpen = mapClusterList && mapClusterList.key === key;
  closeClusterList();
  if (wasOpen) return;
  // The phone shows the list where its pin preview goes, so the app
  // closes the preview first.
  if (mapHandlers.onClusterOpen) mapHandlers.onClusterOpen();
  const slot = mapEl && mapEl.parentElement;
  const at = slot && containerPixel(bounds.getCenter());
  if (!at) return;

  // "Zoom in" only when zooming would actually separate them: pins on
  // exactly the same spot (several cards found by one region) never do.
  const first = items[0];
  const canZoom = gmap.getZoom() < 20 && items.some((i) => Math.abs(i.lat - first.lat) > 1e-6 || Math.abs(i.lng - first.lng) > 1e-6);

  const el = document.createElement("div");
  el.className = "gcluster-list";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", `${items.length} cards here`);
  el.innerHTML = `<h5>${items.length} cards here</h5>`
    + items.map((i) => `<button type="button" data-id="${i.id}">${i.tile}<span>${i.title}${i.stage ? `<small>${i.stage}</small>` : ""}</span></button>`).join("")
    + (canZoom ? `<button type="button" class="gcl-zoom" data-zoom="1">Zoom in</button>` : "");
  el.style.setProperty("--x", `${at.x}px`);
  el.style.setProperty("--y", `${at.y}px`);
  // Keep the map from treating presses on the list as drags or clicks.
  ["pointerdown", "mousedown", "touchstart", "dblclick", "wheel"].forEach((type) => el.addEventListener(type, (e) => e.stopPropagation()));
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    const button = e.target.closest("button");
    if (!button) return;
    closeClusterList();
    if (button.dataset.zoom) gmap.fitBounds(bounds, 90);
    else if (mapHandlers.onClick) mapHandlers.onClick(button.dataset.id);
  });
  slot.appendChild(el);
  // Too close to the top of the map to fit above the cluster: open below it.
  if (at.y - el.offsetHeight - 30 < 8) el.classList.add("is-below");
  mapClusterList = { key, el };
}

function closeClusterList() {
  if (!mapClusterList) return;
  mapClusterList.el.remove();
  mapClusterList = null;
}

// Esc closes the list first, before the app's own Esc (which closes the
// card panel or full screen). Listening on window in the capture phase
// runs this ahead of app.js's handler on document.
window.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !mapClusterList) return;
  e.stopPropagation();
  closeClusterList();
}, true);

// Where a spot on the map is, in pixels from the map's top-left corner.
function containerPixel(latLng) {
  const proj = gmap.getProjection();
  const b = gmap.getBounds();
  if (!proj || !b) return null;
  const scale = Math.pow(2, gmap.getZoom());
  const nw = proj.fromLatLngToPoint(new google.maps.LatLng(b.getNorthEast().lat(), b.getSouthWest().lng()));
  const p = proj.fromLatLngToPoint(latLng);
  let dx = p.x - nw.x;
  if (dx < 0) dx += 256; // the view crosses the date line
  return { x: dx * scale, y: (p.y - nw.y) * scale };
}

function isLit(id) {
  return !!id && (id === mapActiveId || id === mapSelectedId);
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
  paintLitItems();
}

// Marks the card that's open (the phone's preview card changes without
// a redraw, so it tells the map directly).
function selectIdeasMapItem(id) {
  mapSelectedId = id || null;
  paintLitItems();
}

function paintLitItems() {
  mapItems.forEach((item) => {
    item.el.classList.toggle("is-active", isLit(item.id));
    item.marker.zIndex = isLit(item.id) ? 100 : null;
  });
  clusterMapItems();
}

window.setoutMap = { render: renderIdeasMap, fit: fitIdeasMap, refitNextDraw: refitIdeasMapNextDraw, highlight: highlightIdeasMapItem, select: selectIdeasMapItem };
