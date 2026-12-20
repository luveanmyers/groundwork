/*
  geocode.js
  ----------
  Finds where each idea is on a map (its latitude and longitude), so the
  Map view can pin it (LUV-8). "Geocoding" just means turning words
  like "Glenfinnan Viaduct" into coordinates.

  How this file fits in:
  - storage.js asks for a lookup (window.setoutGeocode.locate) whenever
    an idea is added or the words its location comes from change. app.js
    asks once more when the app opens (locateAllPending), to catch ideas
    added offline or saved before this file existed.
  - The answer goes back through storage.js's setIdeaLocation(), like
    any other change, so it syncs to every device. This file never
    saves anything itself.
  Same relationship as sync.js: app.js only ever talks to storage.js.

  The lookup service: Nominatim, OpenStreetMap's free search. It needs
  no API key (this repo is public, so a key would be visible to anyone).
  Its usage policy shapes this file, so read it before changing how
  often or when lookups run:
  https://operations.osmfoundation.org/policies/nominatim/
  - At most 1 request per second, counted across EVERY user of the app
    together. Fine for Luvean and Dave. Sharing or selling SetOut means
    switching to a paid service or our own server - which is why the
    address lives in one constant below.
  - No search-as-you-type, and no requests on a timer. Lookups only
    happen because someone saved something, or the app just opened.
  - Results must be cached. The coordinates are saved on the idea, and
    the same search text is never sent twice in one session.
  - OpenStreetMap must be credited wherever results are shown. That's
    the real map's job (LUV-9).

  What gets searched (decided 2026-12-13, Product Decisions Log "Phase
  2a"): the most exact thing first, falling back to rougher ones.
    1. the Address or meeting point, if there is one  -> "address"
    2. the card's title plus its region                -> "place"
    3. the region on its own (its center point)        -> "region"
  The trip's destination is added to each search so "Perth" means
  Perth, Scotland rather than Perth, Australia, with a second try
  without it in case the extra words get in the way. The word on the
  right is saved as location.precision so the map can later show rough
  pins differently from exact ones.
*/

const GEOCODE_ENDPOINT = "https://nominatim.openstreetmap.org/search";

// 1.1 seconds rather than exactly 1, so clock jitter can never push two
// requests under Nominatim's one-per-second limit.
const GEOCODE_MIN_GAP_MS = 1100;

// Flight and Transport cards are journeys, not places: "Edinburgh ->
// Inverness" has no single spot to pin. Their own pin is never looked
// up; instead each end (From and To) is, so the map can draw the journey
// as a line (LUV-9, decided 2026-12-19).
const NOT_GEOCODED_TYPES = ["flight", "transport"];

// Search text -> { lat, lng }, or null for "Nominatim found nothing".
// Lives only for this session. Many ideas share a region, so the
// region fallback usually only costs one real request per region.
const geocodeCache = new Map();

// Ideas waiting their turn, as { tripId, ideaId }. One lookup at a time,
// in order, so the one-per-second limit holds however many are queued.
const geocodeQueue = [];
let geocodeRunning = false;
let lastGeocodeRequestAt = 0;

function findTripAndIdea(tripId, ideaId) {
  const trip = getTrips().find((t) => t.id === tripId);
  const idea = trip && getIdeas(tripId).find((i) => i.id === ideaId);
  return { trip, idea };
}

// The card's own pin.
function needsPlaceLookup(idea) {
  return !!idea
    && idea.location
    && idea.location.geocodeStatus === "pending"
    && !NOT_GEOCODED_TYPES.includes(idea.activityType);
}

// One end of a Flight or Transport card ("fromLocation" or "toLocation"),
// so the map can draw the journey as a line (LUV-9). An end with no text
// yet just waits.
const ROUTE_ENDS = [["from", "fromLocation"], ["to", "toLocation"]];
function needsEndLookup(idea, end, field) {
  return !!idea
    && NOT_GEOCODED_TYPES.includes(idea.activityType)
    && !!idea[field]
    && idea[field].geocodeStatus === "pending"
    && !!(idea[end] || "").trim();
}

