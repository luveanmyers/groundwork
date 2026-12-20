/*
  storage.js
  ----------
  This file is the ONLY place the rest of the app goes for trip data.
  app.js calls functions like getTrips() or addPackingItem() and trusts
  this file to handle the details.

  Where the data lives (changed in LUV-41, 2026-11):
  Trips used to be one JSON blob in this browser's localStorage, which
  meant a trip planned on the laptop never reached the phone, and Dave
  could never see it. Now trips live in Firestore, a shared database,
  and each device keeps its own offline copy of them. That's what lets
  Luvean and Dave both edit the same trip, with or without signal.

  How this file fits in:
  - It keeps an IN-MEMORY copy of every trip the signed-in person can
    see (the `synced` object below). Every get...() function reads from
    it, so reads are instant, exactly as they were with localStorage.
  - Every change updates that copy first (so the screen changes right
    away), then hands just the changed document to sync.js to save.
  - sync.js listens to Firestore and calls applyRemoteTrips() /
    applyRemoteList() below whenever data changes, here or on another
    device, which refreshes the in-memory copy.

  sync.js is the only file that talks to Firestore, and this file is
  its only caller. It's separate only because Firebase's SDK comes as
  JavaScript modules and this is a plain script.

  What's still in localStorage: one small per-device setting (which
  trip is open), under DEVICE_KEY. It deliberately doesn't sync - your
  phone and laptop can have different trips open. The old trip blob
  under "groundworkData" is left where it is and no longer read (no real
  trips were ever stored there, so nothing is migrated).
*/

const DEVICE_KEY = "setoutDevice";

// The shape of the in-memory copy. Same shape the app always used, so
// app.js doesn't need to know anything changed.
function emptyState() {
  return {
    trips: [],          // [{ id, name, destination, startDate, endDate, memberEmails, createdBy, schemaVersion, transportGaps?, dayLocations? }]
    activeTripId: null,  // which trip is open on THIS device (from DEVICE_KEY, not synced)
    packing: {},          // { [tripId]: [ {id, text, checked, category} ] }
    budget: {},            // { [tripId]: [ {id, description, amount, currency, category, date} ] }
    notes: {},               // { [tripId]: [ {id, title, body} ] }  <- confirmations, doc numbers, etc.
    ideas: {}                // { [tripId]: [ <idea card - see the Ideas section below> ] }  <- ideation board
  };
}

let synced = emptyState();
// Who's signed in, as { uid, email } - set by sync.js. New trips are
// created with this person as their first member.
let syncUser = null;
let syncReady = false;

function loadDeviceSettings() {
  try {
    return JSON.parse(localStorage.getItem(DEVICE_KEY)) || {};
  } catch (err) {
    return {};
  }
}

function saveDeviceSettings(settings) {
  localStorage.setItem(DEVICE_KEY, JSON.stringify(settings));
}

// Kept as the name the rest of this file always used: "give me the
// current data". It's now the in-memory copy rather than a fresh read
// from localStorage.
function loadState() {
  return synced;
}

// A tiny helper for generating unique-enough IDs without any library.
// IDs start with the current time, so sorting by ID keeps things in the
// order they were added - which is the order Firestore hands them back.
function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Sends one change to sync.js. If sync.js isn't loaded (it always is
// once someone's signed in), the change still shows in memory; it just
// can't be saved, and says so.
function remote(method, ...args) {
  if (window.setoutSync) window.setoutSync[method](...args);
  else console.warn(`Not saved (sync isn't running): ${method}`);
}

/* ----------------------- Called by sync.js ----------------------- */

function setSyncUser(user) {
  syncUser = user;
}

// Fresh, signed-in start: an empty copy, with this device's open trip
// restored from its own settings.
function clearSyncedData() {
  synced = emptyState();
  synced.activeTripId = loadDeviceSettings().activeTripId || null;
  syncReady = false;
  syncUser = null;
}

function applyRemoteTrips(trips) {
  synced.trips = trips;
  const ids = new Set(trips.map((t) => t.id));
  // Drop the lists of any trip that's gone (deleted, or unshared).
  ["packing", "budget", "notes", "ideas"].forEach((list) => {
    Object.keys(synced[list]).forEach((tripId) => {
      if (!ids.has(tripId)) delete synced[list][tripId];
    });
  });
}

function applyRemoteList(tripId, list, docs) {
  if (list === "ideas") {
    // Run the same migrations as before on anything read in, as a
    // safety net, so a card saved by an older version of the app on
    // some other device still has every field the screens expect.
    const before = docs;
    const temp = { ideas: { [tripId]: docs } };
    migrateIdeasInState(temp);
    docs = temp.ideas[tripId];
    saveMigratedGroups(tripId, before, docs);
  }
  synced[list][tripId] = docs;
}

