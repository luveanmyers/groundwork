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
// Inverness" has no single spot to pin. They're never looked up and
// stay "pending". How the map treats them is a LUV-9 decision.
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

function needsLookup(idea) {
  return !!idea
    && idea.location
    && idea.location.geocodeStatus === "pending"
    && !NOT_GEOCODED_TYPES.includes(idea.activityType);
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
  if (!needsLookup(idea)) return; // deleted, already found, or a Flight/Transport card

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
  if (!needsLookup(now.idea)) return;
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

window.setoutGeocode = { locate, locateAllPending };