function needsLookup(idea) {
  return needsPlaceLookup(idea) || ROUTE_ENDS.some(([end, field]) => needsEndLookup(idea, end, field));
}

// Searches for one end of a journey. Flight ends are usually airport
// codes ("EDI"), which Nominatim finds far more reliably with "airport"
// added. The trip's destination is tried as context, then left off.
function endSearchAttempts(trip, idea, end) {
  const text = (idea[end] || "").trim();
  const destination = trip.destination || "";
  const base = idea.activityType === "flight" ? `${text} airport` : text;
  const attempts = [joinSearchParts([base, destination]), joinSearchParts([base])];
  if (idea.activityType === "flight") attempts.push(joinSearchParts([text]));
  return [...new Set(attempts.filter(Boolean))];
}

// Joins the non-empty pieces into one search, dropping repeats: a
// region of "Edinburgh" on a trip whose destination is "Edinburgh,
// Scotland" searches "Edinburgh, Scotland", not "Edinburgh, Edinburgh,
// Scotland". Pieces are compared comma by comma for that reason.
function joinSearchParts(parts) {
  const kept = [];
  parts.forEach((part) => {
    (part || "").split(",").forEach((piece) => {
      const text = piece.trim();
      if (text && !kept.some((k) => k.toLowerCase() === text.toLowerCase())) kept.push(text);
    });
  });
  return kept.join(", ");
}