// The LUV-73 migration is the first one saved back to the database, so
// the stored data itself is clean for taste learning later, not just the
// copy in memory. Only the three fields that migration touches are sent,
// and only for cards where they actually changed. Once saved, the next
// read finds nothing to change, so this runs once per card.
function saveMigratedGroups(tripId, before, after) {
  after.forEach((idea, i) => {
    const old = before[i] || {};
    const fields = {};
    if (old.activityType !== idea.activityType) fields.activityType = idea.activityType;
    if (old.category === undefined) fields.category = idea.category;
    if (!Array.isArray(old.tags)) fields.tags = idea.tags;
    if (Object.keys(fields).length) remote("updateItem", tripId, "ideas", idea.id, fields);
  });
}

function markSyncReady() {
  syncReady = true;
}

function isSyncReady() {
  return syncReady;
}

/* ---------------------------- Trips ---------------------------- */

function getTrips() {
  return loadState().trips;
}

function getActiveTrip() {
  const state = loadState();
  return state.trips.find((t) => t.id === state.activeTripId) || null;
}

// Which trip is open is a per-device choice, so it's saved on this
// device only, never synced.
function setActiveTrip(tripId) {
  synced.activeTripId = tripId;
  saveDeviceSettings({ ...loadDeviceSettings(), activeTripId: tripId });
}

function createTrip({ name, destination, startDate, endDate }) {
  const state = loadState();
  const trip = {
    id: makeId(),
    name,
    destination,
    startDate,
    endDate,
    // Who can see and edit this trip. The creator is the first member;
    // sharing adds more (LUV-42). The security rules check this list.
    memberEmails: syncUser ? [syncUser.email] : [],
    createdBy: syncUser ? syncUser.uid : null,
    // Lets a future version of the app tell which shape a trip was
    // saved in, if the shape ever has to change.
    schemaVersion: 1
  };
  state.trips.push(trip);
  // Set up empty lists for this trip in every category.
  state.packing[trip.id] = [];
  state.budget[trip.id] = [];
  state.notes[trip.id] = [];
  state.ideas[trip.id] = [];
  setActiveTrip(trip.id);
  remote("setTrip", trip.id, trip);
  return trip;
}

// The fields the Edit trip sheet can change (LUV-50). Anything else on
// the trip doc (members, transportGaps...) has its own setter.
const EDITABLE_TRIP_FIELDS = ["name", "destination", "startDate", "endDate"];

// Saves an edit to a trip's details. Only the fields whose value really
// changed are sent, so if Dave renames the trip while you move its
// dates, both edits survive: Firestore's updateDoc only touches the
// fields it's given, and each of you sent a different one. (Sending
// the whole form would quietly put back the old name.)
// Returns the list of changed fields, empty when nothing changed.
function updateTripDetails(tripId, changes) {
  const trip = loadState().trips.find((t) => t.id === tripId);
  if (!trip) return [];
  const changed = {};
  EDITABLE_TRIP_FIELDS.forEach((field) => {
    if (field in changes && changes[field] !== (trip[field] || "")) {
      changed[field] = changes[field];
    }
  });
  const fields = Object.keys(changed);
  if (!fields.length) return [];
  Object.assign(trip, changed);
  remote("updateTrip", tripId, changed);
  return fields;
}

function deleteTrip(tripId) {
  const state = loadState();
  // Everything inside the trip has to be deleted along with it -
  // Firestore won't do that on its own (see sync.js).
  const children = [];
  ["packing", "budget", "notes", "ideas"].forEach((list) => {
    (state[list][tripId] || []).forEach((item) => children.push({ list, id: item.id }));
    delete state[list][tripId];
  });
  state.trips = state.trips.filter((t) => t.id !== tripId);
  if (state.activeTripId === tripId) {
    setActiveTrip(state.trips.length ? state.trips[0].id : null);
  }
  remote("deleteTrip", tripId, children);
}

/* ---------------------------- Sharing (LUV-42) ------------------------- */
// A trip's members are the emails in its memberEmails list. Anyone on
// the list can see and edit the whole trip once they sign in with Google
// using that email (firestore.rules enforces this). Emails are stored
// lowercase so "Dave@Gmail.com" and "dave@gmail.com" are one person.

function getTripMembers(tripId) {
  const trip = loadState().trips.find((t) => t.id === tripId);
  return trip ? (trip.memberEmails || []) : [];
}

function getCurrentUserEmail() {
  return syncUser ? syncUser.email : null;
}

function addTripMember(tripId, email) {
  const trip = loadState().trips.find((t) => t.id === tripId);
  if (!trip) return;
  const clean = email.trim().toLowerCase();
  trip.memberEmails = [...(trip.memberEmails || []), clean];
  remote("addMember", tripId, clean);
}

function removeTripMember(tripId, email) {
  const trip = loadState().trips.find((t) => t.id === tripId);
  if (!trip) return;
  trip.memberEmails = (trip.memberEmails || []).filter((e) => e !== email);
  remote("removeMember", tripId, email);
}

/* ---------------- Transport gap notes (LUV-29) ---------------- */
// The calendar shows an amber "Transport" warning when two stays in a
// row are in different regions and no dated Flight or Transport card
// sits between them. Often nothing needs booking (a rental car for the
// whole trip, a local train), so the warning can be marked "sorted"
// with a note. That choice is the only part of the gap flags that's
// saved - the warnings themselves are worked out fresh on every render.
//
// Saved on the trip document as a map, keyed by the two Lodging cards
// the warning sits between:
//   transportGaps: { "<fromLodgingId>__<toLodgingId>": { note: "Rental car" } }
// Keyed by card ids on purpose: replace or delete either stay and the
// key no longer matches, so the warning comes back, because the travel
// situation really has changed. See Hard-to-Change entry 11.

function getTransportGapNotes(tripId) {
  const trip = loadState().trips.find((t) => t.id === tripId);
  return (trip && trip.transportGaps) || {};
}

function setTransportGapNote(tripId, key, note) {
  const trip = loadState().trips.find((t) => t.id === tripId);
  if (!trip) return;
  trip.transportGaps = { ...(trip.transportGaps || {}), [key]: { note } };
  // A dotted path changes just this one entry remotely, so if Dave marks
  // a different gap at the same moment, neither change is lost.
  remote("updateTrip", tripId, { [`transportGaps.${key}`]: { note } });
}

function clearTransportGapNote(tripId, key) {
  const trip = loadState().trips.find((t) => t.id === tripId);
  if (!trip || !trip.transportGaps) return;
  const rest = { ...trip.transportGaps };
  delete rest[key];
  trip.transportGaps = rest;
  remote("deleteTripField", tripId, `transportGaps.${key}`);
}

/* ---------------- Day locations (LUV-51) ---------------- */
// The Building calendar's Location row: which region you plan to be in
// each day, set before any lodging is booked so the trip's overall
// route can be mapped out first.
//
// Saved on the trip document as a map from date to place name:
//   dayLocations: { "2027-07-06": "Edinburgh", "2027-07-07": "Edinburgh" }
// One plain string per day. Days in a row with the same place are drawn
// as one bar, but that's worked out on every render, never stored.
// Keyed by date (not day 1, day 2...) so a plan stays on its date when
// the trip's dates change. See Hard-to-Change entry 12.

function getDayLocations(tripId) {
  const trip = loadState().trips.find((t) => t.id === tripId);
  return (trip && trip.dayLocations) || {};
}

// Sets the same place on one or more days in a single write. Each day
// is its own dotted path, so if Dave plans other days at the same
// moment, neither change is lost.
function setDayLocations(tripId, dates, name) {
  const trip = loadState().trips.find((t) => t.id === tripId);
  if (!trip || !dates.length) return;
  const fields = {};
  trip.dayLocations = { ...(trip.dayLocations || {}) };
  dates.forEach((date) => {
    trip.dayLocations[date] = name;
    fields[`dayLocations.${date}`] = name;
  });
  remote("updateTrip", tripId, fields);
}

// Removes one or more days. One small delete per day, for the same
// reason: it only ever touches the days you cleared.
function clearDayLocations(tripId, dates) {
  const trip = loadState().trips.find((t) => t.id === tripId);
  if (!trip || !trip.dayLocations) return;
  const rest = { ...trip.dayLocations };
  dates.forEach((date) => {
    if (!(date in rest)) return;
    delete rest[date];
    remote("deleteTripField", tripId, `dayLocations.${date}`);
  });
  trip.dayLocations = rest;
}

/* --------------------------- Packing ----------------------------- */

function getPackingItems(tripId) {
  const state = loadState();
  return state.packing[tripId] || [];
}

function addPackingItem(tripId, text, category) {
  const state = loadState();
  if (!state.packing[tripId]) state.packing[tripId] = [];
  const item = {
    id: makeId(),
    text,
    category: category || "General",
    checked: false
  };
  state.packing[tripId].push(item);
  remote("setItem", tripId, "packing", item);
}