// Every search to try for one idea, most exact first, with no repeats.
// A title is never searched on its own without a region or destination:
// "Dinner somewhere nice" alone would pin something random.
function searchAttempts(trip, idea) {
  const destination = trip.destination || "";
  const place = idea.location.placeName || "";
  const title = idea.title || "";
  const region = idea.region || "";

  const attempts = [];
  if (place) {
    attempts.push({ precision: "address", query: joinSearchParts([place, region, destination]) });
    attempts.push({ precision: "address", query: joinSearchParts([place, destination]) });
    attempts.push({ precision: "address", query: joinSearchParts([place]) });
  }
  if (title && region) {
    attempts.push({ precision: "place", query: joinSearchParts([title, region, destination]) });
    attempts.push({ precision: "place", query: joinSearchParts([title, region]) });
  } else if (title && destination) {
    attempts.push({ precision: "place", query: joinSearchParts([title, destination]) });
  }
  if (region) {
    attempts.push({ precision: "region", query: joinSearchParts([region, destination]) });
    attempts.push({ precision: "region", query: joinSearchParts([region]) });
  }

  const seen = new Set();
  return attempts.filter((a) => {
    const key = a.query.toLowerCase();
    if (!a.query || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// The words a lookup was based on. If these change while a lookup is
// in flight (Dave renames the card mid-search), the answer is thrown
// away and the lookup runs again with the new words.
function lookupInputs(trip, idea) {
  return JSON.stringify([trip.destination, idea.location.placeName, idea.title, idea.region, idea.activityType]);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// One search. Returns { lat, lng }, or null if Nominatim found nothing.
// THROWS if the request itself failed (no signal, Nominatim down or
// asking us to slow down) - that's different from "not found", and the
// idea must stay "pending" rather than be marked failed.
async function searchNominatim(query) {
  const key = query.toLowerCase();
  if (geocodeCache.has(key)) return geocodeCache.get(key);

  const waitFor = lastGeocodeRequestAt + GEOCODE_MIN_GAP_MS - Date.now();
  if (waitFor > 0) await wait(waitFor);
  lastGeocodeRequestAt = Date.now();

  // The browser sends the site's address with this request on its own
  // (the Referer), which is how Nominatim's policy asks web apps to
  // identify themselves.
  const url = `${GEOCODE_ENDPOINT}?format=jsonv2&limit=1&accept-language=en&q=${encodeURIComponent(query)}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Nominatim answered ${response.status}`);
  const results = await response.json();
  const hit = results.length
    ? { lat: Number(results[0].lat), lng: Number(results[0].lon) }
    : null;
  geocodeCache.set(key, hit);
  return hit;
}

// Looks up one idea and saves the answer. Throws on a failed request
// (see searchNominatim) so the queue stops and tries again later.
async function geocodeOneIdea(tripId, ideaId) {
  const { trip, idea } = findTripAndIdea(tripId, ideaId);
  if (!idea) return; // deleted
  for (const [end, field] of ROUTE_ENDS) {
    if (needsEndLookup(idea, end, field)) await geocodeRouteEnd(tripId, ideaId, end, field);
  }
  if (!needsPlaceLookup(findTripAndIdea(tripId, ideaId).idea)) return; // already found, or a journey

  const inputs = lookupInputs(trip, idea);
  let found = null;
  for (const attempt of searchAttempts(trip, idea)) {
    const hit = await searchNominatim(attempt.query);
    if (hit) {
      found = { ...hit, precision: attempt.precision };
      break;
    }
  }

  // Check nothing changed during the search before saving.
  const now = findTripAndIdea(tripId, ideaId);
  if (!needsPlaceLookup(now.idea)) return;
  if (lookupInputs(now.trip, now.idea) !== inputs) return geocodeOneIdea(tripId, ideaId);

  if (found) {
    setIdeaLocation(tripId, ideaId, { lat: found.lat, lng: found.lng, geocodeStatus: "success", precision: found.precision });
  } else {
    // Nothing matched (or there was nothing to search). The Map view's
    // "Not shown on map" list tells you to try a different search term.
    setIdeaLocation(tripId, ideaId, { geocodeStatus: "failed", precision: null });
  }
  if (typeof handleLocationFound === "function") handleLocationFound();
}

// Looks up one end of a journey and saves it. Same rules as a card's own
// pin: throws on a failed request, and starts over if the text changed
// while the search was running.
async function geocodeRouteEnd(tripId, ideaId, end, field) {
  const { trip, idea } = findTripAndIdea(tripId, ideaId);
  const text = idea[end];
  let found = null;
  for (const query of endSearchAttempts(trip, idea, end)) {
    found = await searchNominatim(query);
    if (found) break;
  }
  const now = findTripAndIdea(tripId, ideaId);
  if (!now.idea || !needsEndLookup(now.idea, end, field)) return;
  if (now.idea[end] !== text) return geocodeRouteEnd(tripId, ideaId, end, field);
  setIdeaRouteEnd(tripId, ideaId, field, found
    ? { lat: found.lat, lng: found.lng, geocodeStatus: "success", precision: "place" }
    : { geocodeStatus: "failed", precision: null });
  if (typeof handleLocationFound === "function") handleLocationFound();
}

// Works through the queue one idea at a time. Stops when offline, or the
// first time a request fails, leaving the rest queued: they're retried
// when the connection comes back or the app next opens, never on a timer.
async function runGeocodeQueue() {
  if (geocodeRunning) return;
  geocodeRunning = true;
  try {
    while (geocodeQueue.length && navigator.onLine) {
      const { tripId, ideaId } = geocodeQueue[0];
      try {
        await geocodeOneIdea(tripId, ideaId);
      } catch (err) {
        console.warn("Location lookup paused until the next launch or reconnect:", err.message);
        break;
      }
      geocodeQueue.shift();
    }
  } finally {
    geocodeRunning = false;
  }
}

function locate(tripId, ideaId) {
  const queued = geocodeQueue.some((job) => job.tripId === tripId && job.ideaId === ideaId);
  // An idea already being looked up re-checks its own words when the
  // search finishes (see geocodeOneIdea), so it never needs queueing twice.
  if (!queued) geocodeQueue.push({ tripId, ideaId });
  runGeocodeQueue();
}

// Queues every idea, on every trip you can see, that's still waiting for
// a lookup.
function locateAllPending() {
  getTrips().forEach((trip) => {
    getIdeas(trip.id).forEach((idea) => {
      if (needsLookup(idea)) locate(trip.id, idea.id);
    });
  });
}

window.addEventListener("online", () => {
  if (typeof isSyncReady === "function" && isSyncReady()) locateAllPending();
});

// Where a trip's destination is, so an empty map can centre on it.
// Kept in memory only (the lookup cache above), never saved: it's a
// starting view, not part of the trip. Resolves to null when offline or
// not found, and the map falls back to its own default view.
const tripCentres = new Map();
function findCentre(trip) {
  const key = (trip.destination || "").trim();
  if (!key) return Promise.resolve(null);
  if (!tripCentres.has(key)) {
    tripCentres.set(key, searchNominatim(key).catch(() => {
      tripCentres.delete(key); // a failed request is retried next time
      return null;
    }));
  }
  return tripCentres.get(key);
}

/* ---- Google Maps links (LUV-97) ---- */
// Pasting a Google Maps link into "Address or meeting point" pins the
// card exactly where the link points, with no lookup at all. Typed
// addresses go through Nominatim (above), which can't read Google-style
// addresses well and once put "Glencoe" in Illinois. A link already
// carries the coordinates, so there's nothing to guess.
//
// Returns one of:
//   null                          - not a Google Maps link: treat as typed text
//   { kind: "pin", lat, lng, name } - coordinates found (name may be "")
//   { kind: "text", text }        - a Google search link with words, no coordinates
//   { kind: "short" }             - a maps.app.goo.gl share link (see below)
//   { kind: "unreadable" }        - a Google Maps link with nothing to pin
//
// Where the coordinates are, most exact first:
//   - "!3d55.12!4d-4.45" in the long data part of a /maps/place/ link: the
//     place's own pin.
//   - ?query=55.12,-4.45 / ?q= / ?ll= : a link to a dropped pin.
//   - "@55.10,-4.40,12z" in the path: only where the MAP was centred when
//     the link was copied, so it's the last resort, never preferred.
//
// Short share links (the Share button's maps.app.goo.gl/...) hide all of
// this behind a redirect that a web page isn't allowed to follow, so
// reading them would need server code SetOut doesn't have. For now the
// app says how to get the full link instead (from the address bar).
function parseGoogleMapsLink(text) {
  const raw = (text || "").trim();
  if (!/^https?:\/\//i.test(raw)) return null;
  let url;
  try { url = new URL(raw); } catch (e) { return null; }
  const host = url.hostname.toLowerCase();
  if (host === "maps.app.goo.gl" || host === "goo.gl") return { kind: "short" };
  const isGoogle = /(^|\.)google\.[a-z.]+$/.test(host);
  if (!isGoogle || !(host.startsWith("maps.") || url.pathname.startsWith("/maps"))) return null;

  const num = "(-?\\d{1,3}(?:\\.\\d+)?)";
  const pair = new RegExp(`^\\s*${num}\\s*,\\s*${num}\\s*$`);
  const valid = (lat, lng) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const fullText = safeDecode(url.href);
  const param = url.searchParams.get("query") || url.searchParams.get("q") || url.searchParams.get("ll") || "";

  let lat = null, lng = null;
  const candidates = [
    fullText.match(new RegExp(`!3d${num}!4d${num}`)),
    param.match(pair),
    url.pathname.match(new RegExp(`@${num},${num}`))
  ];
  for (const m of candidates) {
    if (m && valid(Number(m[1]), Number(m[2]))) { lat = Number(m[1]); lng = Number(m[2]); break; }
  }

  // The place's name, from /maps/place/<Name>/ or /maps/search/<words>/,
  // or the words of a ?query= that isn't itself coordinates. "+" means a
  // space in these links.
  const pathWords = url.pathname.match(/\/maps\/(?:place|search)\/([^/]+)/);
  let name = pathWords ? safeDecode(pathWords[1].replace(/\+/g, " ")).trim() : "";
  if (!name && param && !pair.test(param)) name = param.trim();
  if (name && pair.test(name)) name = ""; // just coordinates, not a name

  if (lat != null) return { kind: "pin", lat, lng, name };
  if (name) return { kind: "text", text: name };
  return { kind: "unreadable" };
}

function safeDecode(text) {
  try { return decodeURIComponent(text); } catch (e) { return text; }
}

window.setoutGeocode = { locate, locateAllPending, findCentre };