function togglePackingItem(tripId, itemId) {
  const state = loadState();
  const item = (state.packing[tripId] || []).find((i) => i.id === itemId);
  if (!item) return;
  item.checked = !item.checked;
  remote("updateItem", tripId, "packing", itemId, { checked: item.checked });
}

function deletePackingItem(tripId, itemId) {
  const state = loadState();
  state.packing[tripId] = (state.packing[tripId] || []).filter(
    (i) => i.id !== itemId
  );
  remote("deleteItem", tripId, "packing", itemId);
}

/* ---------------------------- Budget ------------------------------ */

function getBudgetItems(tripId) {
  const state = loadState();
  return state.budget[tripId] || [];
}

function addBudgetItem(tripId, entry) {
  const state = loadState();
  if (!state.budget[tripId]) state.budget[tripId] = [];
  const item = { id: makeId(), ...entry };
  state.budget[tripId].push(item);
  remote("setItem", tripId, "budget", item);
}

function deleteBudgetItem(tripId, itemId) {
  const state = loadState();
  state.budget[tripId] = (state.budget[tripId] || []).filter(
    (i) => i.id !== itemId
  );
  remote("deleteItem", tripId, "budget", itemId);
}

/* ----------------------------- Notes ------------------------------- */
// "Notes" is where confirmation numbers, passport/visa reminders, and
// other free-text info live in phase 1 (no file/photo attachments yet).

function getNotes(tripId) {
  const state = loadState();
  return state.notes[tripId] || [];
}

function addNote(tripId, note) {
  const state = loadState();
  if (!state.notes[tripId]) state.notes[tripId] = [];
  const item = { id: makeId(), ...note };
  state.notes[tripId].push(item);
  remote("setItem", tripId, "notes", item);
}

function deleteNote(tripId, noteId) {
  const state = loadState();
  state.notes[tripId] = (state.notes[tripId] || []).filter(
    (n) => n.id !== noteId
  );
  remote("deleteItem", tripId, "notes", noteId);
}

/* ---------------------------- Ideas ------------------------------- */
// The ideation board: candidate things to do, before they're scheduled
// into the real itinerary. Card shape is finalized in
// product-decisions.md - keep this in sync with that doc if it changes.
//
// A card's column on the kanban board (The Ideas / The Plan / The
// Itinerary) is never stored directly - it's always worked out from
// `selected` and `finalized` (see columnKeyForIdea() in app.js), the
// same way currentTab/ideaFilters in app.js are kept out of storage
// because they're just a way of LOOKING at data, not the data itself.

// activityType is a fixed list (per product-decisions.md). Since LUV-73
// (2026-12-19) it holds one of two kinds of value, in one field:
//   - a CARD TYPE for logistics (flight, lodging, transport), which
//     drive their own fields and calendar behavior, or
//   - an experience GROUP for everything else (an "Activity" card).
// The field kept its old name on purpose: renaming a saved field needs a
// migration and buys nothing a user can see. Defined once here, as
// { value, label } pairs, so app.js builds menus and labels from the
// same source instead of typing the strings twice and letting them drift.
const LOGISTICS_TYPES = [
  { value: "flight", label: "Flight" },
  { value: "lodging", label: "Lodging" },
  { value: "transport", label: "Transport" }
];
const ACTIVITY_GROUPS = [
  { value: "outdoors", label: "Outdoors & Active" },
  { value: "food", label: "Food & Drink" },
  // "culture" is the stored value; LUV-94 renamed only the label, since
  // "culture" was too broad (food and nights out are culture too).
  { value: "culture", label: "History & Arts" },
  // "exploring" is the stored value from before LUV-73; only the label
  // changed, so existing cards needed no migration for this one.
  { value: "exploring", label: "Sightseeing" },
  { value: "wellness", label: "Relaxation & Wellness" },
  { value: "other", label: "Other" }
];
const ACTIVITY_TYPES = [...ACTIVITY_GROUPS, ...LOGISTICS_TYPES];

function isLogisticsType(value) {
  return LOGISTICS_TYPES.some((t) => t.value === value);
}

// Tags (LUV-73): yes/no signals that help SetOut learn what kind of trips
// someone likes. Stored as one list on the card (tags: ["guided_tour"])
// rather than a separate field per tag, so a future tag (kid-friendly,
// rainy-day...) is just a new value here, not a new field and migration.
const IDEA_TAGS = [
  { value: "guided_tour", label: "Guided tour", help: "A guide or organized tour leads it. Helps SetOut learn what kind of trips you like." }
];

function getIdeas(tripId) {
  const state = loadState();
  return state.ideas[tripId] || [];
}

// `input` carries whatever the user typed into the add-idea form -
// title, description, link, region, activityType, style, location's
// placeName, and optionally urgent/urgencyNotes/reservationNeeded/
// reserved/confirmationInfo (a card can start out already urgent or
// already reserved - see the Milan "Last Supper" case in
// product-decisions.md). Anything not passed in falls back to a
// sensible default here (not urgent, no reservation needed, not yet
// selected, geocode still pending), so app.js never has to remember to
// set every field by hand every time it adds a card.
//
// `urgent` and `reserved` are only meaningful when a reservation is
// actually needed at all, so both are forced back to false here if
// `reservationNeeded` is false - even if the form somehow sent true for
// either. That keeps "urgent with no reservation needed" and "reserved
// with no reservation needed" from ever existing as real states.
function addIdea(tripId, input) {
  const state = loadState();
  if (!state.ideas[tripId]) state.ideas[tripId] = [];

  const rawLocation = input.location || {};
  const reservationNeeded = input.reservationNeeded || false;

  const idea = {
    id: makeId(),
    title: input.title || "",
    description: input.description || "",
    link: input.link || "",
    region: input.region || "",
    activityType: input.activityType || "other",
    // `style` (guided / self-guided / ...) was removed from every screen
    // on 2026-12-19: its options overlapped, so it didn't tell us much.
    // The field is still written and old values are left on existing
    // cards on purpose, so nothing is lost if a "guided tour" signal
    // comes back later as a tag (see Product Decisions Log).
    style: input.style || "none",
    // Reserved for a finer category filled in later from Google place
    // types (never picked by hand). See LUV-73.
    category: input.category || null,
    tags: input.tags || [],
    urgent: reservationNeeded ? (input.urgent || false) : false,
    urgencyNotes: input.urgencyNotes || "",
    reservationNeeded,
    reserved: reservationNeeded ? (input.reserved || false) : false,
    // Free-text place to paste a confirmation #, phone number, pickup
    // instructions, etc. - so it's easy to find while traveling instead
    // of hunting through email folders. See product-decisions.md.
    confirmationInfo: input.confirmationInfo || "",
    // Type-specific logistics fields. Only meaningful when activityType is
    // "flight", "transport", or "lodging" - left as empty strings for
    // every other type. Flight/transport use a separate date+time for
    // departure and arrival; a real departure date/time is what makes a
    // flight card eligible for auto-scheduling onto the calendar (see
    // product-decisions.md).
    from: input.from || "",
    to: input.to || "",
    departureDate: input.departureDate || "",
    departureTime: input.departureTime || "",
    arrivalDate: input.arrivalDate || "",
    arrivalTime: input.arrivalTime || "",
    // Lodging uses a date range instead of a single date/time. checkInTime/
    // checkOutTime are separate, optional time-of-day fields (added Phase 3
    // close-out, 2026-09-11) - a placed lodging bar shows checkInTime on the
    // day it starts and checkOutTime on the day it ends. See
    // product-decisions.md "Placed-card tag display + time label".
    checkInDate: input.checkInDate || "",
    checkOutDate: input.checkOutDate || "",
    checkInTime: input.checkInTime || "",
    checkOutTime: input.checkOutTime || "",
    // Optional time for a reservation-needed item of ANY activityType (a
    // dinner reservation, a timed museum-tour slot, etc.) - independent of
    // the flight/transport/lodging logistics fields above. Deliberately
    // always optional, even when reservationNeeded is true: a reservation
    // can exist without a specific time attached (e.g. a same-day-any-time
    // booking). Added Phase 3 close-out, 2026-09-11.
    reservationTime: input.reservationTime || "",
    // Where this card sits on the Building-mode calendar, once it has a
    // spot there - either because it auto-placed itself (a confirmed
    // departure or check-in date) or because it was manually dragged into
    // a slot. slot is one of morning/midday/afternoon/evening/allday/
    // lodging. date/slot stay null until the card is actually placed.
    // span is how many contiguous slots (regular slot items) or days
    // (All Day items) it stretches across via the extend/shrink controls
    // - added Phase 3 Step 3 of the calendar port; always at least 1.
    scheduled: {
      date: (input.scheduled && input.scheduled.date) || null,
      slot: (input.scheduled && input.scheduled.slot) || null,
      span: (input.scheduled && input.scheduled.span) || 1
    },
    selected: input.selected || false,
    // A brand new idea always starts outside The Itinerary, even if
    // it's already reserved (the Milan case) - moving it into The
    // Itinerary is still a deliberate drag/click, same as selecting it
    // into The Plan at all.
    finalized: false,
    // placeName is shown as "Address or meeting point": the place you
    // physically go (the ferry pier, not the island), which is also what
    // the map geocodes and pins. The key keeps its original name because
    // renaming a saved field would need a migration (LUV-36).
    //
    // precision (LUV-8) records how exact a found location is: "address"
    // (found from placeName), "place" (from the title plus region) or
    // "region" (the region's center). null until a lookup succeeds. See
    // Hard-to-Change entry 13 before renaming any of these values.
    location: {
      placeName: rawLocation.placeName || "",
      lat: null,
      lng: null,
      geocodeStatus: "pending",
      precision: null
    },
    createdAt: new Date().toISOString()
  };
  // Flight and Transport cards are journeys, so the map draws a line
  // between their two ends instead of one pin (LUV-9). Each end has the
  // same shape as `location`. See Hard-to-Change entry 16.
  if (isJourneyType(idea.activityType)) Object.assign(idea, emptyRouteEnds());

  state.ideas[tripId].push(idea);
  remote("setItem", tripId, "ideas", idea);
  lookUpLocation(tripId, idea.id);
  return idea;
}

// General-purpose edit for everything on a card EXCEPT location - e.g.
// updateIdea(tripId, id, { reserved: true }) or
// updateIdea(tripId, id, { urgent: true, urgencyNotes: "Sells out fast" }).
//
// Why location is excluded: this does a shallow merge with
// Object.assign(idea, updates). That's fine for flat fields, but if you
// passed a partial location object through here - say
// { location: { placeName: "..." } } - it would REPLACE the whole
// location object and silently wipe out lat/lng that a geocode lookup
// already found. Use setIdeaLocation() below for anything touching
// location instead, so lat/lng/geocodeStatus/placeName can each be
// updated independently without clobbering the others.
function updateIdea(tripId, ideaId, updates) {
  const state = loadState();
  const idea = (state.ideas[tripId] || []).find((i) => i.id === ideaId);
  if (!idea) return;
  const before = { title: idea.title, region: idea.region, activityType: idea.activityType };
  const beforeEnds = { from: idea.from, to: idea.to };
  Object.assign(idea, updates);
  // Only the fields that changed are sent, so if Dave edits a different
  // field of the same card at the same time, neither edit is lost.
  remote("updateItem", tripId, "ideas", ideaId, updates);

  // A found location can go stale when the words it was found from
  // change (LUV-8). Title and region only matter when the pin did NOT
  // come from the address: a pin found from "12 High St, Portree" is
  // still right after renaming the card. A category change matters
  // because Flight and Transport cards are never looked up (see
  // geocode.js), so switching away from them needs a first lookup.
  const inputsChanged = Object.keys(before).some((key) => key in updates && updates[key] !== before[key]);
  if (inputsChanged && idea.location && idea.location.precision !== "address") {
    setIdeaLocation(tripId, ideaId, { lat: null, lng: null, geocodeStatus: "pending", precision: null });
  }

  // A journey's two ends get looked up again when their text changes, or
  // when a card becomes a Flight or Transport card for the first time.
  if (isJourneyType(idea.activityType)) {
    ["from", "to"].forEach((end) => {
      const field = end === "from" ? "fromLocation" : "toLocation";
      const becameJourney = !idea[field];
      const textChanged = end in updates && updates[end] !== beforeEnds[end];
      const typeChanged = "activityType" in updates && updates.activityType !== before.activityType;
      if (becameJourney || textChanged || typeChanged) {
        setIdeaRouteEnd(tripId, ideaId, field, { lat: null, lng: null, geocodeStatus: "pending", precision: null });
      }
    });
  }
}

// Flight and Transport are the two journey types: their From and To are
// looked up so the map can draw a line between them (LUV-9).
function isJourneyType(value) {
  return value === "flight" || value === "transport";
}

function emptyRouteEnds() {
  const end = () => ({ lat: null, lng: null, geocodeStatus: "pending", precision: null });
  return { fromLocation: end(), toLocation: end() };
}

// Same idea as setIdeaLocation below, for one end of a journey
// ("fromLocation" or "toLocation"): only the parts that changed are
// saved, so a found position is never wiped by an unrelated edit.
function setIdeaRouteEnd(tripId, ideaId, field, updates) {
  const state = loadState();
  const idea = (state.ideas[tripId] || []).find((i) => i.id === ideaId);
  if (!idea) return;
  idea[field] = { ...(idea[field] || {}), ...updates };
  const fields = {};
  Object.keys(updates).forEach((key) => { fields[`${field}.${key}`] = updates[key]; });
  remote("updateItem", tripId, "ideas", ideaId, fields);
  if (updates.geocodeStatus === "pending") lookUpLocation(tripId, ideaId);
}

// Dedicated setter for the location sub-object. Pass only what changed,
// e.g. setIdeaLocation(tripId, id, { lat: -33.9, lng: 18.4, geocodeStatus: "success" })
// after a Nominatim lookup succeeds, without touching placeName.
function setIdeaLocation(tripId, ideaId, locationUpdates) {
  const state = loadState();
  const idea = (state.ideas[tripId] || []).find((i) => i.id === ideaId);
  if (!idea) return;
  idea.location = { ...idea.location, ...locationUpdates };
  // Dotted paths ("location.lat") change just those parts of the saved
  // location, keeping the same "never wipe the rest" promise remotely.
  const fields = {};
  Object.keys(locationUpdates).forEach((key) => { fields[`location.${key}`] = locationUpdates[key]; });
  remote("updateItem", tripId, "ideas", ideaId, fields);
  // Anything that resets a location to "pending" (an edited address, a
  // changed title) asks for a fresh lookup right away.
  if (locationUpdates.geocodeStatus === "pending") lookUpLocation(tripId, ideaId);
}

// Hands an idea to geocode.js to find its map position. Same pattern as
// remote() above: if geocode.js isn't loaded, nothing breaks - the idea
// just stays "pending" until a later launch looks it up.
function lookUpLocation(tripId, ideaId) {
  if (window.setoutGeocode) window.setoutGeocode.locate(tripId, ideaId);
}

function deleteIdea(tripId, ideaId) {
  const state = loadState();
  state.ideas[tripId] = (state.ideas[tripId] || []).filter(
    (i) => i.id !== ideaId
  );
  remote("deleteItem", tripId, "ideas", ideaId);
}

// Puts back a card that was just deleted (the Undo in the board's
// toast), exactly as it was: same id, fields and calendar spot.
function restoreIdea(tripId, idea) {
  const state = loadState();
  if (!state.ideas[tripId]) state.ideas[tripId] = [];
  if (state.ideas[tripId].some((i) => i.id === idea.id)) return;
  state.ideas[tripId].push(idea);
  remote("setItem", tripId, "ideas", idea);
}

// Dedicated setter for the scheduled sub-object - same reasoning as
// setIdeaLocation() above: always pass the full { date, slot, span }
// triple rather than a partial update through updateIdea(), so dragging
// a card to a brand new spot never accidentally keeps a stale span left
// over from wherever it was placed before.
function scheduleIdea(tripId, ideaId, { date, slot, span }) {
  const state = loadState();
  const idea = (state.ideas[tripId] || []).find((i) => i.id === ideaId);
  if (!idea) return;
  idea.scheduled = { date, slot, span: span || 1 };
  remote("updateItem", tripId, "ideas", ideaId, { scheduled: idea.scheduled });
}

// Drag a placed card back to the sidebar, or hit its remove (x) button
// - either way it goes back to being an unscheduled Itinerary Building
// Block, not off The Itinerary column entirely.
function unscheduleIdea(tripId, ideaId) {
  const state = loadState();
  const idea = (state.ideas[tripId] || []).find((i) => i.id === ideaId);
  if (!idea) return;
  idea.scheduled = { date: null, slot: null, span: 1 };
  remote("updateItem", tripId, "ideas", ideaId, { scheduled: idea.scheduled });
}

// One-time migration: earlier versions of this app stored a single
// "bookingStatus" field (not_required / needed / booked) on each idea
// instead of the current reservationNeeded/reserved/finalized fields.
// This converts any idea it finds in the old shape the first time it's
// loaded, so existing trip data doesn't just disappear when the fields
// change underneath it. Called automatically on every list of ideas
// read in from sync (applyRemoteList) - nothing else needs to call this
// directly.
function migrateIdeasInState(state) {
  let changed = false;
  Object.keys(state.ideas || {}).forEach((tripId) => {
    state.ideas[tripId] = (state.ideas[tripId] || []).map((idea) => {
      let migrated = idea;

      // Migration 1: earlier versions stored a single "bookingStatus" enum
      // (not_required / needed / booked) instead of the current
      // reservationNeeded/reserved/finalized fields.
      if (migrated.reservationNeeded === undefined) {
        changed = true;
        const reservationNeeded = !!migrated.bookingStatus && migrated.bookingStatus !== "not_required";
        const reserved = migrated.bookingStatus === "booked";
        migrated = {
          ...migrated,
          reservationNeeded,
          reserved,
          confirmationInfo: migrated.confirmationInfo || "",
          // Old "Booked" cards land in the new Itinerary column; old
          // "Decided" cards land in The Plan - matches how they already
          // looked before this migration ran.
          finalized: reserved,
          urgent: !!migrated.urgent && reservationNeeded
        };
        delete migrated.bookingStatus;
      }

      // Migration 2: cards saved before Flight/Lodging/Transport existed
      // don't have the logistics fields or the calendar `scheduled` slot
      // yet. Backfill them with empty/null defaults so older trips don't
      // break when the rest of the app starts expecting these fields.
      if (migrated.scheduled === undefined) {
        changed = true;
        migrated = {
          ...migrated,
          from: migrated.from || "",
          to: migrated.to || "",
          departureDate: migrated.departureDate || "",
          departureTime: migrated.departureTime || "",
          arrivalDate: migrated.arrivalDate || "",
          arrivalTime: migrated.arrivalTime || "",
          checkInDate: migrated.checkInDate || "",
          checkOutDate: migrated.checkOutDate || "",
          scheduled: { date: null, slot: null, span: 1 }
        };
      }

      // Migration 3: cards created after `scheduled` existed but before
      // it could hold a span (Phase 3 Step 2 vs. Step 3 of the calendar
      // port) have scheduled.date/slot with no scheduled.span - the
      // field that lets a placed item stretch across multiple slots or
      // days. Backfill span: 1 so an old single-slot placement doesn't
      // break once the extend/shrink UI starts reading it.
      if (migrated.scheduled && migrated.scheduled.span === undefined) {
        changed = true;
        migrated = {
          ...migrated,
          scheduled: { ...migrated.scheduled, span: 1 }
        };
      }

      // Migration 4: cards created before checkInTime/checkOutTime/
      // reservationTime existed (Phase 3 close-out, 2026-09-11) don't have
      // them. Backfill as empty strings, same pattern as Migration 2, so
      // older trips don't break once the placed-card time chip starts
      // reading these fields.
      if (migrated.reservationTime === undefined) {
        changed = true;
        migrated = {
          ...migrated,
          checkInTime: migrated.checkInTime || "",
          checkOutTime: migrated.checkOutTime || "",
          reservationTime: migrated.reservationTime || ""
        };
      }

      // Migration 5: cards created before LUV-8 (real geocoding) have no
      // location.precision. Backfill null, meaning "not found yet". No
      // real lookups were ever stored before this, so nothing needs a
      // real value.
      if (migrated.location && migrated.location.precision === undefined) {
        changed = true;
        migrated = {
          ...migrated,
          location: { ...migrated.location, precision: null }
        };
      }

      // Migration 6 (LUV-73): the old experience list became 6 groups.
      // Land and Water both become Outdoors (Water keeps its detail in
      // the reserved `category` field); Historical becomes Culture. Cards
      // also gain `category` and `tags`, and cards tagged Guided in the
      // retired Style field get the Guided tour tag so that history
      // isn't lost. Safe to run twice: each step only fires on an old
      // value or a missing field.
      const oldType = { land: "outdoors", water: "outdoors", historical: "culture" }[migrated.activityType];
      if (oldType || migrated.category === undefined || !Array.isArray(migrated.tags)) {
        changed = true;
        const tags = Array.isArray(migrated.tags) ? migrated.tags : (migrated.style === "guided" ? ["guided_tour"] : []);
        migrated = {
          ...migrated,
          activityType: oldType || migrated.activityType,
          category: migrated.category !== undefined ? migrated.category : (migrated.activityType === "water" ? "water_beaches" : null),
          tags
        };
      }

      // Migration 7 (LUV-9): Flight and Transport cards made before route
      // lines existed get empty route ends, marked "pending" so their From
      // and To are looked up on the next launch. Nothing to save back: the
      // lookup itself saves each end once it's found.
      if (isJourneyType(migrated.activityType) && (!migrated.fromLocation || !migrated.toLocation)) {
        changed = true;
        const ends = emptyRouteEnds();
        migrated = {
          ...migrated,
          fromLocation: migrated.fromLocation || ends.fromLocation,
          toLocation: migrated.toLocation || ends.toLocation
        };
      }

      return migrated;
    });
  });
  return changed;
}
