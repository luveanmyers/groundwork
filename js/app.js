/*
  app.js
  ------
  This file controls what's on screen. It reads data through the functions
  in storage.js (getTrips, addPackingItem, etc.) and turns that data into
  HTML, then puts that HTML into the page.

  The pattern used here is deliberately simple for learning purposes:
    1. Something happens (the app loads, or you click a button).
    2. We call a "render" function.
    3. The render function asks storage.js for the current data.
    4. It builds an HTML string from that data and drops it into a
       container element with .innerHTML = "...".
    5. Buttons in that HTML call plain global functions (e.g.
       onclick="showTab('packing')") which usually change a tiny bit of
       state and then call a render function again.

  This "re-render everything from data" approach is less efficient than
  frameworks like React, but it's much easier to follow when you're
  learning, because there's no hidden magic - the UI is always just a
  direct reflection of whatever data storage.js is holding.
*/

// ---- View state (kept in memory only, never saved or synced) ----
// Which bottom-nav tab is currently showing, while inside a trip.
// A trip always opens on Ideas (LUV-47), whether it's new or reopened:
// planning starts from ideas, and a new trip has no itinerary to show
// yet. It deliberately doesn't remember the last tab you used.
const TRIP_START_TAB = "ideas";
let currentTab = TRIP_START_TAB;

// Which Ideas-tab filters are currently applied. "all" means that filter
// isn't narrowing anything. Kept in memory only (like currentTab) - a
// filter is a way of looking at your ideas, not part of the ideas
// themselves, so it doesn't belong in storage.js.
// `stages` (LUV-100) is the Stage filter on the computer's Planning
// page: empty means every stage. Urgent was retired as a filter (and
// from cards) the same day; saved `urgent` values are left alone.
function defaultIdeaFilters() {
  return {
    stages: [],
    activityType: "all",
    region: "all",
    reservation: "all"
  };
}
let ideaFilters = defaultIdeaFilters();

// How the Ideas board looks right now, not the ideas themselves, so -
// like currentTab and ideaFilters above - these live in memory only and
// reset when you switch trips: which card's side panel is open, whether
// the Filters popover or the phone's add sheet is open, the category
// quick add will use next, and the card that was just added (it pops
// in). The drags themselves live with their code: "Dragging cards
// between columns" (board) and "Calendar drag, stretch and auto-scroll".
let openIdeaId = null;
let panelJustOpened = false;
let isFilterOpen = false;
let isAddSheetOpen = false;
// Quick add is hidden until the Add idea pill opens it (Dec 16 review):
// one way in, so the board doesn't show two add buttons. On the board it
// opens at the top of Ideas; on the map it opens in a small box under
// the pill, so you keep your place on the map.
let isQuickAddOpen = false;
let isMapQuickAddOpen = false;
let quickAddCategory = "outdoors";
let justAddedIdeaId = null;

// Which placed calendar card (if any) currently has its click-to-edit
// popover open. Same in-memory, view-only treatment as openIdeaId
// above - it resets on trip switch and doesn't survive a reload, which
// is fine since it's just "what's open right now," not saved data.
let openCalendarPopoverIdeaId = null;

// Which specific rendered DOM element the open popover is anchored
// to - needed because a single idea can now render in TWO places at
// once (a cross-day flight's real departure card, plus its derived
// arrival echo - see calendarArrivalEchoHtml() below). Positioning by
// idea id alone would always find the FIRST matching element in the
// DOM regardless of which one was actually clicked.
let openCalendarPopoverAnchorKey = null;

// Which amber transport warning (LUV-29), if any, has its popover open,
// by its gap key ("<fromLodgingId>__<toLodgingId>"). It shares the
// card popover's slot on screen, so at most one of this and
// openCalendarPopoverIdeaId is ever set.
let openTransportGapKey = null;

// Which red sign on the Lodging row (LUV-52), if any, has its details
// popup open: "gap-<first night>" for a night with no bed, or
// "group-<first stay's id>" for a "Pick one" box of stays sharing a
// night. Shares the card popover's slot too.
let openFlagKey = null;

// The calendar's place panel (LUV-22 step 4b-3), in the side panel's
// slot: openPlaceDay is the first day of the place it's showing (or the
// day "+ Place" was clicked on). placeDraft holds a new place that
// isn't saved yet - { from, to, name } - so picking its days or typing
// its name survives a re-render (Dave planning another day, say). Only
// one of openIdeaId / openPlaceDay is ever set.
let openPlaceDay = null;
let placeDraft = null;

function isCalendarPopoverOpen() {
  return !!(openCalendarPopoverIdeaId || openTransportGapKey || openFlagKey);
}


// Which view the Ideas tab is showing: the kanban "board" (the
// original/default) or the newer "map" view for comparing candidates
// geographically. See product-decisions.md's "Map view" section and
// mockup/map-table-mockup.html (retired once this was confirmed) for
// what was reviewed before this got built. Same in-memory-only
// treatment as everything else in this block.
let ideasView = "board";

// The card's stage when its panel opened, so closing the panel can tell
// whether it moved (and say so with an Undo).
let panelOpenedColumn = null;

// Map view (LUV-9). Which cards are inside the map's current view
// (null until the map reports, meaning "show everything"), which card
// the mouse is over, and the trip the map last drew - switching trips
// re-fits the map.
let mapInViewIds = null;
let mapHoverId = null;
let mapDrawnTripId = null;
// Full-screen map (Dec 19 review). In memory only and deliberately not
// remembered: the list is how you find a card, so the map always opens
// in the normal layout.
let isMapFullScreen = false;

// Which top-level screen is showing: "home" (the trip gallery, which
// replaced the separate My Trips list in the LUV-22 redesign),
// "pastTrips" (trips that are over, reached from Home), "newTrip"
// (the create-trip form), or "trip"
// (inside an active trip - itinerary/packing/etc. tabs). In-memory
// only, like everything else in this block - always starts back at
// "home" on a fresh load, by design (see product-decisions.md's Home
// screen section), even if a trip is still active - the hero banner
// on Home is what lets you jump straight back in.
let currentScreen = "home";

// The sheet behind the trip's name on phones and tablets (LUV-112): Edit,
// Share, and sync. In-memory only.
let isTripSheetOpen = false;

// ---- Sign-in state (LUV-40) ----
// Who's signed in on this device, as reported by auth.js. In memory
// only - Firebase itself remembers the sign-in between launches.
//   "checking"  start-up, before Firebase has answered (a split second,
//               even offline) - nothing is drawn yet, so the sign-in
//               screen never flashes up for someone already signed in
//   "signedOut" show the sign-in screen
//   "signedIn"  show the app
let authState = "checking";
let signedInEmail = null;
// The Google account's name, for the sidebar's account row. Can be
// empty (not every Google account has one), so the email stands in.
let signedInName = null;
// What the sign-in screen is doing: "idle", "waiting" (Google's window
// is open) or "failed" (it closed or errored before finishing).
let signInStatus = "idle";

// ---- Sync status and the account panel (LUV-43) ----
// What the small status label says, as reported by sync.js:
// "synced", "syncing", "waiting" or "offline". unsyncedChanges is true
// whenever anything on this device hasn't reached the server yet, even
// for the split second before the label would change - it's what the
// sign-out check uses. isAccountOpen: the "Sync and account" panel.
let syncStatus = "synced";
let unsyncedChanges = false;
let isAccountOpen = false;

// Grabs the single element we render everything into.
function appRoot() {
  return document.getElementById("app");
}

// The main entry point. Decides which top-level screen to show, based
// on currentScreen. Home is deliberately NOT gated on whether a trip
// exists - it's always reachable, and its hero banner is what shows/
// hides depending on trip state (see renderHomeScreen below).
function render() {
  // Nothing in the app shows until someone is signed in on this device.
  if (authState === "checking") {
    appRoot().innerHTML = "";
    renderSidebar();
    return;
  }
  if (authState === "signedOut") {
    renderSignInScreen();
    renderSidebar();
    return;
  }
  // Signed in, but trips haven't finished loading from the device's
  // copy yet (usually a split second). Drawing now would flash an
  // empty "no trips" Home before the real ones arrive.
  if (!isSyncReady()) {
    appRoot().innerHTML = "";
    renderSidebar();
    return;
  }

  if (currentScreen === "pastTrips") {
    renderPastTripsScreen();
  } else if (currentScreen === "newTrip") {
    renderNewTripScreen();
  } else if (currentScreen === "trip") {
    const trip = getActiveTrip();
    if (!trip) {
      // Active trip vanished (e.g. deleted) - fall back to Home rather
      // than rendering a blank screen.
      currentScreen = "home";
      renderHomeScreen();
    } else {
      renderTripScreen(trip);
    }
  } else {
    renderHomeScreen();
  }

  // The account panel can open from any screen, so it's added here, on
  // top of whichever one was just drawn.
  if (isAccountOpen) appRoot().insertAdjacentHTML("beforeend", accountPanelHtml());

  // The desktop sidebar sits outside #app, so it's redrawn here, after
  // the screen is chosen (a trip that vanished falls back to Home above).
  renderSidebar();
}

/* ---------------------------- Sign-in (LUV-40) --------------------------- */
// The sign-in screen and the handlers around it. auth.js does the
// actual talking to Firebase; these only decide what to show. Reviewed
// first as mockup/sign-in-mockup.html.

// Called by auth.js at start-up and whenever someone signs in or out.
function handleAuthChange(user) {
  authState = user ? "signedIn" : "signedOut";
  signedInEmail = user ? user.email : null;
  signedInName = user ? (user.displayName || "") : null;
  signInStatus = "idle";
  if (!user) {
    // A fresh sign-in always starts from Home, not wherever the last
    // person left off.
    currentScreen = "home";
    isAccountOpen = false;
  }
  render();
}

// If auth.js couldn't load at all (e.g. the very first launch with no
// signal, before the service worker has a copy of Firebase), show the
// sign-in screen rather than a blank page. It will say it's offline.
function handleAuthLoadFailed() {
  if (authState !== "checking") return;
  authState = "signedOut";
  render();
}

async function handleSignIn() {
  if (!window.setoutAuth || !navigator.onLine) return;
  signInStatus = "waiting";
  render();
  try {
    // On success there's nothing to do here: auth.js reports the new
    // user through handleAuthChange(), which draws the app.
    await window.setoutAuth.signIn();
  } catch (err) {
    // Closed the window, pop-up blocked, network dropped... all mean the
    // same thing to the person: nothing changed, try again.
    console.warn("Sign-in didn't finish:", err.code || err);
    signInStatus = "failed";
    render();
  }
}

// Signs out on THIS device only. Trips live in the account, so nothing
// is lost - signing back in brings everything back.
// Changes still waiting to sync can't be sent once signed out (the
// server only accepts them from the person who made them), so in that
// case it asks first. Used by the sidebar, the account panel, and Home's
// "Switch account" - switching is signing out, because the sign-in
// screen always asks which Google account to use.
async function handleSignOut() {
  if (unsyncedChanges && !confirm("Some changes on this device haven't synced yet. If you sign out now, they'll be lost.\n\nSign out anyway?")) {
    return;
  }
  isAccountOpen = false;
  isSidebarMenuOpen = false;
  if (window.setoutAuth) await window.setoutAuth.signOut();
}

function renderSignInScreen() {
  const offline = !navigator.onLine;
  const waiting = signInStatus === "waiting";

  let message = "";
  if (offline) {
    message = `<div class="signin-msg">You're offline. The first sign-in on a device needs a connection. After that, SetOut works without one.</div>`;
  } else if (signInStatus === "failed") {
    message = `<div class="signin-msg">Sign-in didn't finish, so nothing changed. Try again.</div>`;
  }

  const help = offline || signInStatus === "failed"
    ? ""
    : `<p class="signin-help">${waiting
        ? "Finish signing in on Google's screen. Google always asks which account to use."
        : "Use the Google account you'll plan with. Trips are shared with the people you invite."}</p>`;

  appRoot().innerHTML = `
    <main class="signin-screen">
      <h1 class="signin-lockup" aria-label="SetOut">${brandLockupSvg()}</h1>
      <p class="signin-tagline">Plan the trip together. Take it with you.</p>
      <button class="google-btn" type="button" onclick="handleSignIn()" ${offline || waiting ? "disabled" : ""}>
        ${googleMarkSvg()}${waiting ? "Signing in&hellip;" : "Sign in with Google"}
      </button>
      ${message}
      ${help}
    </main>
  `;
}

// Google's "G" mark for the sign-in button, per Google's own sign-in
// button guidance.
function googleMarkSvg() {
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
}

/* ------------------------ Live updates (LUV-41) ------------------------- */
// sync.js calls these. handleSyncReady() once, when a signed-in
// person's trips have finished loading; handleRemoteChange() whenever
// trip data changes because of ANOTHER device (Dave's phone, your
// laptop). Changes made on this device are already on screen, so
// sync.js doesn't call it for those.

function handleSyncReady() {
  markSyncReady();
  render();
  // Look up any ideas still waiting for a map position: ones added
  // offline, ones whose lookup was cut off, and (once, after LUV-8
  // shipped) every idea saved before real geocoding existed.
  if (window.setoutGeocode) window.setoutGeocode.locateAllPending();
}

// geocode.js calls this when a lookup finishes. Only the Map view shows
// lookup results, so there's no point redrawing anything else - and
// redrawing goes through handleRemoteChange() so it waits if you're
// typing or dragging, exactly like a change from another device.
function handleLocationFound() {
  if (currentScreen === "trip" && currentTab === "ideas" && ideasView === "map") handleRemoteChange();
}

// Called by sync.js whenever the sync status changes (LUV-43). Only the
// status label and the panel's status card are swapped out, not the
// whole screen, so this can never interrupt typing or a drag.
function handleSyncStatus(status, unsent) {
  unsyncedChanges = unsent;
  if (status === syncStatus) return;
  syncStatus = status;
  document.querySelectorAll("[data-sync-status]").forEach((el) => { el.outerHTML = syncStatusHtml(); });
  document.querySelectorAll("[data-sync-card]").forEach((el) => { el.outerHTML = syncCardHtml(); });
  document.querySelectorAll("[data-sync-pill]").forEach((el) => { el.outerHTML = syncPillHtml(); });
  document.querySelectorAll("[data-sync-row]").forEach((el) => { el.innerHTML = tripSheetSyncHtml(); });
}

// Redraws to show the other device's change - but never while you're
// typing in a field or dragging a card. Redrawing replaces the whole
// screen, which would wipe half-typed text or drop the card mid-drag.
// In those cases it waits: until you leave the field, or the drag ends.
let remoteRedrawWaiting = false;
function handleRemoteChange() {
  if (authState !== "signedIn" || !isSyncReady()) return;

  const focused = document.activeElement;
  const typing = focused && appRoot().contains(focused) && focused.matches("input, textarea, select");
  if (typing) {
    // Check again every half second until the field is let go. (A
    // "focus left the field" event would be neater, but browsers don't
    // fire it reliably in every case, and a missed one would leave the
    // screen stale.) If focus moved into another field, it keeps waiting.
    if (!remoteRedrawWaiting) {
      remoteRedrawWaiting = true;
      setTimeout(() => {
        remoteRedrawWaiting = false;
        handleRemoteChange();
      }, 500);
    }
    return;
  }
  // Don't redraw under a card that's being dragged or stretched (on the
  // board or the calendar); try again shortly.
  if (boardDrag || calDrag || calStretch || stayStretch) {
    setTimeout(handleRemoteChange, 300);
    return;
  }
  render();
}

// Going on/offline only changes what the sign-in screen says, so only
// redraw while it's showing (redrawing the app itself could interrupt
// someone typing).
window.addEventListener("online", () => { if (authState === "signedOut") render(); });
window.addEventListener("offline", () => { if (authState === "signedOut") render(); });

/* ------------------------- Navigation helpers ------------------------- */
// Every screen change goes through one of these three, so there's a
// single place that closes any open sheet or panel and re-renders - no
// screen-switching code path can forget to do either.

function goHome() {
  currentScreen = "home";
  isTripSheetOpen = false;
  isShareOpen = false;
  isEditTripOpen = false;
  isAccountOpen = false;
  render();
}

function goToScreen(screen) {
  currentScreen = screen;
  isTripSheetOpen = false;
  isShareOpen = false;
  isEditTripOpen = false;
  isAccountOpen = false;
  render();
}

/* ---------------------------- Small icon svgs --------------------------- */
// Plain inline SVGs (not an icon font/library, to keep this dependency-
// free) reused across the hamburger dropdown and the Home bento tiles.
// `cls` lets a caller add "tile-icon" for the bigger bento sizing; the
// dropdown uses the default (no class) size below.

function homeIconSvg(cls) {
  return `<svg class="${cls || ""}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg>`;
}

/* SetOut logo (LUV-84, decided 2026-12-16): "Set" + mark + "Out",
   matching the marketing site. The mark sits between the two halves of
   the name, drawing the Set/Out split the name is built on: a solid
   square (where the trip starts), dots that grow as they travel, and an
   open ring (the part not planned yet). The earlier lockup, where the
   mark stood in for the S, read as "etOut" at a glance; it's kept only
   for the app icon.
   The letters are traced from Bricolage Grotesque ExtraBold, the site's
   wordmark font, so this is a drawing, not text: it looks identical on
   every device and needs no font download. The site's mark is white on
   a dark photo; here it uses the app's ink square and purple-to-coral
   dots so it reads on the light header.
   The screen's own <h1>/aria-label carries the name "SetOut" for screen
   readers, so the drawing itself is hidden from them. */
const SETOUT_LOGO_SVG = `<svg aria-hidden="true" focusable="false" viewBox="-40 -736 5243 872"><path fill="#1A1420" d="M331 14Q267 14 215 2Q163 -10 125 -34Q87 -59 65 -97Q43 -135 39 -185L180 -232Q183 -190 204 -162Q225 -134 260 -120Q296 -107 340 -107Q382 -107 410 -118Q439 -128 454 -144Q468 -161 468 -180Q468 -202 449 -216Q430 -231 397 -242Q364 -252 320 -262Q270 -274 222 -288Q174 -302 135 -324Q96 -347 74 -382Q51 -418 51 -472Q51 -533 82 -578Q113 -623 173 -648Q233 -674 321 -674Q408 -674 469 -649Q530 -624 563 -580Q596 -535 599 -476L455 -435Q455 -464 446 -486Q436 -508 419 -522Q402 -537 377 -544Q352 -552 320 -552Q282 -552 256 -543Q229 -534 216 -520Q203 -505 203 -486Q203 -462 224 -446Q244 -431 280 -420Q315 -410 358 -400Q401 -391 447 -378Q493 -364 533 -342Q573 -320 598 -282Q622 -245 622 -188Q622 -127 590 -82Q557 -36 492 -11Q427 14 331 14ZM951 14Q885 14 833 -4Q781 -21 744 -55Q708 -89 689 -139Q670 -189 670 -254Q670 -317 688 -370Q707 -423 742 -462Q776 -500 826 -521Q877 -542 940 -542Q1004 -542 1052 -522Q1101 -501 1132 -461Q1164 -421 1179 -364Q1194 -306 1189 -232L825 -229Q830 -168 860 -138Q895 -101 950 -101Q977 -101 995 -108Q1013 -116 1024 -128Q1036 -139 1042 -153Q1049 -167 1053 -180L1193 -150Q1185 -113 1168 -83Q1150 -53 1120 -31Q1091 -9 1050 2Q1008 14 951 14ZM829 -313 1042 -315Q1042 -340 1034 -359Q1021 -390 996 -404Q971 -419 942 -419Q907 -419 880 -400Q854 -381 839 -345Q833 -331 829 -313ZM1473 13Q1380 13 1336 -36Q1292 -86 1292 -195V-402H1217L1220 -527H1274Q1306 -528 1322 -537Q1339 -546 1343 -571L1356 -645H1447V-528H1574V-397H1447V-202Q1447 -168 1464 -152Q1480 -136 1514 -136Q1533 -136 1550 -140Q1567 -144 1578 -151V-2Q1546 8 1520 10Q1493 13 1473 13Z"/><rect x="1767" y="-474" width="291" height="291" rx="79" fill="#20296A" transform="rotate(-18 1913 -316)"/><circle cx="2270" cy="-215" r="53" fill="#5c3e97"/><circle cx="2481" cy="-330" r="69" fill="#944f8b"/><circle cx="2732" cy="-417" r="85" fill="#cc6080"/><circle cx="3089" cy="-359" r="145" fill="none" stroke="#e8687a" stroke-width="69"/><path fill="#1A1420" d="M3798 14Q3726 14 3668 -8Q3610 -30 3568 -73Q3527 -116 3505 -180Q3483 -243 3483 -327Q3483 -445 3524 -522Q3566 -598 3639 -636Q3712 -674 3804 -674Q3875 -674 3933 -652Q3991 -630 4032 -587Q4074 -544 4096 -480Q4119 -415 4119 -331Q4119 -244 4095 -180Q4072 -115 4029 -72Q3987 -29 3928 -8Q3869 14 3798 14ZM3803 -112Q3852 -112 3885 -136Q3919 -161 3936 -208Q3954 -254 3954 -321Q3954 -392 3936 -442Q3918 -491 3883 -516Q3849 -542 3799 -542Q3751 -542 3717 -518Q3684 -493 3666 -446Q3648 -398 3648 -329Q3648 -277 3658 -236Q3669 -196 3688 -168Q3707 -141 3736 -126Q3766 -112 3803 -112ZM4386 14Q4292 14 4244 -50Q4197 -113 4197 -243V-528H4359V-264Q4359 -190 4381 -154Q4403 -117 4448 -117Q4475 -117 4494 -130Q4514 -144 4527 -168Q4541 -193 4547 -225Q4554 -257 4554 -295V-528H4715V0H4587L4584 -163H4564Q4549 -101 4526 -62Q4504 -22 4470 -4Q4436 14 4386 14ZM5025 13Q4932 13 4888 -36Q4844 -86 4844 -195V-402H4769L4772 -527H4826Q4858 -528 4874 -537Q4891 -546 4895 -571L4908 -645H4999V-528H5126V-397H4999V-202Q4999 -168 5015 -152Q5032 -136 5066 -136Q5085 -136 5102 -140Q5119 -144 5130 -151V-2Q5098 8 5071 10Q5045 13 5025 13Z"/></svg>`;

// `compact` is kept so existing callers don't change; the logo is the
// same everywhere now, and CSS sizes it smaller in sub-page headers.
function brandLockupSvg(compact) {
  return SETOUT_LOGO_SVG;
}

/* Activity-type icons for the ideas board pills - line-icon set from
   the confirmed 2026-09-07 style pass (see product-decisions.md).
   Flight/Lodging/Transport don't have a designed icon yet (added to
   ACTIVITY_TYPES after that pass) - falls back to no icon for those
   three rather than guessing a design that hasn't been confirmed. */
const ACTIVITY_TYPE_ICON_IDS = {
  outdoors: "i-land",
  culture: "i-culture",
  food: "i-food",
  exploring: "i-explore",
  wellness: "i-teacup",
  other: "i-other",
  // Pre-LUV-73 values, only seen for the moment before a card migrates.
  land: "i-land",
  water: "i-water",
  historical: "i-culture"
};
function activityTypeIconHtml(value) {
  const id = ACTIVITY_TYPE_ICON_IDS[value];
  if (!id) return "";
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#${id}"/></svg>`;
}

/* Shared sub-page header: the lockup (tap = go Home) stacked with this
   screen's own title. (A hamburger menu sat on the right until LUV-112:
   everything in it was already on Home or in the account panel.)
   Every header except Home's is built through this - see
   product-decisions.md for why Home is the one exception.
   Under the title: the sync status (LUV-43), after any extra buttons
   the screen passes in (the trip screen's Share). */
function subpageHeaderHtml(titleHtml, extraHtml = "") {
  return `
    <div class="header-left">
      <div class="brand-lockup" onclick="goHome()" role="button" tabindex="0" aria-label="SetOut - go to Home">${brandLockupSvg(true)}</div>
      ${titleHtml}
      <div class="header-meta-row">
        ${extraHtml}
        <button class="sync-btn" type="button" onclick="openAccountPanel()" aria-label="Sync status and account">${syncStatusHtml()}</button>
      </div>
    </div>
  `;
}

/* -------------------------- Desktop sidebar (LUV-87) ------------------------- */
// On wide screens (1024px and up) a left sidebar replaces the bottom tab
// bar. The CSS hides the sidebar below 1024px and the tab bar above it,
// so this code always draws the sidebar and lets the screen width decide.
// Reviewed first as mockup/desktop-trip-nav-mockup.html.
//
// It holds Home, the open trip's sections and the account row. All
// trips, past trips, new trip and the coming-soon features live on Home,
// so the sidebar doesn't repeat them.
// Home itself has no sidebar (Luvean, 2026-12-19): Home already IS the
// navigation, so a sidebar there would only repeat it.

// The account row's little menu (Settings, Sign out). Memory only.
let isSidebarMenuOpen = false;

const SIDEBAR_ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  ideas: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z"/>',
  planning: '<rect x="3.5" y="4.5" width="5" height="15" rx="1.6"/><rect x="9.5" y="4.5" width="5" height="10" rx="1.6"/><rect x="15.5" y="4.5" width="5" height="12.5" rx="1.6"/>',
  itinerary: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  packing: '<rect x="4" y="7" width="16" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M4 12h16"/>',
  budget: '<path d="M4 7a2 2 0 0 1 2-2h11v4"/><rect x="4" y="7" width="16" height="12" rx="2"/><circle cx="16" cy="13" r="1.3"/>',
  notes: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  collapse: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="M15 10l-2 2 2 2"/>',
  expand: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="M13 10l2 2-2 2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  signout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>'
};

function sidebarIcon(name) {
  return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${SIDEBAR_ICONS[name]}</svg>`;
}

// Planning (LUV-100) is one item for the Ideas board, its map and the
// calendar; the switch at the top of the page picks the view. The bottom
// tab bar on phones and tablets has the same four items (LUV-112).
const SIDEBAR_TRIP_TABS = [
  ["planning", "Planning"], ["packing", "Packing"], ["budget", "Budget"], ["notes", "Notes"]
];

// Collapsed or open is remembered per device, like which trip is open:
// you might want it open on a big monitor and collapsed on a laptop.
function isSidebarCollapsed() {
  return !!loadDeviceSettings().sidebarCollapsed;
}

function toggleSidebarCollapsed() {
  saveDeviceSettings({ ...loadDeviceSettings(), sidebarCollapsed: !isSidebarCollapsed() });
  isSidebarMenuOpen = false;
  renderSidebar();
}

function toggleSidebarMenu() {
  isSidebarMenuOpen = !isSidebarMenuOpen;
  renderSidebar();
}

function sidebarItemHtml(icon, label, active, onclick) {
  return `
    <button class="sb-item ${active ? "on" : ""}" type="button" title="${label}" onclick="${onclick}" ${active ? 'aria-current="page"' : ""}>
      ${sidebarIcon(icon)}<span class="sb-label">${label}</span>
    </button>`;
}

function sidebarHtml() {
  const trip = currentScreen === "trip" ? getActiveTrip() : null;
  const email = signedInEmail || "";
  const name = signedInName || email;
  const initial = (name.trim()[0] || "?").toUpperCase();
  const tripSection = trip
    ? `<div class="sb-group">
         <div class="sb-eyebrow">${escapeHtml(trip.name)}</div>
         ${SIDEBAR_TRIP_TABS.map(([key, label]) => key === "planning"
           ? sidebarItemHtml(key, label, isPlanningTab(currentTab), "openPlanning()")
           : sidebarItemHtml(key, label, currentTab === key, `showTab('${key}')`)).join("")}
       </div>`
    : "";
  const menu = isSidebarMenuOpen
    ? `<div class="sb-pop" role="menu">
         <div class="sb-pop-head"><b>${escapeHtml(name)}</b>${signedInName ? `<small>${escapeHtml(email)}</small>` : ""}</div>
         <button class="sb-pop-item soon" type="button" role="menuitem" aria-disabled="true" title="Coming soon">${sidebarIcon("settings")}Settings<em class="sb-soon">Soon</em></button>
         <button class="sb-pop-item" type="button" role="menuitem" onclick="handleSignOut()">${sidebarIcon("signout")}Sign out</button>
       </div>`
    : "";
  return `
    <aside class="sb" aria-label="Navigation">
      <div class="sb-top">
        <div class="sb-logo" onclick="goHome()" role="button" tabindex="0" aria-label="SetOut - go to Home">${brandLockupSvg(true)}</div>
        <button class="sb-toggle" type="button" onclick="toggleSidebarCollapsed()"
                title="${isSidebarCollapsed() ? "Expand sidebar" : "Collapse sidebar"}" aria-label="${isSidebarCollapsed() ? "Expand sidebar" : "Collapse sidebar"}">
          ${sidebarIcon(isSidebarCollapsed() ? "expand" : "collapse")}
        </button>
      </div>
      <div class="sb-group">${sidebarItemHtml("home", "Home", false, "goHome()")}</div>
      ${tripSection}
      <div class="sb-acct-wrap">
        ${menu}
        <button class="sb-account" type="button" onclick="toggleSidebarMenu()" aria-haspopup="menu" aria-expanded="${isSidebarMenuOpen}" title="${escapeHtml(email)}">
          <span class="sb-avatar">${escapeHtml(initial)}</span>
          <span class="sb-label sb-acct-text"><b>${escapeHtml(name)}</b>${signedInName ? `<small>${escapeHtml(email)}</small>` : ""}</span>
        </button>
      </div>
    </aside>
    ${isSidebarMenuOpen ? `<div class="sb-pop-overlay" onclick="toggleSidebarMenu()"></div>` : ""}`;
}

function renderSidebar() {
  const root = document.getElementById("sidebar-root");
  if (!root) return;
  const show = authState === "signedIn" && isSyncReady() && currentScreen !== "home";
  if (!show) isSidebarMenuOpen = false;
  // Body classes let the CSS make room for the sidebar (and hide the
  // tab bar) only when it's really there.
  document.body.classList.toggle("has-sidebar", show);
  document.body.classList.toggle("sidebar-collapsed", show && isSidebarCollapsed());
  // Full screen only lasts while you're on the map: leaving it in any
  // way (another tab, Board, Home, another trip) turns it off.
  if (!(currentScreen === "trip" && currentTab === "ideas" && ideasView === "map")) isMapFullScreen = false;
  document.body.classList.toggle("mv-full", isMapFullScreen);
  root.innerHTML = show ? sidebarHtml() : "";
}

/* ---------------------- Sync status and account (LUV-43) ------------------ */
// The status label, Home's account button, and the "Sync and account"
// panel either one opens. Reviewed first as mockup/sync-status-mockup.html.

const SYNC_STATUS_LABELS = {
  synced: "Synced",
  syncing: "Syncing&hellip;",
  waiting: "Waiting to sync",
  offline: "Offline"
};

// The panel's longer explanation of each state.
const SYNC_STATUS_DETAILS = {
  synced: "Every change on this device has reached the server, so everyone on your trips sees the same thing.",
  syncing: "Sending your latest changes now.",
  waiting: "Your latest changes are saved on this device. They'll sync on their own when there's signal, and then the others on your trips will see them.",
  offline: "No signal right now. Everything still works, and your changes and everyone else's swap when you're back online."
};

function syncIconSvg(status) {
  const paths = {
    synced: `<path d="M20 6 9 17l-5-5" stroke-width="2.4" stroke-linejoin="round"/>`,
    syncing: `<path d="M21 12a9 9 0 0 1-15.5 6.2M3 12a9 9 0 0 1 15.5-6.2"/><path d="M18.5 2.5v3.7h-3.7M5.5 21.5v-3.7h3.7" stroke-linejoin="round"/>`,
    waiting: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2" stroke-linejoin="round"/>`,
    offline: `<path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 7.2 8.6 4.7 4.7 0 0 0 7 18z" stroke-linejoin="round"/><line x1="3" y1="3" x2="21" y2="21"/>`
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">${paths[status]}</svg>`;
}

// data-sync-status marks it for handleSyncStatus() to swap in place.
function syncStatusHtml() {
  return `<span class="sync-status ${syncStatus}" data-sync-status>${syncIconSvg(syncStatus)}${SYNC_STATUS_LABELS[syncStatus]}</span>`;
}

function syncCardHtml() {
  return `
    <div class="account-status-card ${syncStatus}" data-sync-card>
      ${syncIconSvg(syncStatus)}
      <div>
        <div class="status-title">${SYNC_STATUS_LABELS[syncStatus]}</div>
        <p>${SYNC_STATUS_DETAILS[syncStatus]}</p>
      </div>
    </div>`;
}

// The email in two parts so that, if it's too long for the space, the
// part before the @ gets cut short and the domain stays visible. The
// domain is what tells a work account from a personal one.
function accountEmailHtml(email) {
  const at = (email || "").lastIndexOf("@");
  if (at < 0) return `<span class="account-email"><span class="email-local">${escapeHtml(email || "")}</span></span>`;
  return `<span class="account-email"><span class="email-local">${escapeHtml(email.slice(0, at))}</span><span class="email-domain">${escapeHtml(email.slice(at))}</span></span>`;
}

function accountPanelHtml() {
  // Clicking the shaded area (but not the panel itself) closes it.
  return `
    <div class="share-overlay" onclick="if (event.target === this) closeAccountPanel()">
      <div class="share-panel" role="dialog" aria-label="Sync and account">
        <div class="share-panel-head">
          <h2>Sync and account</h2>
          <button class="share-close" type="button" aria-label="Close" onclick="closeAccountPanel()">&times;</button>
        </div>
        ${syncCardHtml()}
        <div class="account-label">Signed in as</div>
        <div class="account-panel-email">${escapeHtml(signedInEmail || "")}</div>
        <p class="share-hint">You only see trips shared with this email. Missing a trip? It may be on a different Google account.</p>
        <button class="account-signout" type="button" onclick="handleSignOut()">Sign out</button>
      </div>
    </div>`;
}

function openAccountPanel() {
  isTripSheetOpen = false;
  isAccountOpen = true;
  render();
}

function closeAccountPanel() {
  isAccountOpen = false;
  render();
}

/* ========================================================================
   SCREEN: Home (the trip gallery) - LUV-22 redesign, step 2
   ======================================================================== */
// Home is your trips (round 2 "option 3", confirmed 2026-12-13): the
// soonest trip as a big night-to-dawn card, every other trip as a
// smaller card, then three sections that aren't built yet (an expert
// chat, travel stats, tips and articles), shown with "Coming soon" so
// the ideas can be talked about. They don't react to taps until built.
// Replaces the old "Continue" banner, the four tiles, and the separate
// My Trips screen. Mockup: mockup/home-options.html on the
// design-directions branch. Reasoning: Linear's Product Decisions Log,
// "Round 2 · Home direction".
//
// Everything here is counted from data the app already saves (trip
// dates, the place set for each day, and the ideas), so nothing new is
// stored.

// Which trip Home's banner offers to continue on a device that hasn't
// opened one yet (LUV-45). Which trip is open is saved per device, so
// since sync a brand new device - or Dave's phone - can have trips
// without an open one. Rather than say "No trip in progress", offer the
// trip coming up soonest: one happening now, then the next upcoming one;
// if every trip has ended, the one that ended most recently; trips with
// no dates last. Only DISPLAYS the choice - tapping the banner is what
// opens it and makes it this device's open trip.
// (Dates are "YYYY-MM-DD" strings, which sort correctly as plain text.)
function soonestTrip(trips) {
  const today = isoDateKey(new Date());
  const startOf = (t) => t.startDate || t.endDate;
  const endOf = (t) => t.endDate || t.startDate;
  const dated = trips.filter((t) => startOf(t));

  // A trip in progress has the earliest start of all trips that haven't
  // ended yet, so sorting those by start date puts it first.
  const notEnded = dated
    .filter((t) => endOf(t) >= today)
    .sort((a, b) => startOf(a).localeCompare(startOf(b)));
  if (notEnded.length) return notEnded[0];

  const ended = dated.slice().sort((a, b) => endOf(b).localeCompare(endOf(a)));
  if (ended.length) return ended[0];

  return trips[0] || null;
}

// Where a trip sits relative to today: "now" (today is inside its
// dates), "upcoming", "past", or "undated" (no dates yet).
function tripPhase(trip, todayKey) {
  const start = trip.startDate || trip.endDate;
  const end = trip.endDate || trip.startDate;
  if (!start) return "undated";
  if (end < todayKey) return "past";
  if (start > todayKey) return "upcoming";
  return "now";
}

// The trip's stops, in date order: each place set on the calendar's
// Location row (trip.dayLocations), listed once, in the order you
// first get there.
function tripStops(trip) {
  const days = trip.dayLocations || {};
  const stops = [];
  Object.keys(days).sort().forEach((day) => {
    if (trip.startDate && day < trip.startDate) return;
    if (trip.endDate && day > trip.endDate) return;
    const name = (days[day] || "").trim();
    if (name && stops[stops.length - 1] !== name && !stops.includes(name)) stops.push(name);
  });
  return stops;
}

// "To book soon": chosen ideas (in Considering or Decided) that need
// a reservation that hasn't been made. Ideas still in Ideas column
// aren't counted, since you may never pick them.
function tripToBookCount(trip) {
  return getIdeas(trip.id).filter((i) =>
    columnKeyForIdea(i) !== "ideas" && i.reservationNeeded && !i.reserved
  ).length;
}

function tripLengthDays(trip) {
  if (!trip.startDate || !trip.endDate) return 0;
  return daysBetweenDates(trip.startDate, trip.endDate) + 1;
}

// "Apr 2028" from "2028-04-12".
function monthYearLabel(dateKey) {
  const d = new Date(dateKey + "T00:00:00");
  if (isNaN(d)) return "";
  return d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

// During a trip: what's next today, and where you're sleeping tonight.
// Calendar items only have a part of the day (morning, midday...), not
// a clock time, so "next" means the first item in a part of the day
// that hasn't ended yet. The part-of-day cutoffs are the same ones the
// calendar already uses for flight times (slotForTime).
const HOME_SLOT_ORDER = ["morning", "midday", "afternoon", "evening"];
function tripTodayInfo(trip, todayKey, now) {
  const placed = getIdeas(trip.id).filter((i) =>
    columnKeyForIdea(i) === "itinerary" && i.scheduled && i.scheduled.date
  );
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const currentSlot = slotForTime(hhmm);
  const fromIndex = HOME_SLOT_ORDER.indexOf(currentSlot);
  const upNext = placed
    .filter((i) => i.scheduled.date === todayKey && HOME_SLOT_ORDER.indexOf(i.scheduled.slot) >= fromIndex)
    .sort((a, b) => HOME_SLOT_ORDER.indexOf(a.scheduled.slot) - HOME_SLOT_ORDER.indexOf(b.scheduled.slot))[0];
  // Tonight's stay: a lodging bar that covers today but isn't checking
  // out today (its last day is the check-out morning).
  const tonight = placed.find((i) => {
    if (i.scheduled.slot !== "lodging") return false;
    const range = scheduledDateRange(i.scheduled.date, i.scheduled.span || 1);
    return range.includes(todayKey) && range[range.length - 1] !== todayKey;
  });
  const slotLabel = (key) => (CALENDAR_SLOTS.find((x) => x.key === key) || {}).label || "";
  return {
    day: daysBetweenDates(trip.startDate, todayKey) + 1,
    of: tripLengthDays(trip),
    place: (trip.dayLocations || {})[todayKey] || "",
    upNext: upNext ? { title: upNext.title, when: slotLabel(upNext.scheduled.slot), where: upNext.region || "" } : null,
    tonight: tonight ? { title: tonight.title, where: tonight.region || "" } : null
  };
}

// Decorative route for the big card: a dotted arc with one dot per
// stop. It isn't a map (the stops have no coordinates); the stop names
// sit in the chips below it.
function homeRouteSvg(stopCount) {
  const n = Math.max(2, Math.min(stopCount, 7));
  const pts = [];
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1);
    // Points along the same curve the mockup's route used.
    const u = 1 - t;
    const x = u * u * u * 30 + 3 * u * u * t * 60 + 3 * u * t * t * 130 + t * t * t * 222;
    const y = u * u * u * 122 + 3 * u * u * t * 50 + 3 * u * t * t * 14 + t * t * t * 40;
    pts.push([x, y]);
  }
  const dots = pts.map(([x, y], k) => {
    const end = k === 0 || k === n - 1;
    return `${end ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11" fill="#FFD2B0" opacity=".55"/>` : ""}<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${end ? 5 : 4}" fill="#fff"/>`;
  }).join("");
  return `<svg class="home-route" viewBox="0 0 260 150" aria-hidden="true"><path d="M30 122 C 60 50, 130 14, 222 40" stroke="#FFE3C8" stroke-width="2.5" fill="none" stroke-dasharray="2 8" stroke-linecap="round"/>${dots}</svg>`;
}

// Three white waves along the bottom of the big card (the brand's sky).
const HOME_WAVES_SVG = `<svg class="home-waves" viewBox="0 0 680 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <path d="M0 210 C120 170 210 190 300 150 C390 112 470 160 560 128 C610 112 650 118 680 112 L680 300 L0 300Z" fill="rgba(255,255,255,.14)"/>
  <path d="M0 245 C140 205 240 232 340 196 C430 166 520 204 600 182 C640 172 665 176 680 172 L680 300 L0 300Z" fill="rgba(255,255,255,.2)"/>
  <path d="M0 278 C150 252 270 268 380 242 C470 222 560 240 680 226 L680 300 L0 300Z" fill="rgba(255,255,255,.28)"/></svg>`;

// The big card, for the soonest trip. It changes with where the trip
// sits: a countdown before, today's plan during, a summary after, and
// a gentler version for a trip with no dates yet.
function homeHeroHtml(trip, todayKey, now) {
  const phase = tripPhase(trip, todayKey);
  const stops = tripStops(trip);
  const shownStops = stops.slice(0, 6);
  const moreStops = stops.length - shownStops.length;
  const chips = stops.length
    ? `<div class="home-stops">${shownStops.map((s) => `<span class="home-stop">${escapeHtml(s)}</span>`).join("")}${moreStops > 0 ? `<span class="home-stop">+${moreStops}</span>` : ""}</div>`
    : "";
  const len = tripLengthDays(trip);
  const dates = trip.startDate
    ? `${formatDate(trip.startDate)}${trip.endDate && trip.endDate !== trip.startDate ? ` – ${formatDate(trip.endDate)}` : ""}${len > 1 ? ` · ${len} days` : ""}`
    : "No dates yet";
  const open = (label, icon) => `<span class="home-open">${icon || ""}${label} <svg class="ico" aria-hidden="true"><use href="#i-chevron"/></svg></span>`;

  let eyebrow, middle;
  if (phase === "now") {
    const info = tripTodayInfo(trip, todayKey, now);
    eyebrow = `Day ${info.day} of ${info.of}`;
    const cell = (k, item, empty) => `<div class="home-nowcell"><div class="k">${k}</div>${item
      ? `<div class="t">${escapeHtml(item.title)}</div><div class="s">${escapeHtml(item.where)}</div>`
      : `<div class="t muted-on-sky">${empty}</div>`}</div>`;
    middle = `<div class="home-dates">${formatDate(todayKey)}${info.place ? ` · ${escapeHtml(info.place)}` : ""}</div>
      <div class="home-now">${cell(info.upNext ? `Up next · ${info.upNext.when}` : "Up next", info.upNext, "Nothing else planned today")}${cell("Tonight", info.tonight, "No lodging set for tonight")}</div>`;
  } else if (phase === "upcoming") {
    eyebrow = "Next trip";
    const days = daysBetweenDates(todayKey, trip.startDate);
    middle = `<div class="home-dates">${dates}</div>
      <div class="home-count">
        <div><div class="big">${days}</div><div class="lab">${days === 1 ? "day" : "days"} to go</div></div>
        <div><div class="big mid">${stops.length}</div><div class="lab">${stops.length === 1 ? "stop" : "stops"} planned</div></div>
        <div><div class="big mid">${tripToBookCount(trip)}</div><div class="lab">to book soon</div></div>
      </div>${chips}`;
  } else if (phase === "past") {
    eyebrow = "Your last trip";
    middle = `<div class="home-dates">${dates}</div>
      <div class="home-count"><div><div class="big mid">${len}</div><div class="lab">days</div></div><div><div class="big mid">${stops.length}</div><div class="lab">${stops.length === 1 ? "stop" : "stops"}</div></div></div>${chips}`;
  } else {
    eyebrow = "Planning";
    const ideas = getIdeas(trip.id).length;
    middle = `<div class="home-dates">No dates yet</div>
      <div class="home-count"><div><div class="big mid">${ideas}</div><div class="lab">${ideas === 1 ? "idea" : "ideas"}</div></div><div><div class="big mid">${tripToBookCount(trip)}</div><div class="lab">to book soon</div></div></div>${chips}`;
  }
  const where = trip.destination && trip.destination !== trip.name ? ` · ${escapeHtml(trip.destination)}` : "";
  return `
    <div class="home-hero" role="button" tabindex="0" aria-label="Open ${escapeHtml(trip.name)}"
         onclick="openTrip('${trip.id}'${phase === "now" ? ", 'itinerary'" : ""})"
         onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.click(); }">
      ${HOME_WAVES_SVG}${phase !== "undated" && stops.length > 1 ? homeRouteSvg(stops.length) : ""}
      <div class="home-eyebrow">${eyebrow}${phase === "now" ? "" : where}</div>
      <h2 class="home-title">${escapeHtml(trip.name)}</h2>
      ${middle}
      ${open(phase === "now" ? "Open today" : "Open trip")}
    </div>`;
}

// One smaller card per other trip.
function homeTripCardHtml(trip, todayKey) {
  const phase = tripPhase(trip, todayKey);
  const len = tripLengthDays(trip);
  const pill = { now: "Now", upcoming: "Upcoming", past: "Past", undated: "Someday" }[phase];
  const ideas = getIdeas(trip.id).length;
  const sub = phase === "undated"
    ? `No dates yet · ${ideas} ${ideas === 1 ? "idea" : "ideas"}`
    : `${monthYearLabel(trip.startDate || trip.endDate)}${len > 1 ? ` · ${len} days` : ""}`;
  const waves = phase === "undated" ? "" : `<svg viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true"><path d="M0 30 C20 22 35 28 50 20 C65 13 80 20 100 15 L100 60 L0 60Z" fill="rgba(255,255,255,.16)"/><path d="M0 44 C22 38 40 42 58 36 C74 31 88 35 100 33 L100 60 L0 60Z" fill="rgba(255,255,255,.24)"/></svg>`;
  return `
    <div class="home-tcard phase-${phase}" role="button" tabindex="0" aria-label="Open ${escapeHtml(trip.name)}"
         onclick="openTrip('${trip.id}')" onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.click(); }">
      <div class="home-tcard-sky">${waves}<span class="home-pill">${pill}</span></div>
      <div class="home-tcard-body">
        <div class="home-tcard-name">${escapeHtml(trip.name)}</div>
        <div class="home-tcard-sub">${sub}</div>
      </div>
      <svg class="ico home-tcard-chev" aria-hidden="true"><use href="#i-chevron"/></svg>
    </div>`;
}

// Order for the other trips: upcoming (soonest first), then trips with
// no dates, then past trips (most recent first). A trip happening now
// is always the big card, so it never lands here.
function homeOtherTrips(trips, hero, todayKey) {
  const rank = { now: 0, upcoming: 1, undated: 2, past: 3 };
  return trips
    .filter((t) => !hero || t.id !== hero.id)
    .sort((a, b) => {
      const pa = tripPhase(a, todayKey), pb = tripPhase(b, todayKey);
      if (pa !== pb) return rank[pa] - rank[pb];
      const ka = a.startDate || a.endDate || "", kb = b.startDate || b.endDate || "";
      if (pa === "past") return kb.localeCompare(ka);
      if (pa === "undated") return (a.name || "").localeCompare(b.name || "");
      return ka.localeCompare(kb);
    });
}

/* ---- The three Coming soon sections (not built yet) ----
   Shown so the ideas can be seen and talked about (Luvean, 2026-12-13).
   None of them reacts to taps. Each gets built under its own ticket:
   the expert chat LUV-17, stats LUV-12, tips and articles LUV-74. */
const COMING_SOON_PILL = `<span class="soon-pill">Coming soon</span>`;

function homeExpertHtml(hero, todayKey) {
  let prompt, ideas;
  if (!hero) {
    prompt = "Ask where to go next…";
    ideas = ["Where's good in October?", "A week in Europe on a budget", "Help me pick a first trip"];
  } else if (tripPhase(hero, todayKey) === "now") {
    const place = (hero.dayLocations || {})[todayKey] || hero.destination || hero.name;
    prompt = `Ask about today in ${place}…`;
    ideas = ["Rain plan for today?", `Dinner near ${place} tonight`, "What's worth seeing nearby?"];
  } else {
    const dest = hero.destination || hero.name;
    prompt = `Ask anything about ${dest}…`;
    ideas = ["What should we book first?", `Best way to get around ${dest}?`, "What should we pack?"];
  }
  return `
    <section class="card home-expert is-unbuilt" aria-label="Ask an expert, coming soon">
      <h3><span class="home-spark"><svg class="ico" aria-hidden="true"><use href="#i-spark"/></svg></span>Ask an expert ${COMING_SOON_PILL}</h3>
      <div class="home-sub">${hero ? "Knows your trip, so you don't have to explain it." : "Not sure where to go? Start here."}</div>
      <div class="home-ask" aria-hidden="true"><span>${escapeHtml(prompt)}</span><span class="home-ask-go"><svg class="ico"><use href="#i-arrow-right"/></svg></span></div>
      <div class="home-sugg" aria-hidden="true">${ideas.map((q) => `<span>${escapeHtml(q)}</span>`).join("")}</div>
    </section>`;
}

// Real counts, from what's saved: trips planned (not over yet) and
// taken (over), places across every trip's calendar, and the kinds of
// idea you add most. Miles count only trips you've taken (Luvean), and
// need the drives between stops worked out, so they show a dash until
// LUV-12 builds that.
function homeStatsHtml(trips, todayKey) {
  if (!trips.length) return "";
  const taken = trips.filter((t) => tripPhase(t, todayKey) === "past").length;
  const places = new Set();
  trips.forEach((t) => tripStops(t).forEach((s) => places.add(s.toLowerCase())));
  const counts = {};
  trips.forEach((t) => getIdeas(t.id).forEach((i) => {
    if (["flight", "lodging", "transport", "other"].includes(i.activityType)) return;
    counts[i.activityType] = (counts[i.activityType] || 0) + 1;
  }));
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const max = top.length ? top[0][1] : 1;
  const bars = top.length
    ? `<div class="home-cats">${top.map(([type, n]) => `<div class="home-cbar"><span>${escapeHtml(activityTypeLabel(type))}</span><span class="home-track"><i class="cat-${type}" style="width:${(n / max) * 100}%"></i></span><span class="n">${n}</span></div>`).join("")}</div>`
    : `<div class="home-sub">Add ideas to see what you plan most.</div>`;
  return `
    <section class="card home-stats is-unbuilt" aria-label="Your travel stats, coming soon">
      <h3>Your travel stats ${COMING_SOON_PILL}</h3>
      <div class="home-sub">Plans and trips, all in one place</div>
      <div class="home-kpis">
        <div><div class="k">${trips.length - taken}</div><div class="l">trips planned</div></div>
        <div><div class="k">${taken}</div><div class="l">trips taken</div></div>
        <div><div class="k">${places.size}</div><div class="l">${places.size === 1 ? "place" : "places"}</div></div>
        <div><div class="k is-dash">—</div><div class="l">miles traveled</div></div>
      </div>
      ${bars}
      <div class="home-foot">Miles start counting once a trip is over.</div>
    </section>`;
}

const HOME_TIPS = [
  ["Packing for a trip with four seasons in a day", "5 min read", "#F2736A", "#FFB25E"],
  ["Phone set-up before you fly: offline maps, eSIMs, backups", "6 min read", "#26306F", "#9A5F86"],
  ["How to read a ferry or train timetable abroad", "4 min read", "#3A8FC4", "#4FC6D8"],
  ["Booking early: what sells out, and what can wait", "4 min read", "#2E9C8A", "#4A7BF0"]
];
function homeTipsHtml() {
  return `
    <section class="home-tips-sec is-unbuilt" aria-label="Tips and articles, coming soon">
      <div class="home-sec-h"><h2>Tips &amp; articles</h2>${COMING_SOON_PILL}</div>
      <div class="home-tips">${HOME_TIPS.map(([t, m, a, b]) => `
        <div class="card home-tip">
          <div class="home-tip-art" style="background: linear-gradient(135deg, ${a}, ${b})"><span class="home-pill">General</span></div>
          <div class="home-tip-body"><div class="t">${t}</div><div class="s">${m}</div></div>
        </div>`).join("")}</div>
    </section>`;
}

function renderHomeScreen() {
  const trips = getTrips();
  const now = new Date();
  const todayKey = isoDateKey(now);
  const hero = soonestTrip(trips);
  const others = homeOtherTrips(trips, hero, todayKey);
  // Past trips used to be reachable only from a hamburger menu. On wide
  // screens the sidebar replaces that menu (LUV-87), so Home links to it.
  const hasPast = trips.some((t) => tripPhase(t, todayKey) === "past");

  const tripsBlock = hero
    ? `${homeHeroHtml(hero, todayKey, now)}
       <div class="home-trips">
         ${others.map((t) => homeTripCardHtml(t, todayKey)).join("")}
         <button class="home-newcard" type="button" onclick="goToScreen('newTrip')"><span class="home-plus"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg></span>Start a new trip</button>
       </div>`
    : `<div class="home-hero is-empty">
         ${HOME_WAVES_SVG}
         <div class="home-eyebrow">No trips on this account</div>
         <h2 class="home-title">Where to next?</h2>
         <p class="home-acct">Signed in as <b>${escapeHtml(signedInEmail || "")}</b>. Expecting trips? They may be on a different Google account.</p>
         <div class="home-empty-acts">
           <button class="home-btn-light" type="button" onclick="goToScreen('newTrip')">Start a trip</button>
           <button class="home-btn-ghost" type="button" onclick="handleSignOut()">Switch account</button>
         </div>
       </div>`;

  appRoot().innerHTML = `
    <header class="app-header">
      <h1 class="brand-lockup" onclick="goHome()" aria-label="SetOut">${brandLockupSvg()}</h1>
      <button class="account-btn" type="button" onclick="openAccountPanel()" aria-label="Signed in as ${escapeHtml(signedInEmail || "")}. Sync status and account">
        ${accountEmailHtml(signedInEmail)}
        ${syncStatusHtml()}
      </button>
    </header>
    <main class="screen home">
      ${hero || hasPast ? `<div class="home-head"><h2>Your trips</h2><div class="home-head-acts">${hasPast ? `<button class="home-pastlink" type="button" onclick="goToScreen('pastTrips')">Past trips<svg class="ico" aria-hidden="true"><use href="#i-arrow-right"/></svg></button>` : ""}${hero ? `<button class="home-newbtn" type="button" onclick="goToScreen('newTrip')"><svg class="ico" aria-hidden="true"><use href="#i-plus"/></svg>New trip</button>` : ""}</div></div>` : ""}
      ${tripsBlock}
      <div class="home-hub">
        ${homeExpertHtml(hero, todayKey)}
        ${homeStatsHtml(trips, todayKey)}
      </div>
      ${homeTipsHtml()}
    </main>
  `;
}

/* ========================================================================
   SCREEN: Past trips (Luvean, 2026-12-13) - the "Postcards" layout from
   mockup/past-trips-mockup.html
   ======================================================================== */
// Every trip whose last day has passed, most recent first, under a
// summary of all of them. Counted from saved data like Home; miles show
// a dash until travel stats (LUV-12) work them out.

function renderPastTripsScreen() {
  const todayKey = isoDateKey(new Date());
  const trips = getTrips();
  const past = trips
    .filter((t) => tripPhase(t, todayKey) === "past")
    .sort((a, b) => (b.endDate || b.startDate).localeCompare(a.endDate || a.startDate));

  let body;
  if (!past.length) {
    // Name the next trip that will land here, if there is one.
    const next = trips
      .filter((t) => ["now", "upcoming"].includes(tripPhase(t, todayKey)))
      .sort((a, b) => (a.endDate || a.startDate).localeCompare(b.endDate || b.startDate))[0];
    body = `
      <div class="past-empty">${HOME_WAVES_SVG}
        <div class="home-eyebrow">No past trips yet</div>
        <h2>Your trips land here</h2>
        <p>Once a trip's last day has passed, it moves here with everything you planned for it.${next
          ? ` ${escapeHtml(next.name)} arrives after ${formatDate(next.endDate || next.startDate)}.` : ""}</p>
      </div>`;
  } else {
    const days = past.reduce((sum, t) => sum + tripLengthDays(t), 0);
    const places = new Set();
    past.forEach((t) => tripStops(t).forEach((s) => places.add(s.toLowerCase())));
    body = `
      <div class="past-summary">
        <div class="card"><div class="k">${past.length}</div><div class="l">${past.length === 1 ? "trip" : "trips"} taken</div></div>
        <div class="card"><div class="k">${days}</div><div class="l">days away</div></div>
        <div class="card"><div class="k">${places.size}</div><div class="l">${places.size === 1 ? "place" : "places"}</div></div>
        <div class="card"><div class="k is-dash">—</div><div class="l">miles (coming with stats)</div></div>
      </div>
      <div class="past-grid">${past.map((t) => {
        const len = tripLengthDays(t);
        const stops = tripStops(t);
        const start = t.startDate || t.endDate;
        return `
        <div class="postcard" role="button" tabindex="0" aria-label="Open ${escapeHtml(t.name)}"
             onclick="openTrip('${t.id}')" onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.click(); }">
          <div class="postcard-sky">${HOME_WAVES_SVG}<div class="postcard-year">${start.slice(0, 4)}</div><div class="postcard-name">${escapeHtml(t.name)}</div></div>
          <div class="postcard-body">
            <div class="postcard-meta">${formatDate(start)}${t.endDate && t.endDate !== start ? ` – ${formatDate(t.endDate)}` : ""}${len > 1 ? ` · ${len} days` : ""}</div>
            ${stops.length ? `<div class="postcard-chips">${stops.map((s) => `<span>${escapeHtml(s)}</span>`).join("")}</div>` : ""}
          </div>
        </div>`;
      }).join("")}</div>`;
  }

  appRoot().innerHTML = `
    <header class="app-header">
      ${subpageHeaderHtml('<h1 class="page-title">Past trips</h1>')}
    </header>
    <main class="screen past">${body}</main>
  `;
}

/* ========================================================================
   SCREEN: Start a New Trip (create-trip form, on its own screen)
   ======================================================================== */

function renderNewTripScreen() {
  appRoot().innerHTML = `
    <header class="app-header">
      ${subpageHeaderHtml('<h1 class="page-title">New Trip</h1>')}
    </header>
    <main class="screen">
      <form class="card form" onsubmit="handleCreateTrip(event)">
        <label>Trip name
          <input name="name" type="text" placeholder="e.g. Japan 2026" required />
        </label>
        <label>Destination
          <input name="destination" type="text" placeholder="e.g. Tokyo, Japan" />
        </label>
        <div class="row">
          <label>Start date
            <input name="startDate" type="date" />
          </label>
          <label>End date
            <input name="endDate" type="date" />
          </label>
        </div>
        <button class="primary" type="submit">Create trip</button>
      </form>
    </main>
  `;
}

function handleCreateTrip(event) {
  event.preventDefault();
  const form = event.target;
  const name = form.name.value.trim();
  if (!name) return;
  createTrip({
    name,
    destination: form.destination.value.trim(),
    startDate: form.startDate.value,
    endDate: form.endDate.value
  });
  currentTab = TRIP_START_TAB;
  currentScreen = "trip";
  render();
}

// `tab` lets Home open a trip that's happening now on its calendar
// (Itinerary) instead of the usual Ideas board. The redesign's Today
// view (step 5) will take that place when it's built.
function openTrip(tripId, tab) {
  setActiveTrip(tripId);
  currentTab = tab || TRIP_START_TAB;
  // Planning reopens in the view you last used for this trip (LUV-100).
  // An explicit tab (Home opening a trip that's on now)
  // still wins.
  if (!tab) applyPlanningView(planningViewFor(tripId));
  currentScreen = "trip";
  isShareOpen = false;
  isEditTripOpen = false;
  ideaFilters = defaultIdeaFilters();
  openIdeaId = null;
  openPlaceDay = null;
  placeDraft = null;
  phoneDay = null;
  phonePlacingId = null;
  phoneSheet = null;
  todayDay = null;
  todaySheet = null;
  todayEarlierOpen = false;
  phonePlanMode = false;
  phoneStripX = null;
  isFilterOpen = false;
  isAddSheetOpen = false;
  isQuickAddOpen = false;
  isMapQuickAddOpen = false;
  isTripSheetOpen = false;
  isStageMenuOpen = false;
  render();
}

// Lives in the Edit Trip panel since the redesign (it used to be an x
// on each row of the old My Trips screen), so a single tap on Home
// can't delete a trip. Deleting a shared trip deletes it for everyone
// on it; the Firestore rules let any member do that.
function confirmDeleteTrip(tripId) {
  if (confirm("Delete this trip and everything in it? This can't be undone.")) {
    isEditTripOpen = false;
    deleteTrip(tripId);
    goHome();
  }
}

/* ========================================================================
   SCREEN: Inside a trip (itinerary / packing / budget / notes)
   ======================================================================== */

// Phones and tablets: narrower than the layout with the sidebar.
const COMPACT_QUERY = window.matchMedia("(max-width: 1023px)");
function isCompact() { return COMPACT_QUERY.matches; }

const TAB_BAR_ITEMS = [["packing", "Packing"], ["budget", "Budget"], ["notes", "Notes"]];

function renderTripScreen(trip) {
  const compact = isCompact();
  appRoot().innerHTML = `
    ${compact ? compactTripHeaderHtml(trip) : `<header class="app-header">
      ${subpageHeaderHtml(`<h1 class="page-title">${escapeHtml(trip.name)}</h1><div class="muted small">${escapeHtml(trip.destination || "")} ${formatDateRange(trip.startDate, trip.endDate)}</div>`, editTripChipHtml() + shareChipHtml(trip))}
    </header>`}
    <main class="screen" id="tab-content"></main>
    <nav class="tab-bar">
      <button class="tab-btn ${isPlanningTab(currentTab) ? "active" : ""}" onclick="openPlanning()">Planning</button>
      ${TAB_BAR_ITEMS.map(([key, label]) => `<button class="tab-btn ${currentTab === key ? "active" : ""}" onclick="showTab('${key}')">${label}</button>`).join("")}
    </nav>
    <div id="idea-panel-root">${ideaPanelHtml(trip)}</div>
    ${compact && isTripSheetOpen ? tripSheetHtml(trip) : ""}
    ${isShareOpen ? sharePanelHtml(trip) : ""}
    ${isEditTripOpen ? editTripPanelHtml(trip) : ""}
  `;
  panelJustOpened = false;
  // How far down things that stick (the calendar's week tabs and Building
  // blocks, the phone's day strip) should stop. On a computer that's
  // under the header, which stays put. On phones and tablets the header
  // scrolls away; a phone keeps its Planning row pinned instead.
  const header = appRoot().querySelector(".app-header");
  const pinned = compact ? (isPhoneIdeas() ? "calc(56px + env(safe-area-inset-top, 0px))" : "0px") : `${header.offsetHeight}px`;
  document.documentElement.style.setProperty("--header-h", pinned);
  renderTabContent(trip);
}

/* ---- The one-line trip header on phones and tablets (LUV-112) ----
   Reviewed in mockup/phone-planning-mockup.html (option 2). The full
   header took about a quarter of a phone's screen, mostly for things you
   use a few times a trip. Now it's a back arrow and the trip's name;
   tapping the name opens Edit, Share and sync in a sheet. Sync only
   speaks up in the header when something is actually waiting. */
function compactTripHeaderHtml(trip) {
  return `
    <header class="app-header is-compact">
      <button type="button" class="hd-back" onclick="goHome()" aria-label="All trips">${boardIconSvg("i-chevron")}</button>
      <h1 class="hd-title"><button type="button" onclick="openTripSheet()" aria-haspopup="dialog" aria-expanded="${isTripSheetOpen}"><span>${escapeHtml(trip.name)}</span>${boardIconSvg("i-chevron")}</button></h1>
      ${syncPillHtml()}
    </header>`;
}

// Only "Offline" and "Waiting to sync" show here. "Syncing" comes and
// goes in a moment after every edit, so it would just flicker.
// data-sync-pill marks it for handleSyncStatus() to swap in place.
function syncPillHtml() {
  const quiet = syncStatus === "synced" || syncStatus === "syncing";
  return `<button type="button" class="hd-sync" data-sync-pill onclick="openAccountPanel()" ${quiet ? "hidden" : ""}>${syncIconSvg(syncStatus)}${SYNC_STATUS_LABELS[syncStatus]}</button>`;
}

function tripSheetSyncHtml() {
  return `${syncIconSvg(syncStatus)}<span>${SYNC_STATUS_LABELS[syncStatus]}<small>Sync details and sign out</small></span>`;
}

function tripSheetHtml(trip) {
  const others = (trip.memberEmails || []).length - 1;
  const still = sheetStillClass("trip");
  const about = `${escapeHtml(trip.destination || "")} ${formatDateRange(trip.startDate, trip.endDate)}`;
  return `
    <div class="pd-sheet-back${still}" data-swipe-scrim onclick="swipeCloseFrom(this)"></div>
    <div class="pd-sheet trip-sheet${still}" role="dialog" aria-label="Trip details" data-swipe-close="closeTripSheet">
      <div class="pd-grab" aria-hidden="true"></div>
      <h3>${escapeHtml(trip.name)}</h3>
      <p class="pd-hint">${about}</p>
      <button type="button" onclick="openEditTripPanel()">${pencilIconSvg()}<span>Edit trip<small>Name, places and dates</small></span></button>
      <button type="button" onclick="openSharePanel()">${peopleIconSvg()}<span>${others > 0 ? `Shared with ${others}` : "Share this trip"}<small>${others > 0 ? "See who's on it, or add someone" : "Plan it with someone"}</small></span></button>
      <button type="button" data-sync-row onclick="openAccountPanel()">${tripSheetSyncHtml()}</button>
    </div>`;
}

function openTripSheet() { isTripSheetOpen = true; render(); }
function closeTripSheet() { isTripSheetOpen = false; render(); }

// A sheet slides up when it opens. Anything that redraws the screen while
// it's open (tapping a filter, an edit arriving from Dave) would replay
// that slide, so a sheet that was already up is drawn standing still.
// renderTabContent() forgets it once no sheet is on screen.
let sheetOnScreen = null;
function sheetStillClass(name) {
  const still = sheetOnScreen === name;
  sheetOnScreen = name;
  return still ? " is-still" : "";
}

/* ------------------------- Sharing a trip (LUV-42) ------------------------ */
// The Share button under a trip's name, and the panel it opens: who's on
// the trip, and a box to add someone by email. Anyone added can see and
// edit the whole trip once they sign in with Google using that email.
// Reviewed first as mockup/share-trip-mockup.html.

// Panel state, in memory only. shareDraft keeps a half-typed email if
// the screen redraws (say, an edit arrives from Dave) while it's open.
let isShareOpen = false;
let shareDraft = "";
let shareMessage = "";

function shareChipHtml(trip) {
  const others = (trip.memberEmails || []).length - 1;
  return `
    <button class="share-chip" type="button" onclick="openSharePanel()">
      ${peopleIconSvg()}${others > 0 ? `Shared with ${others}` : "Share"}
    </button>`;
}

function peopleIconSvg() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 13.6c2.6.3 4.5 2.3 4.5 5"/></svg>`;
}

function sharePanelHtml(trip) {
  const me = getCurrentUserEmail();
  const rows = getTripMembers(trip.id).map((email) => `
    <div class="member-row">
      <span class="member-email">${escapeHtml(email)}${email === me ? ` <span class="member-you">(you)</span>` : ""}</span>
      ${email === me ? "" : `<button class="member-remove" type="button" data-email="${escapeHtml(email)}" onclick="handleRemoveMember('${trip.id}', this.dataset.email)">Remove</button>`}
    </div>`).join("");

  // Clicking the shaded area (but not the panel itself) closes it.
  return `
    <div class="share-overlay" onclick="if (event.target === this) closeSharePanel()">
      <div class="share-panel" role="dialog" aria-label="Share ${escapeHtml(trip.name)}">
        <div class="share-panel-head">
          <h2>Share ${escapeHtml(trip.name)}</h2>
          <button class="share-close" type="button" aria-label="Close" onclick="closeSharePanel()">&times;</button>
        </div>
        <p class="share-intro">People on this trip can see and edit all of it: ideas, itinerary, packing, budget and notes.</p>
        <div class="member-list">${rows}</div>
        <!-- novalidate: the browser's own "please enter an email" bubble
             would replace the app's message below. type="email" stays,
             for the email keyboard on phones. -->
        <form class="share-add-row" novalidate onsubmit="handleAddMember(event, '${trip.id}')">
          <input name="email" type="email" placeholder="Their Google email" autocomplete="off" value="${escapeHtml(shareDraft)}" oninput="shareDraft = this.value" />
          <button class="primary" type="submit">Add</button>
        </form>
        ${shareMessage ? `<p class="share-msg">${escapeHtml(shareMessage)}</p>` : ""}
        <p class="share-hint">They'll see it the next time they open SetOut, signed in with Google using this email.</p>
      </div>
    </div>`;
}

function openSharePanel() {
  isTripSheetOpen = false;
  isShareOpen = true;
  isEditTripOpen = false;
  shareDraft = "";
  shareMessage = "";
  render();
}

function closeSharePanel() {
  isShareOpen = false;
  shareMessage = "";
  render();
}

// Deliberately loose: something@something.something. Google decides
// what's a real account; this only catches obvious typos.
const LOOKS_LIKE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function handleAddMember(event, tripId) {
  event.preventDefault();
  const email = event.target.email.value.trim().toLowerCase();
  if (!LOOKS_LIKE_EMAIL.test(email)) {
    shareMessage = "That doesn't look like an email address.";
  } else if (getTripMembers(tripId).includes(email)) {
    shareMessage = `${email} is already on this trip.`;
  } else {
    addTripMember(tripId, email);
    shareDraft = "";
    shareMessage = "";
  }
  render();
}

function handleRemoveMember(tripId, email) {
  const trip = getTrips().find((t) => t.id === tripId);
  const ok = confirm(`Remove ${email} from ${trip ? trip.name : "this trip"}? They'll lose access to the whole trip on all their devices. You can add them back any time.`);
  if (!ok) return;
  removeTripMember(tripId, email);
  render();
}

/* ------------------------- Editing a trip (LUV-50) ------------------------ */
// The Edit button beside Share, and the sheet it opens: the New Trip
// form's four fields, filled in. Uses the Share panel's slide-up sheet
// styles. Reviewed first as mockup/edit-trip-mockup.html.

// Sheet state, in memory only. The draft keeps what's been typed if the
// screen redraws while the sheet is open (say, an edit arrives from
// Dave), the same way shareDraft does. editTripOriginal is what each
// field held when the sheet opened, so Save can tell which fields YOU
// changed - see handleSaveTrip().
let isEditTripOpen = false;
let editTripDraft = null;
let editTripOriginal = null;
const EDIT_TRIP_FIELDS = ["name", "destination", "startDate", "endDate"];

function pencilIconSvg() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>`;
}

// Reuses the Share chip's look, so the two sit as a matching pair.
function editTripChipHtml() {
  return `<button class="share-chip" type="button" onclick="openEditTripPanel()">${pencilIconSvg()}Edit</button>`;
}

function openEditTripPanel() {
  const trip = getActiveTrip();
  if (!trip) return;
  editTripDraft = {};
  EDIT_TRIP_FIELDS.forEach((f) => { editTripDraft[f] = trip[f] || ""; });
  editTripOriginal = { ...editTripDraft };
  isEditTripOpen = true;
  isTripSheetOpen = false;
  isShareOpen = false;
  render();
}

function closeEditTripPanel() {
  isEditTripOpen = false;
  editTripDraft = null;
  editTripOriginal = null;
  render();
}

// What's stopping a save, or "" when nothing is. Dates are both-or-
// neither: the calendar needs a start AND an end, and a half-dated trip
// would look dated in the header while its Itinerary stayed empty.
function editTripProblem(draft) {
  if (!draft.name.trim()) return "Give the trip a name.";
  if (!draft.startDate !== !draft.endDate) return "Add both dates, or leave both blank.";
  if (draft.startDate && draft.endDate < draft.startDate) return "The end date is before the start date.";
  return "";
}

// The note under the dates: which placed cards would end up outside
// the new dates. Shown only when the dates are being changed. A note,
// not an "are you sure?" pop-up, because nothing is lost - see
// isPlacedOutsideTrip().
function editTripFeedbackHtml(trip, draft) {
  const problem = editTripProblem(draft);
  if (problem) return `<div class="edit-notice error">${escapeHtml(problem)}</div>`;
  const datesChanged = draft.startDate !== (trip.startDate || "") || draft.endDate !== (trip.endDate || "");
  if (!datesChanged || !draft.startDate) return "";
  const outside = getIdeas(trip.id)
    .filter((i) => columnKeyForIdea(i) === "itinerary")
    .filter((i) => isPlacedOutsideTrip(i, draft.startDate, draft.endDate));
  if (!outside.length) return "";
  const count = outside.length === 1 ? "1 card on the calendar falls" : `${outside.length} cards on the calendar fall`;
  return `
    <div class="edit-notice info">
      ${count} outside these dates. ${outside.length === 1 ? "It'll keep its day and wait" : "They'll keep their day and wait"} under <b>Outside the trip dates</b> in the Calendar's Building blocks:
      <ul>${outside.map((i) => `<li>${escapeHtml(i.title)} (${outsidePlacementLabel(i)})</li>`).join("")}</ul>
    </div>`;
}

function editTripPanelHtml(trip) {
  // If Dave changed a field while this sheet was open, show his new
  // value in any field you haven't touched, so the sheet never shows
  // (or saves) something older than the header behind it.
  EDIT_TRIP_FIELDS.forEach((f) => {
    const now = trip[f] || "";
    if (editTripDraft[f] === editTripOriginal[f]) editTripDraft[f] = now;
    editTripOriginal[f] = now;
  });
  const d = editTripDraft;
  // Clicking the shaded area (but not the sheet itself) closes it.
  return `
    <div class="share-overlay" onclick="if (event.target === this) closeEditTripPanel()">
      <div class="share-panel" role="dialog" aria-label="Edit trip">
        <div class="share-panel-head">
          <h2>Edit trip</h2>
          <button class="share-close" type="button" aria-label="Close" onclick="closeEditTripPanel()">&times;</button>
        </div>
        <form class="form edit-panel-form" novalidate onsubmit="handleSaveTrip(event, '${trip.id}')">
          <label>Trip name
            <input name="name" type="text" value="${escapeHtml(d.name)}" oninput="handleEditTripInput(this)" />
          </label>
          <label>Destination
            <input name="destination" type="text" value="${escapeHtml(d.destination)}" oninput="handleEditTripInput(this)" />
          </label>
          <div class="row">
            <label>Start date
              <input name="startDate" type="date" value="${escapeHtml(d.startDate)}" oninput="handleEditTripInput(this)" />
            </label>
            <label>End date
              <input name="endDate" type="date" value="${escapeHtml(d.endDate)}" oninput="handleEditTripInput(this)" />
            </label>
          </div>
          <div id="edit-trip-feedback">${editTripFeedbackHtml(trip, d)}</div>
          <div class="form-actions">
            <button type="button" onclick="closeEditTripPanel()">Cancel</button>
            <button class="primary" type="submit" id="edit-trip-save"${editTripProblem(d) ? " disabled" : ""}>Save</button>
          </div>
        </form>
        <div class="edit-danger">
          <button class="edit-delete" type="button" onclick="confirmDeleteTrip('${trip.id}')">Delete this trip</button>
          <span class="muted small">Deletes it for everyone it's shared with. Can't be undone.</span>
        </div>
      </div>
    </div>`;
}

// Typing only refreshes the note and the Save button, not the whole
// screen: a full redraw would rebuild the inputs and drop the cursor
// out of the field being typed in.
function handleEditTripInput(input) {
  const trip = getActiveTrip();
  if (!trip || !editTripDraft) return;
  editTripDraft[input.name] = input.value;
  document.getElementById("edit-trip-feedback").innerHTML = editTripFeedbackHtml(trip, editTripDraft);
  document.getElementById("edit-trip-save").disabled = !!editTripProblem(editTripDraft);
}

function handleSaveTrip(event, tripId) {
  event.preventDefault();
  const d = editTripDraft;
  if (!d || editTripProblem(d)) return;
  // Only the fields you changed in this sheet. A field you left alone
  // is never sent, even if it now differs from the trip (Dave may have
  // just changed it on his phone), so his edit isn't undone by yours.
  const changes = {};
  EDIT_TRIP_FIELDS.forEach((f) => {
    if (d[f] !== editTripOriginal[f]) changes[f] = f === "name" || f === "destination" ? d[f].trim() : d[f];
  });
  updateTripDetails(tripId, changes);
  isEditTripOpen = false;
  editTripDraft = null;
  editTripOriginal = null;
  render();
}

function showTab(tab) {
  // Switching between Planning's views (Board/Map and Calendar) keeps the
  // open card and the filters; leaving Planning closes things as before.
  const withinPlanning = isPlanningTab(tab) && isPlanningTab(currentTab);
  if (tab !== currentTab && withinPlanning) {
    if (typeof flushPanelSave === "function") flushPanelSave();
    openPlaceDay = null;
    placeDraft = null;
    phonePlacingId = null;
    phoneSheet = null;
    todaySheet = null;
    isFilterOpen = false;
    isAddSheetOpen = false;
    isQuickAddOpen = false;
    isMapQuickAddOpen = false;
  } else if (tab !== currentTab) {
    // The board's panel, filters and add sheet belong to the Ideas tab.
    if (typeof flushPanelSave === "function") flushPanelSave();
    openIdeaId = null;
    openPlaceDay = null;
    placeDraft = null;
    phonePlacingId = null;
    phoneSheet = null;
    todaySheet = null;
    isFilterOpen = false;
    isAddSheetOpen = false;
    isQuickAddOpen = false;
    isMapQuickAddOpen = false;
  }
  currentTab = tab;
  isStageMenuOpen = false;
  isTripSheetOpen = false;
  document.body.classList.remove("is-stage-tucked");
  const trip = getActiveTrip();
  if (trip) renderTripScreen(trip);
  // The sidebar lives outside the trip screen, so it needs its own
  // redraw to move the highlight to the new tab.
  renderSidebar();
}

function renderTabContent(trip) {
  const el = document.getElementById("tab-content");
  // On a phone, every Planning view gets the same row on top and the same
  // Filters sheet (LUV-112).
  const onPhone = isPhoneIdeas();
  const above = onPhone && isPlanningTab(currentTab) ? phonePlanningRowHtml(trip) : "";
  const below = onPhone && isPlanningTab(currentTab) && isFilterOpen ? phoneFilterSheetHtml(trip) : "";
  if (currentTab === "ideas") el.innerHTML = above + ideasTabHtml(trip) + below;
  else if (currentTab === "itinerary") el.innerHTML = above + itineraryTabHtml(trip) + below;
  else if (currentTab === "packing") el.innerHTML = packingTabHtml(trip);
  else if (currentTab === "budget") el.innerHTML = budgetTabHtml(trip);
  else if (currentTab === "notes") el.innerHTML = notesTabHtml(trip);

  // The calendar popover is a fixed-position element whose coordinates
  // are computed in JS against its anchor card's real position - every
  // full re-render recreates that anchor as a new DOM node, so this has
  // to re-run every time, not just when the popover first opens. A
  // no-op on every other tab / whenever nothing's open (see the early
  // return in positionCalendarPopover()).
  if (currentTab === "itinerary" && isCalendarPopoverOpen()) positionCalendarPopover();
  if (currentTab === "itinerary") watchCalendarWeeks();
  if (currentTab === "itinerary" && isPhoneCalendar()) restorePhoneStrip();
  if (currentTab === "ideas" && ideasView === "map") drawIdeasMap(trip);
  if (currentTab === "ideas" && ideasView === "map" && isCompact()) sizeCompactMap();
  if (!document.querySelector(".pd-sheet")) sheetOnScreen = null;
  wireSwipeToClose();
  placePlanningPanel();
}

/* ------------------------------ Ideas tab ------------------------------- */
// The ideation board: a 3-column kanban board (Ideas / Considering /
// Decided). Card data shape and the fixed ACTIVITY_TYPES list
// live in storage.js. See product-decisions.md for
// what each field means and mockup/kanban-mockup.html (now retired)
// for how this board was reviewed before being built for real.

// Which column a card is in is never stored directly - it's always
// derived from a couple of plain fields on the card (see
// columnKeyForIdea below). That's what lets both the move buttons and
// drag-and-drop go through one shared function (moveIdeaToColumn)
// instead of two separate code paths that could drift out of sync.
const KANBAN_COLUMN_ORDER = ["ideas", "plan", "itinerary"];
const KANBAN_COLUMN_LABELS = {
  ideas: "Ideas",
  plan: "Considering",
  itinerary: "Decided"
};

function columnKeyForIdea(idea) {
  if (!idea.selected) return "ideas";
  return idea.finalized ? "itinerary" : "plan";
}

// Ideas tab, rebuilt in the LUV-22 redesign (step 3). What was
// confirmed (Linear's Product Decisions Log, "Round 2 · Ideas board
// direction"; mockup/ideas-board-options.html on design-directions):
//   - quick add at the top of Ideas: type a title, press Enter, and
//     fill in details later. Planning happens in bursts, so stopping for
//     a full form per idea kills momentum.
//   - clicking a card opens a side panel with the night-to-dawn header;
//     every field saves as you type. The board stays visible behind it.
//   - filters live in a popover instead of an always-on bar.
//   - cards drag between columns with a tilt, and delete has an Undo.
// The cards' fields (storage.js) are unchanged: nothing new is saved.

function ideasTabHtml(trip) {
  const allIdeas = getIdeas(trip.id);
  const phone = isPhoneIdeas();
  // Phones have their own row (phonePlanningRowHtml), added around every
  // Planning view by renderTabContent().
  const toolbar = phone ? "" : planningToolbarHtml(trip);

  // Filtered once here, then handed to whichever view is showing - the
  // Board and Map views share one filtered list rather than each doing
  // their own filtering, so a filter does the same thing no matter
  // which view you're looking at it through.
  const visibleIdeas = applyIdeaFilters(allIdeas);
  const boardOrMap = ideasView === "map" ? mapViewHtml(visibleIdeas)
    : phone ? phoneBoardHtml(trip, visibleIdeas) : kanbanBoardHtml(trip, visibleIdeas);

  return `
    ${toolbar}
    ${boardOrMap}
    ${isAddSheetOpen ? addIdeaSheetHtml() : ""}
  `;
}

/* ---- Planning: Board, Map and Calendar in one place (LUV-100, LUV-112) ----
   Reviewed in mockup/planning-mockup.html (computer) and
   mockup/phone-planning-mockup.html (phone and tablet). The Ideas tab
   (Board and Map) and the Calendar tab are one item, Planning, with a
   Board / Map / Calendar switch. Underneath, they're still the two tabs
   they always were ("ideas" with ideasView, and "itinerary").
   Tablets and computers share one row: Add idea, the stage button,
   Filters, and the switch at the right end (planningToolbarHtml). A
   phone has a narrower row of its own (phonePlanningRowHtml). */
const PLANNING_ROW_QUERY = window.matchMedia("(min-width: 641px)");
function hasPlanningRow() { return PLANNING_ROW_QUERY.matches; }
function isPlanningTab(tab) { return tab === "ideas" || tab === "itinerary"; }
// Crossing a width where the layout changes (rotating a tablet, resizing
// a window) swaps the header and the row, so redraw the whole trip.
[PLANNING_ROW_QUERY, COMPACT_QUERY].forEach((query) => query.addEventListener("change", () => {
  if (currentScreen === "trip" && getActiveTrip()) { renderTripScreen(getActiveTrip()); renderSidebar(); }
}));

const PLANNING_VIEWS = [["board", "Board", "i-board"], ["map", "Map", "i-map"], ["cal", "Calendar", "i-cal"]];

// The view showing now: "board", "map" or "cal".
function planningView() { return currentTab === "itinerary" ? "cal" : ideasView; }

// Each trip remembers its last view on this device. It's a way of
// looking, so it isn't synced. During the trip a phone always comes back
// to the calendar, where Today is: that's what you're after by then.
function planningViewFor(tripId) {
  const trip = getTrips().find((t) => t.id === tripId);
  if (trip && isPhoneIdeas() && isTripInProgress(trip)) return "cal";
  const v = (loadDeviceSettings().planningViews || {})[tripId];
  return PLANNING_VIEWS.some(([k]) => k === v) ? v : "board";
}
function applyPlanningView(view) {
  if (view === "cal") currentTab = "itinerary";
  else { currentTab = "ideas"; ideasView = view; }
}

function setPlanningView(view) {
  const trip = getActiveTrip();
  if (!trip || view === planningView()) return;
  const settings = loadDeviceSettings();
  saveDeviceSettings({ ...settings, planningViews: { ...(settings.planningViews || {}), [trip.id]: view } });
  if (view !== "map") isMapFullScreen = false;
  isStageMenuOpen = false;
  document.body.classList.remove("is-stage-tucked");
  const tab = view === "cal" ? "itinerary" : "ideas";
  if (tab === currentTab) { ideasView = view; isQuickAddOpen = false; isMapQuickAddOpen = false; isFilterOpen = false; renderTabContent(trip); }
  else { if (view !== "cal") ideasView = view; showTab(tab); }
}

// The Planning item in the sidebar and the tab bar: back to the view you
// were last in. If you're already on Planning, back to the top.
function openPlanning() {
  const trip = getActiveTrip();
  if (!trip) return;
  if (isPlanningTab(currentTab)) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  const view = planningViewFor(trip.id);
  if (view !== "cal") ideasView = view;
  showTab(view === "cal" ? "itinerary" : "ideas");
}

// The row at the top of every Planning view on a tablet or computer: Add
// idea, the stage button, Filters and the chips for any filters that are
// on, then the switch. Add idea is on the Board, and on a tablet's map
// too, which has no list beside it to add from.
function planningToolbarHtml(trip) {
  const view = planningView();
  const n = activeIdeaFilterCount();
  const onMap = view === "map" && isCompact();
  const add = view === "board" || onMap ? `
      <div class="add-wrap">
        <button type="button" class="pill-btn" onclick="event.stopPropagation(); handleAddIdeaButton()" aria-expanded="${isQuickAddOpen || isMapQuickAddOpen}">${boardIconSvg("i-plus")}Add idea</button>
        ${onMap && isMapQuickAddOpen ? `<div class="add-popover" role="dialog" aria-label="Add an idea">${quickAddFormHtml("qa-map-input")}<p class="muted small">Press Enter to add it to Ideas. The pin drops once the map finds the place.</p></div>` : ""}
      </div>` : "";
  return `
    <div class="ideas-toolbar-row planning-row" id="planning-row">
      ${add}
      ${stageButtonHtml(getIdeas(trip.id), "row")}
      <div class="filter-wrap">
        <button type="button" class="filter-btn ${n ? "is-active" : ""}" onclick="event.stopPropagation(); toggleIdeaFilters()" aria-expanded="${isFilterOpen}">
          ${boardIconSvg("i-filter")}Filters${n ? `<span class="filter-count">${n}</span>` : ""}
        </button>
        ${isFilterOpen ? ideaFilterPopoverHtml(getIdeas(trip.id)) : ""}
      </div>
      ${filterChipsHtml()}
      ${planningSwitchHtml()}
    </div>
    ${isFilterOpen ? `<div class="filter-overlay" onclick="toggleIdeaFilters()"></div>` : ""}
    ${onMap && isMapQuickAddOpen ? `<div class="filter-overlay" onclick="closeQuickAdd()"></div>` : ""}`;
}

/* ---- The stage button (LUV-112) ----
   One button for which stages you're looking at, the same on every
   screen size: "All stages", or whichever you've picked. The choice is
   part of the shared filter (ideaFilters.stages, where an empty list
   means all), so it carries between Board, Map and Calendar, the way
   Trello keeps a filter on when you change views.
   What it does in each view:
     - Board: which stages show.
     - Map: which stages have pins.
     - Calendar: which cards Building blocks offers. It never touches the
       plan itself. Everything on the calendar is Decided, so filtering
       that by stage would fade your whole trip.
   `where` is where it sits: "row" (tablet and computer), "board" and
   "map" (phone), or "sheet" (the phone's Building blocks). */
let isStageMenuOpen = false;

function stageDotHtml(key) {
  return `<span class="kanban-column-dot" style="background:${KANBAN_COLUMN_DOTS[key]}"></span>`;
}

function stageButtonHtml(pool, where) {
  // The counts respect the other filters, so they match what you'd see.
  const ideas = applyIdeaFilters(pool, { ignoreStages: true });
  const count = (key) => ideas.filter((i) => columnKeyForIdea(i) === key).length;
  const on = KANBAN_COLUMN_ORDER.filter((key) => ideaFilters.stages.includes(key));
  // The row on a tablet is tight, so two stages are counted, not named.
  const label = !on.length ? "All stages"
    : on.length > 1 && where === "row" ? `${on.length} stages`
    : on.map((key) => KANBAN_COLUMN_LABELS[key]).join(" + ");
  const total = on.length ? on.reduce((sum, key) => sum + count(key), 0) : ideas.length;
  const option = (key, text, selected, n) => `
    <button type="button" role="option" aria-selected="${selected}" onclick="pickStage('${key}')">
      ${key === "all" ? "" : stageDotHtml(key)}${text}<b>${n}</b>${selected ? boardIconSvg("i-check") : `<i aria-hidden="true"></i>`}
    </button>`;
  return `
    <div class="stage-bar in-${where}">
      <button type="button" class="stage-btn" id="stage-btn" onclick="toggleStageMenu()" aria-haspopup="listbox" aria-expanded="${isStageMenuOpen}"
              aria-label="Stages: ${on.length ? on.map((key) => KANBAN_COLUMN_LABELS[key]).join(" and ") : "all"}, ${total} cards">
        ${on.map(stageDotHtml).join("")}<span>${label}</span><b>${total}</b>${boardIconSvg("i-chevron")}
      </button>
      <div class="stage-menu" id="stage-menu" role="listbox" aria-label="Stages to show" aria-multiselectable="true" ${isStageMenuOpen ? "" : "hidden"}>
        ${option("all", "All stages", !on.length, ideas.length)}
        ${KANBAN_COLUMN_ORDER.map((key) => option(key, KANBAN_COLUMN_LABELS[key], on.includes(key), count(key))).join("")}
      </div>
    </div>`;
}

// All is on its own; the three stages combine. Turning the last one off,
// or all three on, is the same as All. The list stays open so you can
// pick more than one.
function pickStage(key) {
  let stages = ideaFilters.stages;
  if (key === "all") stages = [];
  else if (stages.includes(key)) stages = stages.filter((k) => k !== key);
  else stages = [...stages, key];
  ideaFilters.stages = stages.length === KANBAN_COLUMN_ORDER.length ? [] : stages;
  if (planningView() === "map") {
    // A new selection re-fits the map to what's now showing.
    mapInViewIds = null;
    if (window.setoutMap) window.setoutMap.refitNextDraw();
  }
  renderTabContent(getActiveTrip());
}

// Opens and closes without a redraw, so nothing behind it moves.
function toggleStageMenu(open) {
  const menu = document.getElementById("stage-menu");
  isStageMenuOpen = !!menu && (open === undefined ? menu.hidden : open);
  if (!menu) return;
  menu.hidden = !isStageMenuOpen;
  document.getElementById("stage-btn").setAttribute("aria-expanded", isStageMenuOpen);
}

// A tap anywhere else closes it. Listening on the way down (the `true`)
// because Google's map keeps its own taps to itself.
document.addEventListener("pointerdown", (event) => {
  if (isStageMenuOpen && !(event.target.closest && event.target.closest(".stage-bar"))) toggleStageMenu(false);
}, true);

/* ---- The phone's Planning row and Filters sheet (LUV-112) ----
   The row stays pinned at the top while the trip's header scrolls away,
   so switching views is always one tap. + adds an idea on the Board and
   the Map, and adds to the day on Today (it used to float over the page
   there, and covered what was under it). */
function phonePlanningRowHtml(trip) {
  const view = planningView();
  const today = view === "cal" && showTodayView(trip);
  const n = activeIdeaFilterCount();
  const add = view !== "cal"
    ? `<button type="button" class="head-icon-btn is-add" onclick="handleAddIdeaButton()" aria-label="Add idea">${boardIconSvg("i-plus")}</button>`
    : today ? `<button type="button" class="head-icon-btn is-add" onclick="openTodaySheet('add')" aria-label="Add to this day">${boardIconSvg("i-plus")}</button>` : "";
  // Today is your plan for the day, so there's nothing to filter.
  const filter = today ? "" : `
      <button type="button" class="head-icon-btn ${n ? "is-active" : ""}" onclick="toggleIdeaFilters()" aria-haspopup="dialog" aria-label="Filters${n ? ` (${n} on)` : ""}">
        ${boardIconSvg("i-filter")}${n ? `<span class="filter-count">${n}</span>` : ""}
      </button>`;
  return `
    <div class="phone-row">
      <div class="phone-switch" role="tablist" aria-label="Planning view">
        ${PLANNING_VIEWS.map(([key, label]) => `<button type="button" role="tab" class="${key === view ? "on" : ""}" aria-selected="${key === view}" onclick="phoneSwitchView('${key}')">${label}</button>`).join("")}
      </div>
      <div class="phone-row-acts">${add}${filter}</div>
    </div>`;
}

// Keeps the switch under your thumb: if the trip's header had scrolled
// away, it stays away in the next view. (Except the map, which exactly
// fills the screen, so there's nothing to scroll and the header is back.)
function phoneSwitchView(view) {
  const header = document.querySelector(".app-header");
  const y = Math.min(window.scrollY, header ? header.offsetHeight : 0);
  setPlanningView(view);
  window.scrollTo(0, y);
}

function phoneFilterSheetHtml(trip) {
  const all = getIdeas(trip.id);
  const shown = applyIdeaFilters(all).length;
  const still = sheetStillClass("filters");
  // Tapping the one that's on turns it off again, so no "All" is needed.
  // Choices are passed by position: a region is whatever you typed, so it
  // can hold quotes that would break the onclick.
  const group = (title, key, options) => options.length ? `
      <div class="filter-group"><h4>${title}</h4><div class="filter-picks">
        ${options.map(([value, label]) => {
          const on = ideaFilters[key] === value;
          return `<button type="button" class="${on ? "on" : ""}" aria-pressed="${on}" data-key="${key}" data-value="${escapeHtml(value)}" onclick="toggleFilterPick(this)">${escapeHtml(label)}</button>`;
        }).join("")}
      </div></div>` : "";
  const regions = [...new Set(all.map((i) => i.region).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const types = [...new Set(all.map((i) => i.activityType))];
  return `
    <div class="pd-sheet-back${still}" data-swipe-scrim onclick="swipeCloseFrom(this)"></div>
    <div class="pd-sheet filter-sheet${still}" role="dialog" aria-label="Filters" data-swipe-close="closeFilterSheet">
      <div class="pd-grab" aria-hidden="true"></div>
      <h3>Filters</h3>
      ${group("Region", "region", regions.map((r) => [r, r]))}
      ${group("Category", "activityType", types.map((t) => [t, activityTypeLabel(t)]))}
      ${group("Reservation", "reservation", [["needs_reservation", "Needs reservation"], ["reserved", "Reserved"], ["not_needed", "Not needed"]])}
      <div class="filter-sheet-foot">
        <button type="button" class="filter-sheet-clear" onclick="handleClearIdeaFilters()" ${activeIdeaFilterCount() ? "" : "disabled"}>Clear all</button>
        <button type="button" class="filter-sheet-done" onclick="slideClosed(this.closest('.pd-sheet'))">Show ${shown} ${shown === 1 ? "card" : "cards"}</button>
      </div>
    </div>`;
}

function toggleFilterPick(button) {
  const { key, value } = button.dataset;
  handleIdeaFilterChange(key, ideaFilters[key] === value ? "all" : value);
}

function closeFilterSheet() {
  isFilterOpen = false;
  renderTabContent(getActiveTrip());
}

// What's filtered, as chips you can remove one at a time.
function filterChipsHtml() {
  const x = (onclick, label) => `<button type="button" aria-label="Remove ${escapeHtml(label)}" onclick="${onclick}">${boardIconSvg("i-x")}</button>`;
  const chips = [];
  if (ideaFilters.activityType !== "all") {
    const label = activityTypeLabel(ideaFilters.activityType);
    chips.push(`<span class="filter-chip">${escapeHtml(label)}${x("handleIdeaFilterChange('activityType', 'all')", label)}</span>`);
  }
  if (ideaFilters.region !== "all") {
    chips.push(`<span class="filter-chip">${boardIconSvg("i-pin")}${escapeHtml(ideaFilters.region)}${x("handleIdeaFilterChange('region', 'all')", ideaFilters.region)}</span>`);
  }
  const RES = { not_needed: "No reservation needed", needs_reservation: "Needs reservation", reserved: "Reserved" };
  if (ideaFilters.reservation !== "all") chips.push(`<span class="filter-chip">${RES[ideaFilters.reservation]}${x("handleIdeaFilterChange('reservation', 'all')", RES[ideaFilters.reservation])}</span>`);
  if (!chips.length) return "";
  return `${chips.join("")}<button type="button" class="filter-clear" onclick="handleClearIdeaFilters()">Clear all</button>`;
}

// The Board / Map / Calendar switch, and the one-time tip about the
// 1 / 2 / 3 keys (shown the first time on each device).
function planningSwitchHtml() {
  const view = planningView();
  // The tip is about a keyboard, so touch screens don't get it.
  const showTip = !loadDeviceSettings().planningKeysTipSeen && !openIdeaId && !isCompact();
  return `
    <div class="planning-switch-wrap">
      <div class="planning-switch" role="tablist" aria-label="Planning view">
        ${PLANNING_VIEWS.map(([k, label, icon], i) => `
          <button type="button" role="tab" class="${k === view ? "on" : ""}" aria-selected="${k === view}" title="${label} (${i + 1})" onclick="setPlanningView('${k}')">${boardIconSvg(icon)}${label}</button>`).join("")}
      </div>
      ${showTip ? `<div class="planning-tip" role="note">New: switch between Board, Map and Calendar with <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> on your keyboard.<button type="button" onclick="dismissPlanningTip()">Got it</button></div>` : ""}
    </div>`;
}

function dismissPlanningTip() {
  if (loadDeviceSettings().planningKeysTipSeen) return;
  saveDeviceSettings({ ...loadDeviceSettings(), planningKeysTipSeen: true });
  document.querySelectorAll(".planning-tip").forEach((el) => el.remove());
}

// Keys 1 / 2 / 3 switch views, except while typing or with a dialog open.
document.addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
  const view = { "1": "board", "2": "map", "3": "cal" }[event.key];
  if (!view || currentScreen !== "trip" || !isPlanningTab(currentTab) || !hasPlanningRow()) return;
  if (event.target.closest && event.target.closest("input, textarea, select, [contenteditable]")) return;
  if (isShareOpen || isEditTripOpen || calDrag) return;
  dismissPlanningTip();
  setPlanningView(view);
});

// On Planning the card panel starts just under the row with the switch,
// so you can switch views with a card open. Kept current as you scroll.
function placePlanningPanel() {
  const row = document.getElementById("planning-row");
  const on = !!row && currentScreen === "trip" && isPlanningTab(currentTab) && hasPlanningRow();
  document.body.classList.toggle("planning-desk", on);
  if (on) document.documentElement.style.setProperty("--panel-top", `${Math.max(12, row.getBoundingClientRect().bottom + 8)}px`);
}
window.addEventListener("scroll", placePlanningPanel, { passive: true });
window.addEventListener("resize", placePlanningPanel);

/* ---- Phone Ideas board (LUV-15, LUV-112) ----
   One scrolling list, with a heading for each stage. It used to show one
   stage at a time, paged with a swipe, but "All stages" has to be able
   to mean all of them, and nothing on screen said you could swipe
   (Luvean, Dec 24 2026). Cards don't drag on a phone: a card changes
   stage from the Stage control in its panel. */
const PHONE_IDEAS_QUERY = window.matchMedia("(max-width: 640px)");
function isPhoneIdeas() { return PHONE_IDEAS_QUERY.matches; }

const PHONE_EMPTY_TEXT = {
  ideas: "Tap + to add your first idea.",
  plan: "Nothing here yet. Open a card and change its Stage to move it here.",
  itinerary: "Nothing here yet. Open a card and change its Stage to move it here."
};

function phoneBoardHtml(trip, visibleIdeas) {
  const stages = KANBAN_COLUMN_ORDER.filter((key) => !ideaFilters.stages.length || ideaFilters.stages.includes(key));
  const sections = stages.map((key) => {
    const ideas = sortColumnIdeas(key, visibleIdeas.filter((idea) => columnKeyForIdea(idea) === key));
    const empty = activeIdeaFilterCount() ? "No cards match the filters." : PHONE_EMPTY_TEXT[key];
    return `
      <section data-column="${key}">
        <h2 class="phone-stage-head">${stageDotHtml(key)}${KANBAN_COLUMN_LABELS[key]}<b>${ideas.length}</b></h2>
        ${ideas.map((idea) => kanbanCardHtml(trip, idea, key)).join("") || `<p class="phone-stage-empty">${empty}</p>`}
      </section>`;
  }).join("");
  return `${stageButtonHtml(getIdeas(trip.id), "board")}<div class="phone-board">${sections}</div>`;
}

// Scrolling down the list tucks the stage button away to leave more room
// for cards; scrolling back up a little brings it back, so you never have
// to go all the way to the top for it. (Small jitters are ignored.)
let lastScrollY = 0;
window.addEventListener("scroll", () => {
  if (!isPhoneIdeas() || lockedPageY != null) return; // the page is frozen behind a sheet
  const y = window.scrollY, moved = y - lastScrollY;
  if (Math.abs(moved) < 6) return;
  lastScrollY = y;
  const header = document.querySelector(".app-header");
  const tuck = moved > 0 && planningView() === "board" && !!header && y > header.offsetHeight;
  document.body.classList.toggle("is-stage-tucked", tuck);
  if (tuck && isStageMenuOpen) toggleStageMenu(false);
}, { passive: true });

// On phones and tablets the map fills the screen, edge to edge, down to
// the tab bar. Measured rather than set in CSS because what's above it
// varies, and because 100vh on iPhone Safari includes the area behind its
// toolbar; innerHeight is the part you can actually see.
function sizeCompactMap() {
  const map = document.querySelector(".mv-map");
  const bar = document.querySelector(".tab-bar");
  if (!map) return;
  const top = map.getBoundingClientRect().top + window.scrollY;
  map.style.height = `${Math.max(320, window.innerHeight - top - (bar ? bar.offsetHeight : 0))}px`;
}
window.addEventListener("resize", () => { if (isCompact()) sizeCompactMap(); });

// Tapping a pin on a phone shows a preview card at the bottom of the map
// instead of jumping straight into the full-screen panel. Tapping the
// preview opens it; tapping empty map closes it.
const PHONE_MAP_OFFLINE_HTML = `<span><b>No signal, so the map can't load.</b><br>To see a place offline, open its card and tap
  <b>Open in Google Maps</b>. It works if you downloaded the area in Google Maps.</span>`;

function showPhoneMapPreview(id) {
  const box = document.getElementById("mv-preview");
  const trip = getActiveTrip();
  const idea = id && trip && getIdeas(trip.id).find((i) => i.id === id);
  if (!box) return;
  // The pin stays lit (title showing) while its preview is up (LUV-99).
  if (window.setoutMap) window.setoutMap.select(idea ? idea.id : null);
  if (!idea) { box.innerHTML = ""; box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = kanbanCardHtml(trip, idea, columnKeyForIdea(idea), { onMap: true });
}

// "Open in Google Maps" (phone only): a Google Maps link opens the Google
// Maps app when it's installed, which works offline for areas downloaded
// there before the trip. Uses the looked-up spot when there is one, so
// the pin matches SetOut's; otherwise the typed address or region.
function googleMapsUrl(idea) {
  const loc = idea.location || {};
  const query = loc.lat != null && loc.lng != null ? `${loc.lat},${loc.lng}` : (loc.placeName || idea.region || "");
  return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : "";
}

// Small line icon from the sprite in index.html.
function boardIconSvg(id, cls = "") {
  return `<svg class="ico ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
}

// Pulled out of ideasTabHtml so Board and Map can share the same
// already-filtered idea list without duplicating filtering logic.
function kanbanBoardHtml(trip, visibleIdeas) {
  const byColumn = { ideas: [], plan: [], itinerary: [] };
  visibleIdeas.forEach((idea) => byColumn[columnKeyForIdea(idea)].push(idea));
  // Picking stages hides the other columns rather than leaving them
  // empty; the rest share the width.
  const columns = KANBAN_COLUMN_ORDER.filter((key) => !ideaFilters.stages.length || ideaFilters.stages.includes(key));
  const board = columns.map((key) => kanbanColumnHtml(trip, key, sortColumnIdeas(key, byColumn[key]))).join("");
  return `<div class="kanban-board">${board}</div>`;
}

// Card order isn't saved anywhere, so it comes from when each card was
// made. A card's id starts with its creation time (makeId() in
// storage.js), so sorting ids sorts by age. Ideas column shows the
// newest first, so a quick-added card appears at the top where you
// typed it; the other columns keep oldest first, as before.
function sortColumnIdeas(columnKey, ideas) {
  const sorted = ideas.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return columnKey === "ideas" ? sorted.reverse() : sorted;
}

/* ---- Filters popover ---- */
// Tucked into a popover under the Filters button (confirmed in round 2)
// instead of a bar that was always on screen. Stage isn't in here: it
// has its own button beside this one. Filtering is still live; there's no Apply step.
function ideaFilterPopoverHtml(allIdeas) {
  return `
    <div class="filter-popover" onclick="event.stopPropagation()">
      <label class="filter-field"><span>Category</span>
        <select onchange="handleIdeaFilterChange('activityType', this.value)">
          <option value="all">All categories</option>
          ${activityTypeOptionsHtml(ideaFilters.activityType)}
        </select></label>
      <label class="filter-field"><span>Region</span>
        <select onchange="handleIdeaFilterChange('region', this.value)">
          <option value="all">All regions</option>
          ${regionOptionsHtml(allIdeas, ideaFilters.region)}
        </select></label>
      <label class="filter-field"><span>Reservation</span>
        <select onchange="handleIdeaFilterChange('reservation', this.value)">
          <option value="all" ${ideaFilters.reservation === "all" ? "selected" : ""}>All reservation statuses</option>
          <option value="not_needed" ${ideaFilters.reservation === "not_needed" ? "selected" : ""}>No reservation needed</option>
          <option value="needs_reservation" ${ideaFilters.reservation === "needs_reservation" ? "selected" : ""}>Needs reservation</option>
          <option value="reserved" ${ideaFilters.reservation === "reserved" ? "selected" : ""}>Reserved</option>
        </select></label>
      ${activeIdeaFilterCount() ? `<button type="button" class="link-btn" onclick="handleClearIdeaFilters()">Clear filters</button>` : ""}
    </div>`;
}

function toggleIdeaFilters() {
  isFilterOpen = !isFilterOpen;
  renderTabContent(getActiveTrip());
}

// Distinct region values currently in use, alphabetized - the Region
// filter's options come from your own data instead of a fixed list,
// since region is freeform text (see product-decisions.md).
function regionOptionsHtml(allIdeas, selectedValue) {
  const regions = Array.from(new Set(allIdeas.map((i) => i.region).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b)
  );
  return regions
    .map((r) => `<option value="${escapeHtml(r)}" ${r === selectedValue ? "selected" : ""}>${escapeHtml(r)}</option>`)
    .join("");
}

// How many filters are on, for the number on the Filters button. Stage
// isn't counted: its own button already says what's picked.
function activeIdeaFilterCount() {
  return ["activityType", "region", "reservation"].filter((k) => ideaFilters[k] !== "all").length;
}

// ignoreStages: for anything where the stage choice shouldn't matter,
// like cards already on the calendar.
function applyIdeaFilters(ideas, { ignoreStages = false } = {}) {
  return ideas.filter((idea) => {
    if (ideaFilters.activityType !== "all" && idea.activityType !== ideaFilters.activityType) return false;
    if (ideaFilters.region !== "all" && idea.region !== ideaFilters.region) return false;
    if (ideaFilters.reservation === "not_needed" && idea.reservationNeeded) return false;
    if (ideaFilters.reservation === "needs_reservation" && !(idea.reservationNeeded && !idea.reserved)) return false;
    if (ideaFilters.reservation === "reserved" && !(idea.reservationNeeded && idea.reserved)) return false;
    if (!ignoreStages && ideaFilters.stages.length && !ideaFilters.stages.includes(columnKeyForIdea(idea))) return false;
    return true;
  });
}

// Whether a placed card should fade on the calendar. It fades rather than
// disappearing, so a booked day never looks free.
function isFadedByFilters(idea) {
  return activeIdeaFilterCount() > 0 && !applyIdeaFilters([idea], { ignoreStages: true }).length;
}

function handleIdeaFilterChange(key, value) {
  ideaFilters[key] = value;
  renderTabContent(getActiveTrip());
}

function handleClearIdeaFilters() {
  // The stage choice has its own button, so clearing leaves it alone.
  ideaFilters = { ...defaultIdeaFilters(), stages: ideaFilters.stages };
  renderTabContent(getActiveTrip());
}

/* ---- Columns and quick add ---- */
const KANBAN_COLUMN_DOTS = { ideas: "var(--stage-ideas)", plan: "var(--stage-plan)", itinerary: "var(--stage-itinerary)" };

function kanbanColumnHtml(trip, columnKey, columnIdeas) {
  const cards = columnIdeas.map((idea) => kanbanCardHtml(trip, idea, columnKey)).join("");
  return `
    <div class="kanban-column" data-column="${columnKey}">
      <div class="kanban-column-header">
        <span class="kanban-column-dot" style="background:${KANBAN_COLUMN_DOTS[columnKey]}"></span>
        <h2>${KANBAN_COLUMN_LABELS[columnKey]}</h2>
        <span class="kanban-column-count">${columnIdeas.length}</span>
      </div>
      ${columnKey === "ideas" && isQuickAddOpen ? quickAddFormHtml("qa-input") : ""}
      <div class="kanban-dropzone" data-column="${columnKey}">
        ${cards || `<p class="kanban-empty">${columnKey === "ideas" ? "Tap Add idea to start." : "Drag a card here."}</p>`}
      </div>
    </div>
  `;
}

// The quick-add row: a category button that opens a grid of the 6
// activity groups plus a small Booking row (LUV-73; it used to cycle
// through categories one click at a time, which didn't scale), a title
// box, and Enter to add. The title keeps the old form's 25-character
// limit, which keeps cards readable on the calendar.
function quickAddFormHtml(inputId) {
  const label = activityTypeLabel(quickAddCategory);
  return `
    <form class="quick-add" onsubmit="handleQuickAdd(event, '${inputId}')">
      <button type="button" class="qa-cat" id="${inputId}-cat" title="Category: ${escapeHtml(label)} (click to change)"
              aria-label="Category: ${escapeHtml(label)}. Click to change." aria-haspopup="menu" onclick="toggleQuickAddGrid('${inputId}')">${categoryTileHtml(quickAddCategory)}</button>
      <input id="${inputId}" type="text" maxlength="25" placeholder="Add an idea…" autocomplete="off" aria-label="New idea title"
             onkeydown="if (event.key === 'Escape') { event.stopPropagation(); closeQuickAdd(); }" />
      <kbd aria-hidden="true">↵</kbd>
    </form>`;
}

// The grid is added to and removed from the page directly, not through a
// redraw, so whatever's already typed in the box stays put.
function quickAddGridHtml(inputId) {
  const group = (t) => `
    <button type="button" role="menuitem" class="${t.value === quickAddCategory ? "on" : ""}" onclick="pickQuickAddCategory('${inputId}', '${t.value}')">
      ${categoryTileHtml(t.value)}${escapeHtml(CATEGORY_LOOK[t.value].short)}</button>`;
  const booking = (t) => `
    <button type="button" role="menuitem" class="${t.value === quickAddCategory ? "on" : ""}" onclick="pickQuickAddCategory('${inputId}', '${t.value}')">
      ${boardIconSvg(CATEGORY_LOOK[t.value].icon)}${escapeHtml(t.label)}</button>`;
  return `
    <div class="qa-grid" role="menu" aria-label="Pick a group">
      <div class="qa-grid-exp">${ACTIVITY_GROUPS.map(group).join("")}</div>
      <div class="qa-grid-log"><span>Booking</span>${LOGISTICS_TYPES.map(booking).join("")}</div>
    </div>`;
}

function closeQuickAddGrids() {
  document.querySelectorAll(".qa-grid").forEach((g) => g.remove());
}

function toggleQuickAddGrid(inputId) {
  const form = document.getElementById(inputId)?.closest(".quick-add");
  if (!form) return;
  // In the phone's add sheet the grid sits below the row (there's no room
  // for it to float); everywhere else it drops down from the button.
  const inSheet = !!form.closest(".add-sheet");
  const open = inSheet ? form.nextElementSibling?.classList.contains("qa-grid") : form.querySelector(".qa-grid");
  closeQuickAddGrids();
  if (!open) form.insertAdjacentHTML(inSheet ? "afterend" : "beforeend", quickAddGridHtml(inputId));
}

// A click anywhere outside the grid (and its button) closes it.
document.addEventListener("click", (e) => {
  if (!e.target.closest(".qa-grid") && !e.target.closest(".qa-cat")) closeQuickAddGrids();
});

function pickQuickAddCategory(inputId, value) {
  quickAddCategory = value;
  closeQuickAddGrids();
  const btn = document.getElementById(`${inputId}-cat`);
  const label = activityTypeLabel(quickAddCategory);
  if (btn) {
    btn.innerHTML = categoryTileHtml(quickAddCategory);
    btn.title = `Category: ${label} (click to change)`;
    btn.setAttribute("aria-label", `Category: ${label}. Click to change.`);
  }
  const input = document.getElementById(inputId);
  if (input) input.focus();
}

function handleQuickAdd(event, inputId) {
  event.preventDefault();
  const trip = getActiveTrip();
  const input = document.getElementById(inputId);
  const title = (input && input.value.trim()) || "";
  if (!trip || !title) return;
  addIdea(trip.id, { title, activityType: quickAddCategory });
  const added = getIdeas(trip.id).slice(-1)[0];
  justAddedIdeaId = added && added.id;
  // If the filters or the stages picked would hide the new card, clear
  // them so you see it land.
  if (added && !applyIdeaFilters([added]).length) ideaFilters = defaultIdeaFilters();
  // Stays on whichever view you added from. On the map the card itself
  // isn't visible, so a toast confirms it landed.
  renderTabContent(trip);
  if (ideasView === "map") showToast(`Added "${title}" to Ideas.`);
  justAddedIdeaId = null;
  // The field stays ready for the next idea.
  const again = document.getElementById(inputId);
  if (again) again.focus();
}

// The Add idea pill is the one way to add an idea. On a phone, where
// the Ideas column may be scrolled away, it opens a small sheet (round
// 2). On a laptop it opens quick add where you are: at the top of Ideas
// on the board, or in a small box under the pill on the map, so adding
// from the map doesn't throw you back to the board (Dec 16 review).
// Tapping the pill again closes it.
function handleAddIdeaButton() {
  if (window.matchMedia("(max-width: 640px)").matches) {
    isAddSheetOpen = true;
    renderTabContent(getActiveTrip());
    const input = document.getElementById("qa-sheet-input");
    if (input) input.focus();
    return;
  }
  if (ideasView === "map") {
    isMapQuickAddOpen = !isMapQuickAddOpen;
    renderTabContent(getActiveTrip());
    const input = document.getElementById("qa-map-input");
    if (input) input.focus();
    return;
  }
  isQuickAddOpen = !isQuickAddOpen;
  renderTabContent(getActiveTrip());
  const input = document.getElementById("qa-input");
  if (!input) return;
  input.scrollIntoView({ behavior: "smooth", block: "center" });
  input.focus();
  const form = input.closest(".quick-add");
  form.classList.add("is-flash");
  setTimeout(() => form.classList.remove("is-flash"), 900);
}

// Esc in the field, a second tap on the pill, or (on the map) a click
// outside the box closes quick add. Whatever was half-typed is dropped.
function closeQuickAdd() {
  isQuickAddOpen = false;
  isMapQuickAddOpen = false;
  renderTabContent(getActiveTrip());
}

function addIdeaSheetHtml() {
  return `
    <div class="sheet-scrim" data-swipe-scrim onclick="swipeCloseFrom(this)"></div>
    <div class="add-sheet" role="dialog" aria-label="Add an idea" data-swipe-close="closeAddSheet">
      <div class="add-sheet-head"><h2>Add an idea</h2>
        <button type="button" class="close-x" aria-label="Close" onclick="closeAddSheet()">${boardIconSvg("i-x")}</button></div>
      ${quickAddFormHtml("qa-sheet-input")}
      <p class="muted small">Press Enter to add it to Ideas. Add details later by tapping the card.</p>
    </div>`;
}

function closeAddSheet() {
  isAddSheetOpen = false;
  renderTabContent(getActiveTrip());
}

// Turns whatever was typed into the link field into a real, clickable
// URL. The field itself no longer forces a scheme to be typed (see the
// input above) - this is where that gets patched up, only for the
// href, so what's stored/shown as typed is never silently rewritten.
function normalizedLinkHref(link) {
  const trimmed = (link || "").trim();
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/* ---- Category look ---- */
// Each category's colored tile on cards, in quick add and in the panel.
// Short names are for the panel's category chips.
const CATEGORY_LOOK = {
  outdoors: { icon: "i-land", short: "Outdoors" },
  food: { icon: "i-food", short: "Food & drink" },
  culture: { icon: "i-culture", short: "History & arts" },
  exploring: { icon: "i-explore", short: "Sightseeing" },
  wellness: { icon: "i-teacup", short: "Relaxation" },
  // Pre-LUV-73 values, only seen for the moment before a card migrates.
  land: { icon: "i-land", short: "Outdoors" },
  water: { icon: "i-water", short: "Outdoors" },
  historical: { icon: "i-culture", short: "History & arts" },
  flight: { icon: "i-plane", short: "Flight" },
  lodging: { icon: "i-bed", short: "Lodging" },
  transport: { icon: "i-train", short: "Transport" },
  other: { icon: "i-other", short: "Other" }
};

function categoryTileHtml(type, extraClass = "") {
  const look = CATEGORY_LOOK[type] || CATEGORY_LOOK.other;
  return `<span class="cat-tile cat-${CATEGORY_LOOK[type] ? type : "other"} ${extraClass}" aria-hidden="true">${boardIconSvg(look.icon)}</span>`;
}

// One line of logistics under a Flight/Transport/Lodging card's title,
// when its dates are filled in.
function cardLogisticsLine(idea) {
  if ((idea.activityType === "flight" || idea.activityType === "transport") && (idea.from || idea.to || idea.departureDate)) {
    const route = idea.from || idea.to ? `${escapeHtml(idea.from || "?")} → ${escapeHtml(idea.to || "?")}` : "";
    const when = idea.departureDate ? `${shortDate(idea.departureDate)}${idea.departureTime ? ` · ${formatTimeShort(idea.departureTime)}` : ""}` : "";
    return [route, when].filter(Boolean).join(" · ");
  }
  if (idea.activityType === "lodging" && idea.checkInDate && idea.checkOutDate && idea.checkOutDate > idea.checkInDate) {
    const nights = daysBetweenDates(idea.checkInDate, idea.checkOutDate);
    return `${nights} ${nights === 1 ? "night" : "nights"} · ${shortDate(idea.checkInDate)} – ${shortDate(idea.checkOutDate)}`;
  }
  return "";
}

/* ---- Card dates outside the trip (LUV-24) ---- */

// A Flight/Transport/Lodging date outside the trip's start..end gets an
// amber note under it. It's a note, not a block: an overnight flight
// can leave the day before the trip's first day, and a booking can be
// recorded before the trip's dates are final. The note links to the
// Edit trip sheet (LUV-50) for when it's the trip's dates that are off.

const TRIP_DATE_FIELDS = {
  flight: [["departureDate", "Departure"], ["arrivalDate", "Arrival"]],
  transport: [["departureDate", "Departure"], ["arrivalDate", "Arrival"]],
  lodging: [["checkInDate", "Check-in"], ["checkOutDate", "Check-out"]]
};

function shortDate(isoDate) {
  return parseLocalDate(isoDate).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// `values` is the card, or the add form's fields in the same shape.
// Returns "" when there's nothing to say.
function dateRangeNoteHtml(trip, values) {
  const fields = TRIP_DATE_FIELDS[values.activityType];
  if (!fields || !trip.startDate || !trip.endDate) return "";

  // ISO dates compare correctly as plain strings.
  const sentences = [];
  fields.forEach(([key, label]) => {
    const date = values[key];
    if (!date) return;
    if (date < trip.startDate) sentences.push(`${label} (${shortDate(date)}) is before this trip starts (${shortDate(trip.startDate)})`);
    else if (date > trip.endDate) sentences.push(`${label} (${shortDate(date)}) is after this trip ends (${shortDate(trip.endDate)})`);
  });
  if (!sentences.length) return "";

  // Where the card would sit on the calendar, by the same rule the
  // calendar uses (a Flight/Transport on its departure day, a Lodging
  // stay across check-in..check-out), so the note can say whether it
  // will still show there.
  let placement = null;
  if (values.activityType === "lodging" && values.checkInDate && values.checkOutDate && values.checkOutDate >= values.checkInDate) {
    placement = { date: values.checkInDate, slot: "lodging", span: daysBetweenDates(values.checkInDate, values.checkOutDate) + 1 };
  } else if (values.activityType !== "lodging" && values.departureDate) {
    placement = { date: values.departureDate, slot: "morning", span: 1 };
  }
  let text;
  if (placement && isPlacedOutsideTrip({ scheduled: placement }, trip.startDate, trip.endDate)) {
    text = sentences.length === 1
      ? `${sentences[0]}, so this card won't show on the calendar.`
      : `${sentences.join(". ")}. This card won't show on the calendar.`;
  } else {
    text = `${sentences.join(". ")}.`;
    if (values.activityType === "lodging" && placement) text += " The nights inside the trip still show on the calendar.";
  }

  return `
    <div class="date-range-note">
      <svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-warn"/></svg>
      <span>${escapeHtml(text)} <button class="link-btn" type="button" onclick="openEditTripPanel()">Change trip dates</button></span>
    </div>`;
}

/* ---- Cards ---- */
// One card on the board. Clicking it opens the side panel; pressing and
// moving it drags it (see the drag section below). Everything you can
// change lives in the panel, so the card itself only shows.
// On the map's list (options.onMap) a card opens on click and can't be
// dragged, since there are no columns to drop it in; it can also carry
// one extra line (the "Approximate" tag).
function kanbanCardHtml(trip, idea, columnKey, options = {}) {
  const needsReservationFlag = idea.reservationNeeded && !idea.reserved;
  const isReserved = idea.reservationNeeded && idea.reserved;
  const logistics = cardLogisticsLine(idea);
  const badges = [
    needsReservationFlag ? `<span class="badge-flag badge-reservation-needed">Needs reservation</span>` : "",
    isReserved ? `<span class="badge-flag badge-reserved">Reserved</span>` : "",
    // "On the calendar" (Dec 16 review): Decided means "we're doing it",
    // not "it has a day", so a placed card stays in Decided and this
    // mark shows which ones already have a day.
    columnKey === "itinerary" && idea.scheduled && idea.scheduled.date
      ? `<span class="badge-flag badge-on-cal">${boardIconSvg("i-cal")}On the calendar · ${escapeHtml(shortDate(idea.scheduled.date))}</span>` : ""
  ].join("");
  // The address shows once a card has left Ideas, when it's useful
  // reference rather than clutter (LUV-36). It's always editable in
  // the panel.
  const address = columnKey !== "ideas" && idea.location.placeName
    ? `<div class="idea-card-sub">${boardIconSvg("i-pin")}${escapeHtml(idea.location.placeName)}</div>` : "";
  // Under the title: the logistics line if there is one, else the
  // region. A stay shows where it is (its region)
  // as well, so you can tell which town each stay is in without opening
  // it (LUV-93). Flights and Transport already say where in From → To.
  const sparse = !idea.region && !logistics && !idea.description && !badges;
  const classes = ["idea-card", openIdeaId === idea.id ? "is-open" : "", justAddedIdeaId === idea.id ? "pop-in" : ""].join(" ");
  return `
    <div class="${classes}" data-idea-id="${idea.id}" data-column="${columnKey}" tabindex="0" role="button"
         aria-label="${escapeHtml(idea.title || "Untitled idea")}. Open details."
         ${options.onMap ? `onclick="openIdeaPanel('${idea.id}')"` : `onpointerdown="ideaPointerDown(event)"`} onkeydown="ideaCardKey(event, '${idea.id}')">
      <div class="idea-card-top">
        ${categoryTileHtml(idea.activityType)}
        <div class="idea-card-text">
          <div class="idea-card-title">${escapeHtml(idea.title) || "Untitled idea"}</div>
          ${logistics ? `<div class="idea-card-sub">${logistics}</div>` : ""}
          ${idea.region && (!logistics || idea.activityType === "lodging") ? `<div class="idea-card-sub">${boardIconSvg("i-pin")}${escapeHtml(idea.region)}</div>` : ""}
        </div>
      </div>
      ${address}
      ${options.extraHtml || ""}
      ${badges ? `<div class="idea-card-badges">${badges}</div>` : ""}
      ${sparse ? `<div class="idea-card-hint">Just a title for now · ${window.matchMedia("(hover: none)").matches ? "tap" : "click"} to add details</div>` : ""}
    </div>
  `;
}

function ideaCardKey(event, ideaId) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    openIdeaPanel(ideaId);
  }
}

/* ---- The side panel ---- */
// Opens over the right side of the board; the board stays visible and
// draggable behind it (confirmed: it overlays rather than squeezing the
// board, so on a laptop you can't drop into Decided while it's
// open). On a phone it fills the screen. It lives outside #tab-content,
// so the board can redraw as you type without disturbing the field
// you're in.
function openIdeaPanel(ideaId) {
  flushPanelSave();
  const wasOpen = !!(openIdeaId || openPlaceDay);
  openPlaceDay = null;
  placeDraft = null;
  openIdeaId = ideaId;
  const opened = getActiveTrip() && getIdeas(getActiveTrip().id).find((i) => i.id === ideaId);
  panelOpenedColumn = opened ? columnKeyForIdea(opened) : null;
  panelJustOpened = !wasOpen;
  refreshIdeaPanel();
  renderTabContent(getActiveTrip());
}

function closeIdeaPanel() {
  flushPanelSave();
  // On a phone the card leaves the stage you're looking at when its
  // Stage changed, so say where it went, with an Undo.
  const trip = getActiveTrip();
  const closedId = openIdeaId;
  const from = panelOpenedColumn;
  const idea = trip && closedId && currentTab === "ideas" && getIdeas(trip.id).find((i) => i.id === closedId);
  const moved = idea && isPhoneIdeas() && from && columnKeyForIdea(idea) !== from;
  panelOpenedColumn = null;
  openIdeaId = null;
  openPlaceDay = null;
  placeDraft = null;
  const el = document.getElementById("idea-panel-root");
  if (el) el.innerHTML = "";
  renderTabContent(getActiveTrip());
  if (moved) {
    showToast(`Moved to ${KANBAN_COLUMN_LABELS[columnKeyForIdea(idea)]}`, {
      label: "Undo",
      run: () => moveIdeaToColumn(trip.id, closedId, from)
    });
  }
}

// Redraws just the panel. Called after anything that changes which
// fields it should show (category, the reservation switch, stage).
function refreshIdeaPanel() {
  const root = document.getElementById("idea-panel-root");
  const trip = getActiveTrip();
  if (!root || !trip) return;
  // Redrawing replaces the whole panel, which would scroll it back to
  // the top - so turning on "Needs a reservation" used to bounce you
  // away from the fields it just opened (LUV-91). Keep where you were,
  // unless this is a fresh panel or a different card (clicking another
  // card while the panel is open), which should start at the top.
  const panelKey = openIdeaId || openPlaceDay || "";
  const body = root.querySelector(".idea-panel-body");
  const sameItem = root.dataset.panelKey === panelKey;
  const keepScroll = !panelJustOpened && sameItem && body ? body.scrollTop : 0;
  root.dataset.panelKey = panelKey;
  root.innerHTML = ideaPanelHtml(trip);
  const newBody = root.querySelector(".idea-panel-body");
  if (newBody && keepScroll) newBody.scrollTop = keepScroll;
  panelJustOpened = false;
  wireSwipeToClose();
}

function ideaPanelHtml(trip) {
  if (currentTab === "itinerary" && openPlaceDay) return placePanelHtml(trip);
  const idea = openIdeaId && getIdeas(trip.id).find((i) => i.id === openIdeaId);
  if (!idea) return "";
  if (currentTab === "itinerary") return calendarPanelHtml(trip, idea);
  if (currentTab !== "ideas") return "";
  const col = columnKeyForIdea(idea);
  const f = (field) => `data-field="${field}" oninput="panelInput(this)" onchange="panelCommit(this)"`;
  // LUV-73: the card's type comes first (Activity or one of the three
  // logistics types). Only activities get a group and tags.
  const isActivity = !isLogisticsType(idea.activityType);
  const typePick = [{ value: "activity", label: "Activity", icon: "i-balloon" },
    ...LOGISTICS_TYPES.map((t) => ({ ...t, icon: CATEGORY_LOOK[t.value].icon }))].map((t) => {
    const on = t.value === "activity" ? isActivity : t.value === idea.activityType;
    return `<button type="button" class="${on ? "on" : ""}" aria-pressed="${on}" onclick="handlePanelType('${t.value}')">${boardIconSvg(t.icon)}${t.label}</button>`;
  }).join("");
  const catChips = ACTIVITY_GROUPS.map((t) => `
    <button type="button" class="${t.value === idea.activityType ? "on" : ""}" onclick="handlePanelCategory('${t.value}')">
      ${categoryTileHtml(t.value)}${escapeHtml(CATEGORY_LOOK[t.value].short)}</button>`).join("");
  const ideaTags = idea.tags || [];
  const tagChips = IDEA_TAGS.map((t) => {
    const on = ideaTags.includes(t.value);
    return `<button type="button" class="${on ? "on" : ""}" aria-pressed="${on}" onclick="handlePanelTag('${t.value}')">${boardIconSvg("i-check")}${escapeHtml(t.label)}</button>`;
  }).join("");
  const stagePick = KANBAN_COLUMN_ORDER.map((k) => `
    <button type="button" class="${k === col ? "on" : ""}" onclick="handlePanelStage('${k}')">${KANBAN_COLUMN_LABELS[k].replace("The ", "")}</button>`).join("");
  const sw = (on, onclick, label, disabled) => `
    <div class="toggle-row${disabled ? " is-disabled" : ""}">${label}
      <button type="button" class="switch ${on ? "on" : ""}" aria-pressed="${on}" aria-label="${label}" ${disabled ? "disabled" : `onclick="${onclick}"`}></button>
    </div>`;

  return `
    <aside id="idea-panel" class="idea-panel ${panelJustOpened ? "is-entering" : ""}" role="dialog" aria-label="Idea details" data-swipe-close="closeIdeaPanel">
      <div class="idea-panel-head">
        ${HOME_WAVES_SVG}
        <div class="idea-panel-row">
          ${categoryTileHtml(idea.activityType, "is-big")}
          <input class="idea-panel-title" type="text" maxlength="25" placeholder="Name this idea" value="${escapeHtml(idea.title)}" ${f("title")} aria-label="Title" />
          <button type="button" class="close-x" aria-label="Close" onclick="closeIdeaPanel()">${boardIconSvg("i-x")}</button>
        </div>
        <div class="idea-panel-pills">
          <span class="pill-sky" id="panel-pill-region" ${idea.region ? "" : "hidden"}>${escapeHtml(idea.region)}</span>
          <span class="pill-sky">${KANBAN_COLUMN_LABELS[col]}</span>
        </div>
      </div>

      <div class="idea-panel-body">
        <div class="pf"><span>Stage</span><div class="stage-pick">${stagePick}</div></div>
        ${googleMapsUrl(idea) ? `<a class="gmaps-btn" href="${escapeHtml(googleMapsUrl(idea))}" target="_blank" rel="noopener">${boardIconSvg("i-nav")}Open in Google Maps</a>` : ""}

        <section class="pf-section"><h4>What &amp; where</h4>
          <div class="pf"><span>Type</span><div class="type-pick">${typePick}</div></div>
          ${isActivity ? `
            <div class="pf"><span>What kind</span><div class="cat-pick">${catChips}</div></div>
            <div class="pf"><span>Tags</span><div class="tag-pick">${tagChips}</div>
              <small class="muted">${escapeHtml(IDEA_TAGS[0].help)}</small></div>` : ""}
          <label class="pf">Region<input type="text" placeholder="e.g. Isle of Skye" value="${escapeHtml(idea.region)}" ${f("region")} /></label>
          <label class="pf">Address or meeting point
            <input type="text" placeholder="An address, or paste a Google Maps link" value="${escapeHtml(idea.location.placeName)}"
                   data-field="placeName" onchange="panelCommit(this)" />
            <small class="muted">The map pins this spot. For an exact pin, paste a link from Google Maps. It shows on the card once the idea leaves Ideas.</small>
          </label>
        </section>

        ${panelLogisticsHtml(trip, idea)}

        <section class="pf-section"><h4>Why &amp; link</h4>
          <label class="pf">Notes<textarea placeholder="Why it's interesting, where you saw it…" ${f("description")}>${escapeHtml(idea.description)}</textarea></label>
          <label class="pf">Link
            <span class="pf-link"><input type="text" placeholder="e.g. threechimneys.co.uk" value="${escapeHtml(idea.link)}" ${f("link")} />
            ${idea.link ? `<a href="${escapeHtml(normalizedLinkHref(idea.link))}" target="_blank" rel="noopener">Open ↗</a>` : ""}</span>
          </label>
        </section>

        <section class="pf-section"><h4>Booking</h4>
          ${sw(idea.reservationNeeded, `handleToggleReservationNeeded('${trip.id}', '${idea.id}', ${idea.reservationNeeded})`, "Needs a reservation")}
          ${idea.reservationNeeded ? `
            ${sw(idea.reserved, `handleToggleReserved('${trip.id}', '${idea.id}', ${idea.reserved})`, "Reserved")}
            <div class="pf-row">
              <label class="pf">Reservation time <small class="muted">(optional)</small><input type="time" value="${escapeHtml(idea.reservationTime)}" data-field="reservationTime" onchange="panelCommit(this)" /></label>
              <span></span>
            </div>
            <label class="pf">Confirmation details<textarea placeholder="Confirmation #, phone number, pickup instructions…" ${f("confirmationInfo")}>${escapeHtml(idea.confirmationInfo)}</textarea></label>
            ${idea.reserved && !idea.confirmationInfo ? `<div class="confirmation-nudge">Add confirmation details so it's easy to find while you're traveling.</div>` : ""}
          ` : `<p class="muted small pf-note">Turn this on to track whether it's booked and the confirmation details.</p>`}
        </section>
      </div>

      <div class="idea-panel-foot">
        <span class="muted small">Saves as you type</span>
        <button type="button" class="panel-delete" onclick="handleDeleteIdea('${trip.id}', '${idea.id}')">${boardIconSvg("i-trash")}Delete</button>
      </div>
    </aside>`;
}

// Type-specific fields: Flight and Transport share From/To and
// departure/arrival; Lodging has check-in/check-out. Same fields and
// labels as before, now in the panel.
function panelLogisticsHtml(trip, idea) {
  // Date pickers only offer the trip's dates, plus one day either side
  // (LUV-92): an overnight flight can leave the day before the trip
  // starts or land the day after it ends, and a stay can start the
  // night before. Without a range the picker opened on today's month,
  // so you scrolled months ahead to reach the trip every time. A date
  // saved before this, or before the trip's dates changed, still shows
  // as it is, with the amber note from dateRangeNoteHtml().
  const range = trip.startDate && trip.endDate
    ? ` min="${addDays(trip.startDate, -1)}" max="${addDays(trip.endDate, 1)}"` : "";
  const d = (field, label, type, note) => `<label class="pf">${label}${note ? ` <small class="muted">${note}</small>` : ""}<input type="${type}" value="${escapeHtml(idea[field])}" data-field="${field}"${type === "date" ? range : ""} onchange="panelCommit(this)" /></label>`;
  if (idea.activityType === "flight" || idea.activityType === "transport") {
    return `
      <section class="pf-section"><h4>${escapeHtml(activityTypeLabel(idea.activityType).split(" (")[0])} details</h4>
        <div class="pf-row">
          <label class="pf">From<input type="text" placeholder="e.g. JFK or Mallaig" value="${escapeHtml(idea.from)}" data-field="from" oninput="panelInput(this)" onchange="panelCommit(this)" /></label>
          <label class="pf">To<input type="text" placeholder="e.g. EDI or Armadale" value="${escapeHtml(idea.to)}" data-field="to" oninput="panelInput(this)" onchange="panelCommit(this)" /></label>
        </div>
        <div class="pf-row">${d("departureDate", "Departure date", "date")}${d("departureTime", "Departure time", "time")}</div>
        ${dateRangeNoteHtml(trip, idea)}
        <div class="pf-row">${d("arrivalDate", "Arrival date", "date")}${d("arrivalTime", "Arrival time", "time")}</div>
      </section>`;
  }
  if (idea.activityType === "lodging") {
    return `
      <section class="pf-section"><h4>Lodging details</h4>
        <div class="pf-row">${d("checkInDate", "Check-in date", "date")}${d("checkOutDate", "Check-out date", "date")}</div>
        ${dateRangeNoteHtml(trip, idea)}
        <div class="pf-row">${d("checkInTime", "Check-in time", "time", "(optional)")}${d("checkOutTime", "Check-out time", "time", "(optional)")}</div>
      </section>`;
  }
  return "";
}

/* ---- Saving as you type ---- */
// Text fields save a moment after you stop typing (not on every key,
// which would send a save, and for title/region a fresh map lookup, per
// letter), and again the moment you leave the field. Dates, times and
// dropdowns save when they change.
const PANEL_SAVE_DELAY_MS = 600;
let panelSaveTimer = null;
let panelPendingSave = null;

function panelInput(el) {
  panelPendingSave = { ideaId: openIdeaId, field: el.dataset.field, value: el.value };
  clearTimeout(panelSaveTimer);
  panelSaveTimer = setTimeout(flushPanelSave, PANEL_SAVE_DELAY_MS);
  // The header's region pill follows along as you type.
  if (el.dataset.field === "region") {
    const pill = document.getElementById("panel-pill-region");
    if (pill) { pill.textContent = el.value; pill.hidden = !el.value.trim(); }
  }
}

function panelCommit(el) {
  panelPendingSave = { ideaId: openIdeaId, field: el.dataset.field, value: el.value };
  flushPanelSave();
  // Dates can add or clear the "outside the trip" note.
  if (["departureDate", "arrivalDate", "checkInDate", "checkOutDate"].includes(el.dataset.field)) refreshIdeaPanel();
}

function flushPanelSave() {
  clearTimeout(panelSaveTimer);
  const save = panelPendingSave;
  panelPendingSave = null;
  const trip = getActiveTrip();
  if (!save || !trip) return;
  const idea = getIdeas(trip.id).find((i) => i.id === save.ideaId);
  if (!idea) return;
  if (save.field === "placeName") {
    const typed = save.value.trim();
    if (typed === (idea.location.placeName || "")) return;
    // A pasted Google Maps link pins the card exactly, with no lookup
    // (LUV-97). Anything else is a typed address, looked up as before.
    const link = typeof parseGoogleMapsLink === "function" ? parseGoogleMapsLink(typed) : null;
    if (link && (link.kind === "short" || link.kind === "unreadable")) {
      setPanelPlaceField(idea.location.placeName || "");
      showToast(link.kind === "short"
        ? "Short share links can't be read yet. Open the place in Google Maps on your computer and copy the link from the address bar instead."
        : "That Google Maps link doesn't point to one place. Open the place itself in Google Maps and copy its link.");
      return;
    }
    if (link && link.kind === "pin") {
      // "address" precision: an exact pin, so later title or region
      // edits leave it alone (see updateIdea in storage.js).
      const placeName = link.name || "Pinned from Google Maps";
      setIdeaLocation(trip.id, save.ideaId, { placeName, lat: link.lat, lng: link.lng, geocodeStatus: "success", precision: "address" });
      setPanelPlaceField(placeName);
      showToast(`Pinned ${placeName} from your Google Maps link.`);
    } else {
      // A changed address needs a fresh map lookup. A Google search link
      // with no coordinates is looked up by its words.
      const placeName = link && link.kind === "text" ? link.text : typed;
      setIdeaLocation(trip.id, save.ideaId, { placeName, lat: null, lng: null, geocodeStatus: "pending", precision: null });
      if (placeName !== typed) setPanelPlaceField(placeName);
    }
  } else {
    // Text is trimmed when saved, except mid-typing spaces still in the box.
    const value = ["title", "region", "description", "link", "urgencyNotes", "confirmationInfo", "from", "to"].includes(save.field) ? save.value.trim() : save.value;
    if (value === (idea[save.field] || "")) return;
    updateIdea(trip.id, save.ideaId, { [save.field]: value });
  }
  // Redraw the board (the panel lives outside it, so the field you're
  // typing in is left alone).
  renderTabContent(trip);
}

// Puts a value back in the open panel's address field without
// redrawing the panel: the link you pasted becomes the place's name,
// or a link that can't be used goes back to what was there before.
function setPanelPlaceField(value) {
  const field = document.querySelector('#idea-panel-root [data-field="placeName"]');
  if (field) field.value = value;
}

// Switching to a logistics type remembers the card's group, so switching
// back to Activity in the same session puts it back (a mis-click costs
// nothing). Memory only: the stored card just has its activityType.
const panelLastGroup = {};

function handlePanelType(type) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === openIdeaId);
  if (!idea) return;
  if (type === "activity") {
    if (!isLogisticsType(idea.activityType)) return;
    handlePanelCategory(panelLastGroup[idea.id] || "other");
    return;
  }
  if (!isLogisticsType(idea.activityType)) panelLastGroup[idea.id] = idea.activityType;
  handlePanelCategory(type);
}

function handlePanelTag(tag) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === openIdeaId);
  if (!idea) return;
  flushPanelSave();
  const tags = idea.tags || [];
  updateIdea(trip.id, idea.id, { tags: tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag] });
  refreshIdeaPanel();
}

function handlePanelCategory(type) {
  const trip = getActiveTrip();
  flushPanelSave();
  updateIdea(trip.id, openIdeaId, { activityType: type });
  refreshIdeaPanel();
  renderTabContent(trip);
}

function handlePanelStage(columnKey) {
  const trip = getActiveTrip();
  flushPanelSave();
  moveIdeaToColumn(trip.id, openIdeaId, columnKey);
  refreshIdeaPanel();
}

/* ---- Editing helpers kept from before ---- */
// The address (location.placeName) is nested under idea.location and, unlike the plain
// fields above, has a real second concern: an edited place name
// invalidates whatever lat/lng was previously looked up for the old
// text. Resetting geocodeStatus back to "pending" (and clearing
// lat/lng) here means an edited idea always gets re-geocoded rather
// than silently keeping a stale pin position.
function handleUpdateIdeaLocation(tripId, ideaId, placeName) {
  setIdeaLocation(tripId, ideaId, { placeName, lat: null, lng: null, geocodeStatus: "pending", precision: null });
  renderTabContent(getActiveTrip());
}

// Moving a card sets the fields that together define its column
// (selected, finalized) - the column itself is never stored directly.
// Leaving Decided while a reservation is actually in place
// (reservationNeeded && reserved) is treated as canceling that
// reservation, so it's gated behind a confirm() - the same
// are-you-sure pattern the app already uses for confirmDeleteTrip().
// Declining leaves everything untouched; this check runs for BOTH the
// move buttons and drag-and-drop, since both funnel through here.
function moveIdeaToColumn(tripId, ideaId, columnKey) {
  const idea = getIdeas(tripId).find((i) => i.id === ideaId);
  if (!idea) return;

  const currentColumn = columnKeyForIdea(idea);
  if (currentColumn === columnKey) return; // dropped back where it started

  const hasLiveReservation = idea.reservationNeeded && idea.reserved;
  const updates = {
    selected: columnKey !== "ideas",
    finalized: columnKey === "itinerary"
  };

  // Leaving Decided takes a card off the calendar, so if it's on a day
  // (or has a live reservation), ask first - one question covering
  // both (Dec 16 review). Planning a day around something and losing it
  // by accident is easy to miss, especially on a shared trip.
  const leavingDecided = currentColumn === "itinerary" && columnKey !== "itinerary";
  const isPlaced = idea.scheduled && idea.scheduled.date;
  if (leavingDecided && (isPlaced || hasLiveReservation)) {
    const day = isPlaced ? parseLocalDate(idea.scheduled.date).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }) : "";
    const parts = [];
    if (isPlaced) parts.push(`take it off the calendar (${day})`);
    if (hasLiveReservation) parts.push("mean its reservation needs to be canceled");
    const confirmed = confirm(`Moving "${idea.title}" out of Decided will ${parts.join(" and ")}. Continue?`);
    if (!confirmed) return;
    if (hasLiveReservation) updates.reserved = false;
  }

  // Fixed 2026-09-12 (LUV-7 Step 2): leaving Decided used to
  // leave the card's calendar placement (scheduled) untouched - it
  // just became invisible, filtered out of the calendar view, rather
  // than actually clearing. A card moved back in later would then
  // start from a stale placement instead of a clean slate.
  if (currentColumn === "itinerary" && columnKey !== "itinerary") {
    unscheduleIdea(tripId, ideaId);
  }

  updateIdea(tripId, ideaId, updates);
  renderTabContent(getActiveTrip());
  if (openIdeaId === ideaId) refreshIdeaPanel();
}

/* ---- Dragging cards between columns ---- */
// The tilt-and-lift drag confirmed in round 1.5: the card follows the
// pointer exactly (it's moved into <body> and positioned with a
// transform), leans with your movement on a spring, and a pulsing slot
// shows where it will land. With a mouse, a press becomes a drag after
// moving 6px, so a plain click still opens the panel. On a touch screen,
// moving your finger has to keep scrolling the board, so a drag starts
// with a short press-and-hold instead.
//
// Cards move between columns only. The order inside a column isn't
// saved anywhere (see sortColumnIdeas), so the slot shows where the card
// will actually end up rather than letting you pick a spot it wouldn't
// keep.
const DRAG_START_PX = 6;
const TOUCH_HOLD_MS = 350;
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let boardPress = null;
let boardDrag = null;

function ideaPointerDown(event) {
  if (event.button > 0 || boardDrag) return;
  if (event.target.closest("a, button, input, textarea, select")) return;
  const card = event.currentTarget;
  // On the phone board cards never drag (they change stage in the
  // panel), so any press is treated like a touch with no hold: moving
  // means scrolling or swiping stages, lifting without moving opens it.
  if (isPhoneIdeas()) { boardPress = { card, x: event.clientX, y: event.clientY, touch: true, holdTimer: null }; return; }
  boardPress = { card, x: event.clientX, y: event.clientY, touch: event.pointerType === "touch", holdTimer: null };
  if (boardPress.touch) {
    boardPress.holdTimer = setTimeout(() => {
      if (boardPress && boardPress.card === card) {
        card.classList.add("is-held");
        startBoardDrag(card, boardPress.x, boardPress.y);
      }
    }, TOUCH_HOLD_MS);
  }
}

document.addEventListener("pointermove", (event) => {
  if (boardPress && !boardDrag) {
    const moved = Math.hypot(event.clientX - boardPress.x, event.clientY - boardPress.y);
    if (boardPress.touch) {
      // Moving before the hold finishes means you're scrolling.
      if (moved > 8) { clearTimeout(boardPress.holdTimer); boardPress = null; }
    } else if (moved > DRAG_START_PX) {
      startBoardDrag(boardPress.card, boardPress.x, boardPress.y);
    }
  }
  if (boardDrag && !boardDrag.dropping) moveBoardDrag(event.clientX, event.clientY);
});

document.addEventListener("pointerup", () => {
  if (boardDrag) { if (!boardDrag.dropping) endBoardDrag(); return; }
  if (boardPress) {
    clearTimeout(boardPress.holdTimer);
    const id = boardPress.card.dataset.ideaId;
    boardPress = null;
    openIdeaPanel(id);
  }
});

document.addEventListener("pointercancel", () => {
  if (boardPress) { clearTimeout(boardPress.holdTimer); boardPress = null; }
  if (boardDrag && !boardDrag.dropping) endBoardDrag();
});

// While a touch drag is on, stop the page from scrolling under it.
document.addEventListener("touchmove", (event) => {
  if (boardDrag) event.preventDefault();
}, { passive: false });

function startBoardDrag(card, px, py) {
  boardPress = null;
  card.classList.remove("pop-in");
  const rect = card.getBoundingClientRect();
  const slot = document.createElement("div");
  slot.className = "drop-slot";
  slot.style.height = `${rect.height}px`;
  card.after(slot);
  card.style.width = `${rect.width}px`;
  card.classList.add("drag-ghost");
  document.body.appendChild(card);
  document.body.classList.add("is-dragging-card");
  boardDrag = {
    card, slot, id: card.dataset.ideaId, from: card.dataset.column,
    grabX: px - rect.left, grabY: py - rect.top, x: rect.left, y: rect.top,
    lastX: px, vx: 0, rot: 0, rotV: 0, scale: 1, scaleV: 0, dropping: false
  };
  requestAnimationFrame(boardDragTick);
}

function moveBoardDrag(px, py) {
  const d = boardDrag;
  d.x = px - d.grabX;
  d.y = py - d.grabY;
  d.vx = px - d.lastX;
  d.lastX = px;
  const columns = [...document.querySelectorAll(".kanban-column")];
  const column = columns.find((c) => { const b = c.getBoundingClientRect(); return px >= b.left && px <= b.right; });
  columns.forEach((c) => c.classList.toggle("drop-target", c === column));
  if (!column) return;
  // Put the slot where the card will really land in that column.
  const key = column.dataset.column;
  const zone = column.querySelector(".kanban-dropzone");
  const empty = zone.querySelector(".kanban-empty");
  if (empty) empty.hidden = true;
  const others = [...zone.querySelectorAll(".idea-card")];
  const goesBefore = others.find((c) => (key === "ideas" ? c.dataset.ideaId < d.id : c.dataset.ideaId > d.id));
  if (goesBefore) { if (d.slot.nextElementSibling !== goesBefore) goesBefore.before(d.slot); }
  else if (d.slot.parentElement !== zone || d.slot.nextElementSibling) zone.appendChild(d.slot);
}

// A small spring, shared by the board's and the calendar's drags: the
// card leans toward the direction you're moving (more when you move
// faster), settles back, and lifts slightly. Once dropped, it glides
// into place. Returns true when it has settled.
function dragSpringStep(d) {
  const target = d.dropping ? 0 : (prefersReducedMotion ? 0 : -3 + Math.max(-14, Math.min(14, d.vx * 0.9)));
  d.vx *= 0.85;
  d.rotV = (d.rotV + (target - d.rot) * 0.16) * 0.78;
  d.rot += d.rotV;
  d.scaleV = (d.scaleV + ((d.dropping ? 1 : 1.05) - d.scale) * 0.22) * 0.7;
  d.scale += d.scaleV;
  if (!d.dropping) return false;
  d.x += (d.toX - d.x) * 0.22;
  d.y += (d.toY - d.y) * 0.22;
  const settled = Math.abs(d.toX - d.x) < 0.5 && Math.abs(d.toY - d.y) < 0.5 && Math.abs(d.rot) < 0.2 && Math.abs(d.scale - 1) < 0.003;
  return settled || prefersReducedMotion;
}

function boardDragTick() {
  const d = boardDrag;
  if (!d) return;
  if (dragSpringStep(d)) return finishBoardDrag();
  d.card.style.transform = `translate3d(${d.x}px, ${d.y}px, 0) rotate(${d.rot}deg) scale(${d.scale})`;
  requestAnimationFrame(boardDragTick);
}

function endBoardDrag() {
  const r = boardDrag.slot.getBoundingClientRect();
  boardDrag.toX = r.left;
  boardDrag.toY = r.top;
  boardDrag.dropping = true;
  document.querySelectorAll(".kanban-column").forEach((c) => c.classList.remove("drop-target"));
}

function finishBoardDrag() {
  const d = boardDrag;
  const column = d.slot.closest(".kanban-column");
  const to = column ? column.dataset.column : d.from;
  document.body.classList.remove("is-dragging-card");
  d.card.remove();
  d.slot.remove();
  boardDrag = null;
  const trip = getActiveTrip();
  // moveIdeaToColumn still asks before cancelling a live reservation;
  // if you say no, the card just goes back.
  if (to !== d.from) moveIdeaToColumn(trip.id, d.id, to);
  else renderTabContent(trip);
  if (openIdeaId === d.id) refreshIdeaPanel();
}

/* ---- Esc closes whatever's open on the board or the calendar ---- */
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || currentScreen !== "trip") return;
  if (isTripSheetOpen) { closeTripSheet(); return; }
  if (isStageMenuOpen) {
    toggleStageMenu(false);
    document.getElementById("stage-btn").focus();
    return;
  }
  if (currentTab === "itinerary") {
    if (isFilterOpen) toggleIdeaFilters();
    else if (isCalendarPopoverOpen()) handleCloseCalendarPopover();
    else if (phoneSheet) closePhoneBlocks();
    else if (phonePlacingId) cancelPhonePlacing();
    else if (openIdeaId || openPlaceDay) closeIdeaPanel();
    return;
  }
  if (currentTab !== "ideas") return;
  if (isAddSheetOpen) closeAddSheet();
  else if (isQuickAddOpen || isMapQuickAddOpen) closeQuickAdd();
  else if (isFilterOpen) toggleIdeaFilters();
  else if (openIdeaId) closeIdeaPanel();
  else if (isMapFullScreen) toggleMapFullScreen();
});

// Builds <option> tags from storage.js's fixed lists, so the labels only
// live in one place (storage.js) instead of being typed out again here.
function activityTypeOptionsHtml(selectedValue) {
  return ACTIVITY_TYPES.map(
    (t) => `<option value="${t.value}" ${t.value === selectedValue ? "selected" : ""}>${escapeHtml(t.label)}</option>`
  ).join("");
}

function activityTypeLabel(value) {
  const match = ACTIVITY_TYPES.find((t) => t.value === value);
  return match ? match.label : value;
}

// Deleting happens right away, with an Undo in the toast for a few
// seconds (the "ambient, not interruptive" rule from round 2) instead
// of an "Are you sure?" box. Undo puts back the exact same card,
// calendar spot and all.
function handleDeleteIdea(tripId, ideaId) {
  const idea = getIdeas(tripId).find((i) => i.id === ideaId);
  if (!idea) return;
  const copy = JSON.parse(JSON.stringify(idea));
  panelPendingSave = null;
  deleteIdea(tripId, ideaId);
  if (openIdeaId === ideaId) closeIdeaPanel();
  else renderTabContent(getActiveTrip());
  showToast(`Deleted "${idea.title || "Untitled idea"}"`, {
    label: "Undo",
    run: () => {
      restoreIdea(tripId, copy);
      if (getActiveTrip() && getActiveTrip().id === tripId && currentScreen === "trip") renderTabContent(getActiveTrip());
    }
  });
}

// Turning reservations off also resets urgent and reserved back to
// false - both only mean something when a reservation is actually
// needed, so there's no such thing as "urgent, but no reservation
// needed" or "reserved, but no reservation needed" left lying around.
function handleToggleReservationNeeded(tripId, ideaId, currentlyNeeded) {
  flushPanelSave();
  const turningOff = currentlyNeeded;
  const updates = { reservationNeeded: !currentlyNeeded };
  if (turningOff) {
    updates.urgent = false;
    updates.reserved = false;
  }
  updateIdea(tripId, ideaId, updates);
  refreshIdeaPanel();
  renderTabContent(getActiveTrip());
}

function handleToggleReserved(tripId, ideaId, currentlyReserved) {
  flushPanelSave();
  updateIdea(tripId, ideaId, { reserved: !currentlyReserved });
  refreshIdeaPanel();
  renderTabContent(getActiveTrip());
}

/* ------------------------------- Map view -------------------------------- */
// The "Map" half of the Board/Map toggle (LUV-9). Reviewed in
// mockup/map-view-mockup.html; the decisions and their reasons are in
// the Product Decisions Log, "Map view".
//
// Two halves:
//   - the list on the left, built here like the rest of the app;
//   - the Google map on the right, drawn by js/map.js. This file never
//     talks to Google: it hands map.js plain pins and journeys, and
//     map.js calls back when you hover, click or move the map.
//
// The list follows the map: pan or zoom and the list narrows to what's
// in view, with a "Show all" to zoom back out to everything.

const MAP_SECTION_ORDER = ["itinerary", "plan", "ideas"]; // Decided first: it's what you're actually doing

function isJourneyIdea(idea) {
  return idea.activityType === "flight" || idea.activityType === "transport";
}

// Whether a card has something to draw. A journey needs both ends; it
// never uses its own pin (see Hard-to-Change entry 16).
function isIdeaOnMap(idea) {
  if (isJourneyIdea(idea)) {
    return !!(idea.fromLocation && idea.toLocation
      && idea.fromLocation.geocodeStatus === "success" && idea.toLocation.geocodeStatus === "success");
  }
  return idea.location.geocodeStatus === "success";
}

// Why a card isn't on the map, in words.
function mapMissingReason(idea) {
  if (isJourneyIdea(idea)) {
    if (!idea.from || !idea.to) return "Add where it leaves from and where it goes to draw it.";
    const ends = [idea.fromLocation, idea.toLocation];
    return ends.some((e) => e && e.geocodeStatus === "failed")
      ? "Couldn't find one of its stops. Check From and To."
      : "Still looking up its stops&hellip;";
  }
  return idea.location.geocodeStatus === "failed"
    ? "Couldn't find this place. Add an address to pin it."
    : "Still looking up this place&hellip;";
}

// The cards this view works with, already filtered (visibleIdeas,
// stages included). Remembered for the list, which redraws on its
// own when the map moves.
let mapShownIdeas = [];

function mapViewHtml(visibleIdeas) {
  const trip = getActiveTrip();
  mapShownIdeas = visibleIdeas;
  const filtered = activeIdeaFilterCount() || ideaFilters.stages.length;

  return `
    <div class="mv">
      <div class="mv-list" id="mv-list">${mapListHtml()}</div>
      <div class="mv-map">
        <div class="mv-gslot" id="mv-gslot"></div>
        ${isPhoneIdeas() ? stageButtonHtml(getIdeas(trip.id), "map") : ""}
        <button type="button" class="mv-fit" onclick="fitIdeasMapToAll()" aria-label="Fit all"><span class="mv-fit-text">Fit all</span>${boardIconSvg("i-fit", "mv-fit-ico")}</button>
        <div class="mv-preview" id="mv-preview" hidden></div>
        <button type="button" class="mv-expand" onclick="toggleMapFullScreen()" aria-pressed="${isMapFullScreen}"
                aria-label="${isMapFullScreen ? "Exit full screen" : "Full screen map"}" title="${isMapFullScreen ? "Exit full screen (Esc)" : "Full screen"}">${mapExpandIconHtml()}</button>
        ${mapShownIdeas.some(isIdeaOnMap) ? "" : `<div class="mv-empty">${filtered && !mapShownIdeas.length ? "No cards match what you've picked." : "Add an address or region to a card and it'll appear here."}</div>`}
      </div>
    </div>
  `;
}

// The list: cards in view on the map, grouped by stage, then anything
// that can't be drawn yet.
function mapListHtml() {
  const trip = getActiveTrip();
  const onMap = mapShownIdeas.filter(isIdeaOnMap);
  const missing = mapShownIdeas.filter((idea) => !isIdeaOnMap(idea));
  const inView = mapInViewIds ? onMap.filter((idea) => mapInViewIds.includes(idea.id)) : onMap;
  const narrowed = inView.length < onMap.length;

  const card = (idea) => kanbanCardHtml(trip, idea, columnKeyForIdea(idea), {
    onMap: true,
    // Found only by its region, so the pin sits at the region's middle.
    extraHtml: !isJourneyIdea(idea) && idea.location.precision === "region"
      ? `<span class="mv-approx">Approximate · region only</span>` : ""
  });
  const sections = MAP_SECTION_ORDER.map((key) => {
    const ideas = inView.filter((idea) => columnKeyForIdea(idea) === key);
    if (!ideas.length) return "";
    return `<div class="mv-sec"><h4>${KANBAN_COLUMN_LABELS[key]}<span>${ideas.length}</span></h4>${ideas.map(card).join("")}</div>`;
  }).join("");

  return `
    ${narrowed ? `<div class="mv-follow"><span>Showing <b>${inView.length}</b> in this area</span><button type="button" onclick="fitIdeasMapToAll()">Show all ${onMap.length}</button></div>` : ""}
    ${sections}
    ${narrowed && !inView.length ? `<p class="mv-nothing">Nothing in this part of the map.</p>` : ""}
    ${!mapShownIdeas.length ? `<p class="mv-nothing">${activeIdeaFilterCount() || ideaFilters.stages.length ? "No cards match what you've picked." : "No cards in this trip yet."}</p>` : ""}
    ${missing.length ? `
      <div class="mv-sec mv-missing"><h4>Not on the map<span>${missing.length}</span></h4>
        ${missing.map((idea) => `${card(idea)}<p class="mv-hint">${mapMissingReason(idea)}</p>`).join("")}
      </div>` : ""}
  `;
}

function renderMapList() {
  const list = document.getElementById("mv-list");
  if (list) list.innerHTML = mapListHtml();
  markMapHover();
}

// Hands the cards to map.js as pins and journeys.
async function drawIdeasMap(trip) {
  const slot = document.getElementById("mv-gslot");
  if (!slot || !window.setoutMap) return;
  if (mapDrawnTripId !== trip.id) {
    mapDrawnTripId = trip.id;
    mapInViewIds = null;
    window.setoutMap.refitNextDraw();
  }
  const onMap = mapShownIdeas.filter(isIdeaOnMap);
  const pins = onMap.filter((idea) => !isJourneyIdea(idea)).map((idea) => ({
    id: idea.id,
    lat: idea.location.lat,
    lng: idea.location.lng,
    rough: idea.location.precision === "region",
    title: escapeHtml(idea.title || "Untitled idea"),
    titleText: idea.title || "Untitled idea",
    stage: escapeHtml(KANBAN_COLUMN_LABELS[columnKeyForIdea(idea)] || ""),
    html: categoryTileHtml(idea.activityType)
  }));
  const routes = onMap.filter(isJourneyIdea).map((idea) => ({
    id: idea.id,
    kind: idea.activityType,
    from: { lat: idea.fromLocation.lat, lng: idea.fromLocation.lng },
    to: { lat: idea.toLocation.lat, lng: idea.toLocation.lng },
    fromLabel: escapeHtml(idea.from),
    toLabel: escapeHtml(idea.to),
    title: escapeHtml(idea.title || `${idea.from} → ${idea.to}`),
    titleText: idea.title || "",
    html: boardIconSvg(idea.activityType === "flight" ? "i-plane" : "i-train")
  }));
  // With nothing to draw, the map centres on the trip's destination.
  const fallback = onMap.length || !window.setoutGeocode ? null : await window.setoutGeocode.findCentre(trip);
  if (!slot.isConnected) return;
  // On a phone there's no list beside the map, so with no signal the
  // message points to the card's Open in Google Maps instead (LUV-15:
  // Luvean chose this over SetOut drawing its own offline map).
  // A tablet has no list either; its cards are on the Board.
  const messages = isPhoneIdeas() ? {
    offline: PHONE_MAP_OFFLINE_HTML,
    failed: PHONE_MAP_OFFLINE_HTML.replace("No signal, so the map can't load.", "The map couldn't load right now.")
  } : isCompact() ? {
    offline: "The map needs a connection. Your ideas are all on the Board.",
    failed: "The map couldn't load right now. Your ideas are all on the Board."
  } : null;
  // The open card's pin stays lit (LUV-99). On a phone the preview card
  // is redrawn hidden with the tab, so nothing is lit after a redraw.
  const selectedId = isPhoneIdeas() ? null : openIdeaId;
  window.setoutMap.render(slot, { pins, routes, fallback, messages, selectedId }, {
    onClick: (id) => (isPhoneIdeas() ? showPhoneMapPreview(id) : openIdeaPanel(id)),
    // Clicking the empty map on a laptop closes the open card, which
    // also clears its pin's highlight (the phone closes its preview
    // through onHover(null) below).
    onMapClick: () => { if (!isPhoneIdeas() && openIdeaId) closeIdeaPanel(); },
    onClusterOpen: () => { if (isPhoneIdeas()) showPhoneMapPreview(null); },
    // Google calls this with null when the empty map is clicked, which on
    // a phone also closes the pin preview.
    onHover: (id) => { mapHoverId = id; markMapHover(id); if (!id && isPhoneIdeas()) showPhoneMapPreview(null); },
    onView: (ids, allInView) => {
      const next = allInView ? null : ids;
      if (JSON.stringify(next) === JSON.stringify(mapInViewIds)) return;
      mapInViewIds = next;
      renderMapList();
    }
  });
}

// Grows the map over the sidebar, header and list, inside the app
// rather than the browser's own full-screen mode, which would also hide
// your tabs and address bar. Only the button and a body class change,
// so the map isn't redrawn; Google notices the new size on its own.
function toggleMapFullScreen() {
  isMapFullScreen = !isMapFullScreen;
  document.body.classList.toggle("mv-full", isMapFullScreen);
  const button = document.querySelector(".mv-expand");
  if (button) {
    button.innerHTML = mapExpandIconHtml();
    button.setAttribute("aria-pressed", isMapFullScreen);
    button.setAttribute("aria-label", isMapFullScreen ? "Exit full screen" : "Full screen map");
    button.title = isMapFullScreen ? "Exit full screen (Esc)" : "Full screen";
  }
}

function mapExpandIconHtml() {
  return isMapFullScreen
    ? `${boardIconSvg("i-collapse")}<span class="lbl">Exit full screen</span>`
    : boardIconSvg("i-expand");
}

function fitIdeasMapToAll() {
  if (window.setoutMap) window.setoutMap.fit();
}

// Hovering a card lights up its pin; hovering a pin lights up its card
// (and scrolls the list to it if it's out of sight).
function markMapHover(scrollToId) {
  document.querySelectorAll("#mv-list .idea-card").forEach((el) => el.classList.toggle("is-hover", el.dataset.ideaId === mapHoverId));
  if (!scrollToId) return;
  const list = document.getElementById("mv-list");
  const el = list && list.querySelector(`.idea-card[data-idea-id="${scrollToId}"]`);
  if (!el) return;
  const a = list.getBoundingClientRect();
  const b = el.getBoundingClientRect();
  if (b.top < a.top || b.bottom > a.bottom) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

document.addEventListener("mouseover", (event) => {
  const card = event.target.closest && event.target.closest("#mv-list .idea-card");
  const id = card ? card.dataset.ideaId : null;
  if (id === mapHoverId) return;
  if (!card && !event.target.closest?.("#mv-list")) return;
  mapHoverId = id;
  markMapHover();
  if (window.setoutMap) window.setoutMap.highlight(id);
});

// The map came back online: draw it.
window.addEventListener("online", () => {
  if (currentScreen === "trip" && currentTab === "ideas" && ideasView === "map") renderTabContent(getActiveTrip());
});

/* ---------------------------- Itinerary tab ---------------------------- */
// Building-view calendar (LUV-6). Phase 3, Step 3: drag-and-drop
// placement plus extend/shrink, for both regular slots and the All Day
// row - full parity with the confirmed calendar mockup for these two
// mechanics. Deliberately NOT in this step: click-to-edit, collision
// warning flags, and auto-scheduling from confirmed flight/lodging
// dates - those are Phase 4 (see product-decisions.md's "Lodging/
// flight editing + auto-scheduling" section).
//
// The Lodging row stays fully inert here on purpose - dragging
// something onto it was never actually part of the confirmed mockup
// (its Lodging bars are hand-built HTML illustrating what AUTO
// placement from checkInDate/checkOutDate will look like once Phase 4
// wires that up). Building drag-and-drop for it now would mean
// inventing an interaction nobody has reviewed.
//
// Grid rules (confirmed in the calendar mockup, product-decisions.md):
// weeks start Sunday regardless of the trip's own start day, days
// outside the trip's date range are grayed out and non-interactive,
// each day has a Location row (LUV-51), an All Day row, four regular
// slots, and a Lodging row.

const CALENDAR_SLOTS = [
  { key: "allday", label: "All day" },
  { key: "morning", label: "Morning" },
  { key: "midday", label: "Midday" },
  { key: "afternoon", label: "Afternoon" },
  { key: "evening", label: "Evening" },
  { key: "lodging", label: "Lodging" }
];

// Row each slot lands on inside .cal-grid's CSS grid (row 1 is the
// header row, built from document order - see calendarWeekBlockHtml).
// Kept explicit here because placed items are now positioned with an
// inline grid-row instead of being nested inside one specific cell div
// - that's what lets an item's box actually stretch across several
// rows/columns for extend/shrink instead of being trapped in one cell.
//
// Row 2 is the Location row (LUV-51), which isn't a slot - nothing is
// ever scheduled into it - so it has its own constant. Adding it moved
// every slot down one; the slot strings themselves didn't change, so
// no saved placement moved (Hard-to-Change entries 8 and 12).
const LOCATION_ROW = 2;
const CALENDAR_SLOT_ROWS = { allday: 3, morning: 4, midday: 5, afternoon: 6, evening: 7, lodging: 8 };

// Only these four slots support the "stretch across contiguous slots
// in one day" extend/shrink mechanic - All Day stretches across DAYS
// instead (a different axis, handled separately below), and Lodging
// has no interactivity at all this pass.
const REGULAR_SLOT_KEYS = ["morning", "midday", "afternoon", "evening"];

/* ---- Auto-scheduling (LUV-7 Step 2) ---- */
// "Confirmed date/time always wins" (product-decisions.md, 2026-09-12)
// - Flight/Transport/Lodging cards with a real, confirmed date auto-
// place onto the calendar rather than requiring a manual drag. Scoped
// to these three types only: a plain activity's reservationTime has
// no paired date field, so there's structurally nothing to place it
// against (see "Phase 4, Step 2" in product-decisions.md).
const AUTO_SCHEDULE_TYPES = ["flight", "transport", "lodging"];

// Time-of-day cutoffs for placing a Flight/Transport departure/arrival
// into a slot (confirmed 2026-09-12 - the mockup's own cutoffs were
// explicitly illustrative, not locked). "HH:MM" 24hr, from
// <input type="time">.
function slotForTime(timeStr) {
  const match = /^(\d{1,2}):(\d{2})/.exec(timeStr || "");
  if (!match) return null;
  const hour = parseInt(match[1], 10);
  if (hour < 11) return "morning";
  if (hour < 14) return "midday";
  if (hour < 17) return "afternoon";
  return "evening";
}

function daysBetweenDates(startIso, endIso) {
  const start = parseLocalDate(startIso);
  const end = parseLocalDate(endIso);
  return Math.round((end - start) / (1000 * 60 * 60 * 24));
}

// Computes where an idea SHOULD sit on the calendar right now, purely
// from its own confirmed fields - never reads or depends on its
// current idea.scheduled value. Returns null if this idea's type
// doesn't auto-schedule, or if it does but the required fields aren't
// filled in yet (in which case syncAutoScheduledIdeas() below
// unschedules it rather than leaving a stale placement).
function computeAutoSchedule(idea) {
  if (idea.activityType === "lodging") {
    if (!idea.checkInDate || !idea.checkOutDate) return null;
    // Span is inclusive of BOTH the check-in and check-out calendar
    // days (a 3-night stay, check in Mon/check out Thu, shows as a
    // 4-day-wide bar) - matches the display logic already written for
    // which segment shows checkInTime vs checkOutTime (see
    // placedCardTimeLabel below), confirmed in product-decisions.md.
    const span = daysBetweenDates(idea.checkInDate, idea.checkOutDate) + 1;
    if (span < 1) return null; // checkout on/before checkin - invalid range, nothing sensible to place
    return { date: idea.checkInDate, slot: "lodging", span };
  }

  if (idea.activityType === "flight" || idea.activityType === "transport") {
    if (!idea.departureDate || !idea.departureTime) return null;
    const departureSlot = slotForTime(idea.departureTime);
    if (!departureSlot) return null;

    // Same-day arrival with a known time: a real spanning bar from
    // departure slot through arrival slot, reusing the existing
    // regular-slot extend mechanic directly (cheap - see
    // product-decisions.md's "Phase 4, Step 2"). Cross-day arrivals
    // are NOT handled here - see crossDayArrivalEchoes() below for why
    // that's a derived echo instead of a second real placement.
    if (idea.arrivalDate && idea.arrivalTime && idea.arrivalDate === idea.departureDate) {
      const arrivalSlot = slotForTime(idea.arrivalTime);
      if (arrivalSlot) {
        const depIdx = REGULAR_SLOT_KEYS.indexOf(departureSlot);
        const arrIdx = REGULAR_SLOT_KEYS.indexOf(arrivalSlot);
        const span = Math.max(1, arrIdx - depIdx + 1);
        return { date: idea.departureDate, slot: departureSlot, span };
      }
    }

    return { date: idea.departureDate, slot: departureSlot, span: 1 };
  }

  return null;
}

// Corrects drift between what's stored (idea.scheduled) and what the
// confirmed fields actually say, for every Flight/Transport/Lodging
// card in Decided. Deliberately called from itineraryTabHtml()
// itself (a render function) rather than hunting down every place a
// relevant field could change - the kanban card's inline-edit body,
// the calendar popover, AND moving a card into Decided all could
// change these fields, and a render-time sync guarantees "confirmed
// data always wins" stays true no matter which path caused the
// change, without needing a hook at each one individually. This is a
// deliberate, narrow exception to "render functions only read data,
// they don't write it" (see this file's header comment) - flagged
// here so it doesn't look like an oversight if it's ever ported
// elsewhere.
//
// Never touches a plain activity's manually-set idea.scheduled -
// computeAutoSchedule() only returns non-null for the three
// auto-schedule types, so anything else is filtered out before this
// function ever looks at it.
//
// Runs the same overlap-eviction check a manual drag/extend already
// uses (fixed 2026-09-12, found during Step 3 testing): without this,
// an auto-placed spanning bar (e.g. a same-day flight spanning
// Midday+Afternoon) could genuinely, partially overlap a different
// card without evicting OR grouping it - the multi-item-stacking/
// collision-flag path above only fires on an EXACT footprint match,
// and a partial overlap was silently falling through both mechanisms,
// rendering as two overlapping boxes with no relationship to each
// other. Lodging isn't included here - it has no eviction mechanism
// at all yet (see LUV-26).
//
// Note on processing order: this loop can, in principle, evict a
// LATER-processed item in the same pass before this loop reaches it,
// in which case that item's cached `current` (read before the evict)
// is briefly stale. Not specially handled - the very next render
// (which the app's re-render-on-every-change architecture triggers
// immediately after any interaction) re-runs this sync against fresh
// data and self-corrects. A real inconsistency surviving more than one
// render would be worth revisiting; a one-frame one isn't.
function syncAutoScheduledIdeas(tripId, itineraryIdeas) {
  itineraryIdeas
    .filter((idea) => AUTO_SCHEDULE_TYPES.includes(idea.activityType))
    .forEach((idea) => {
      const target = computeAutoSchedule(idea);
      const current = idea.scheduled;
      const isScheduled = !!(current && current.date);

      if (!target) {
        // Required confirmed fields are missing (or got cleared) - if
        // this was previously auto-placed, send it back to the
        // sidebar rather than leaving a stale placement.
        if (isScheduled) unscheduleIdea(tripId, idea.id);
        return;
      }

      const changed =
        !isScheduled ||
        current.date !== target.date ||
        current.slot !== target.slot ||
        current.span !== target.span;
      if (!changed) return;

      if (REGULAR_SLOT_KEYS.includes(target.slot)) {
        const startRow = REGULAR_SLOT_KEYS.indexOf(target.slot);
        const rows = [];
        for (let i = 0; i < target.span; i++) rows.push(startRow + i);
        evictOverlappingRegularSlotIdeas(tripId, idea.id, target.date, rows);
      }

      scheduleIdea(tripId, idea.id, target);
    });
}

// Cross-day Flight/Transport arrivals: NOT a second real placement
// (see computeAutoSchedule above and product-decisions.md's "Phase 4,
// Step 2" for why - the calendar's grid can't express a bar bending
// across both a day boundary and a slot boundary without a rebuild).
// Instead, a derived, read-only visual echo on the arrival day -
// computed live here from arrivalDate/arrivalTime, never persisted,
// never draggable, never part of collision/eviction/extend-shrink.
// Only shown when arrivalDate differs from departureDate (same-day
// arrivals already get the real spanning bar above) and arrivalTime
// is set (no time means no slot to place it in).
function crossDayArrivalEchoes(itineraryIdeas) {
  return itineraryIdeas
    .filter(
      (i) =>
        (i.activityType === "flight" || i.activityType === "transport") &&
        i.arrivalDate &&
        i.arrivalTime &&
        i.arrivalDate !== i.departureDate
    )
    .map((idea) => {
      const slot = slotForTime(idea.arrivalTime);
      return slot ? { idea, date: idea.arrivalDate, slot } : null;
    })
    .filter(Boolean);
}

/* ---- Lodging and transport gap flags (LUV-29) ---- */
// Two ambient flags on the bottom (Lodging) row, never a dialog:
//   - Red stop sign, "No lodging": a trip night that no Lodging card
//     covers. Must be fixed - the only way to clear it is a Lodging
//     card for that night. Looks ONLY at Lodging cards, never at a
//     multi-day activity above it (a 3-day tour doesn't say where you
//     sleep - product-decisions.md, 2026-09-06).
//   - Amber warning, "Transport": two stays in a row in different
//     regions, with no dated Flight or Transport card between them.
//     Often nothing needs booking (rental car, local train), so it can
//     be marked sorted with a note (saved per trip - see
//     getTransportGapNotes() in storage.js).
// Both are worked out fresh on every render from the cards themselves,
// so they disappear the moment the missing card is added.

// Lodging cards on the calendar, as { idea, checkIn, checkOut } (ISO
// day keys), oldest check-in first. Reads the auto-scheduled placement
// rather than the raw fields, so the flags always agree with the bars
// actually drawn (a stay with a missing or backwards date isn't drawn,
// so it doesn't count either).
function calendarStays(scheduledIdeas) {
  return scheduledIdeas
    .filter((i) => i.scheduled.slot === "lodging")
    .map((idea) => {
      const range = scheduledDateRange(idea.scheduled.date, idea.scheduled.span || 1);
      return { idea, checkIn: range[0], checkOut: range[range.length - 1] };
    })
    .sort((a, b) => (a.checkIn < b.checkIn ? -1 : a.checkIn > b.checkIn ? 1 : a.checkOut < b.checkOut ? -1 : 1));
}

// Do two stays share at least one night? Back-to-back stays (one checks
// out the morning the other checks in) don't: they share a day, not a
// night, and the half-day row already shows them side by side.
function staysShareANight(a, b) {
  return a.checkIn < b.checkOut && b.checkIn < a.checkOut;
}

// Is this stay actually booked, not just chosen? Moving a hotel into
// Decided only means "this is the one"; it may still need
// booking (LUV-52, Luvean's ask). It counts as booked when the card is
// marked Reserved, or when its confirmation details have anything in
// them - typing "Staying with Mia" there works for a stay with nothing
// to book. Reads fields every card already has; nothing new is saved.
function isStayBooked(idea) {
  return (idea.reservationNeeded && idea.reserved) || (idea.confirmationInfo || "").trim() !== "";
}

// What the Lodging row actually draws (LUV-52). Stays that share a
// night are gathered into one group (a chain of overlaps counts as one
// group). Then, per group:
//   - one stay alone: drawn as a normal bar;
//   - exactly ONE of them booked: that one settles the night and is
//     drawn alone. The others aren't drawn - they stay in The
//     Itinerary column on the board, untouched (Luvean: an active
//     reservation just means "this is the hotel I picked");
//   - none booked, or more than one booked (a real double booking):
//     one red "Pick one" box across all of their nights.
// Returns { items, drawnStays }. items, oldest first, are
// { kind: "stay", stay } or { kind: "group", key, stays, checkIn,
// checkOut, bookedCount }. drawnStays are the stays still standing
// (the box's stays included), which is what the "No lodging" and
// transport checks read, so the flags agree with what's drawn.
// Before LUV-52 every stay was drawn, double-booked ones on a second
// line with a red "Pick one" chip each.
function lodgingRowItems(stays) {
  const groups = [];
  stays.forEach((stay) => {
    // Stays arrive sorted by check-in, so a stay can only chain onto
    // the most recent group.
    const last = groups[groups.length - 1];
    if (last && last.some((other) => staysShareANight(other, stay))) last.push(stay);
    else groups.push([stay]);
  });
  const items = [];
  const drawnStays = [];
  groups.forEach((group) => {
    if (group.length === 1) {
      items.push({ kind: "stay", stay: group[0] });
      drawnStays.push(group[0]);
      return;
    }
    const booked = group.filter((s) => isStayBooked(s.idea));
    if (booked.length === 1) {
      items.push({ kind: "stay", stay: booked[0] });
      drawnStays.push(booked[0]);
      return;
    }
    items.push({
      kind: "group",
      key: `group-${group[0].idea.id}`,
      stays: group,
      checkIn: group[0].checkIn,
      checkOut: group.reduce((latest, s) => (s.checkOut > latest ? s.checkOut : latest), group[0].checkOut),
      bookedCount: booked.length
    });
    drawnStays.push(...group);
  });
  return { items, drawnStays };
}

// Runs of nights with no Lodging card, as { start, end } where start
// is the first night with no bed and end is the morning after the last
// one - the same "check-in evening to check-out morning" shape a real
// stay has, so the night track can draw a gap exactly like a stay.
// "The night of Jul 9" belongs to Jul 9; the trip's last day has no
// night (you're heading home), so it's never flagged.
function lodgingGapRuns(trip, stays) {
  const nights = scheduledDateRange(trip.startDate, daysBetweenDates(trip.startDate, trip.endDate));
  // ISO day keys sort as plain strings, so comparisons work directly.
  const covered = (night) => stays.some((s) => s.checkIn <= night && night < s.checkOut);
  const runs = [];
  nights.forEach((night) => {
    if (covered(night)) return;
    const last = runs[runs.length - 1];
    if (last && last.end === night) {
      last.end = scheduledDateRange(night, 2)[1];
    } else {
      runs.push({ start: night, end: scheduledDateRange(night, 2)[1] });
    }
  });
  return runs;
}

// Hotels still being debated live in Considering, not on the calendar
// (Luvean's call, 2026-11-15: she'll have several per region, and the
// calendar should stay a picture of the actual trip). Only dated ones
// count - a Lodging card with no check-in/check-out can't be matched to
// a night. Each night with no bed then says how many are waiting.
function planLodgingOptions(tripId) {
  return getIdeas(tripId).filter(
    (i) => i.activityType === "lodging" && columnKeyForIdea(i) === "plan" &&
      i.checkInDate && i.checkOutDate && i.checkInDate < i.checkOutDate
  );
}

// Lodging cards in Considering WITHOUT a usable date range (LUV-51). They
// can't be matched to a night by date, but they can by region: if the
// Location row says you'll be in Fort William that night and a Fort
// William hotel is waiting in Considering, it counts as an option. A
// region spelled differently just isn't counted - the sign falls back
// to "No lodging", which is what it said before.
function planUndatedLodgingOptions(tripId) {
  return getIdeas(tripId).filter(
    (i) => i.activityType === "lodging" && columnKeyForIdea(i) === "plan" &&
      !(i.checkInDate && i.checkOutDate && i.checkInDate < i.checkOutDate)
  );
}

// Amber transport warnings, one per pair of back-to-back stays whose
// regions differ (ignoring capitals and stray spaces). A stay with no
// region can't be compared, so it never triggers one. Cleared by any
// Flight or Transport card in Decided whose departure date falls
// between the first stay's check-out and the next one's check-in,
// inclusive. Undated cards don't count: the warning means "this isn't
// actually sorted yet".
function transportGaps(stays, itineraryIdeas, notes) {
  const regionKey = (idea) => (idea.region || "").trim().toLowerCase();
  const travel = itineraryIdeas.filter(
    (i) => (i.activityType === "flight" || i.activityType === "transport") && i.departureDate
  );
  const gaps = [];
  for (let n = 1; n < stays.length; n++) {
    const from = stays[n - 1];
    const to = stays[n];
    // Two stays on the same night are alternatives to pick between, not
    // a trip from one to the other - the red "Pick one" covers that.
    if (staysShareANight(from, to)) continue;
    if (!regionKey(from.idea) || !regionKey(to.idea)) continue;
    if (regionKey(from.idea) === regionKey(to.idea)) continue;
    const windowStart = from.checkOut < to.checkIn ? from.checkOut : to.checkIn;
    const windowEnd = from.checkOut < to.checkIn ? to.checkIn : from.checkOut;
    if (travel.some((t) => t.departureDate >= windowStart && t.departureDate <= windowEnd)) continue;
    const key = `${from.idea.id}__${to.idea.id}`;
    gaps.push({
      key,
      // The day you travel, where the warning sits on the Location
      // row: the day you arrive at the next stay.
      day: to.checkIn,
      fromRegion: from.idea.region.trim(),
      toRegion: to.idea.region.trim(),
      toIdeaId: to.idea.id,
      sortedNote: notes[key] ? (notes[key].note || "") : null
    });
  }
  return gaps;
}

function itineraryTabHtml(trip) {
  if (!trip.startDate || !trip.endDate) {
    // LUV-50: a trip created without dates used to be stuck here, with
    // no way to add them. The button opens the same Edit trip sheet.
    return `
      ${hasPlanningRow() ? planningToolbarHtml(trip) : ""}
      <div class="empty-state-action">
        ${emptyStateHtml("Add a start and end date to this trip before building its calendar.")}
        <button class="primary" type="button" onclick="openEditTripPanel()">Add dates</button>
      </div>`;
  }

  // Corrects any Flight/Transport/Lodging card's placement against its
  // own confirmed fields before anything below reads it - see
  // syncAutoScheduledIdeas() above for why this runs here rather than
  // at each individual edit path. scheduleIdea()/unscheduleIdea() do
  // their own separate loadState()/saveState() round trip, so
  // itineraryIdeas has to be (re)fetched AFTER this call to see
  // whatever it just corrected - re-using the pre-sync array here
  // would silently render stale placements for a render or two.
  syncAutoScheduledIdeas(trip.id, getIdeas(trip.id).filter((i) => columnKeyForIdea(i) === "itinerary"));

  const itineraryIdeas = getIdeas(trip.id).filter((i) => columnKeyForIdea(i) === "itinerary");
  // A card placed on days that are no longer in the trip (the dates got
  // shorter - LUV-50) keeps its placement but is drawn in the sidebar's
  // "Outside the trip dates" group instead of on the calendar. Before
  // this, such a card was in neither place and simply vanished.
  const placedIdeas = itineraryIdeas.filter((i) => i.scheduled && i.scheduled.date);
  const scheduledIdeas = placedIdeas.filter((i) => !isPlacedOutsideTrip(i, trip.startDate, trip.endDate));
  const outsideIdeas = placedIdeas.filter((i) => isPlacedOutsideTrip(i, trip.startDate, trip.endDate));
  const unscheduledIdeas = itineraryIdeas.filter((i) => !(i.scheduled && i.scheduled.date));

  const weeks = calendarWeeksForTrip(trip.startDate, trip.endDate);

  // Gap flags (LUV-29) - worked out once here, then each week draws
  // whatever part of them falls inside it.
  const { items: lodgingItems, drawnStays: stays } = lodgingRowItems(calendarStays(scheduledIdeas));
  const dayLocations = getDayLocations(trip.id);
  const gaps = {
    lodgingItems,
    lodgingRuns: lodgingGapRuns(trip, stays),
    planLodging: planLodgingOptions(trip.id),
    planUndatedLodging: planUndatedLodgingOptions(trip.id),
    dayLocations,
    transport: transportGaps(stays, itineraryIdeas, getTransportGapNotes(trip.id))
  };

  // The Location row (LUV-51): the per-day plan, drawn as one bar per
  // run of days in a row with the same place.
  const locations = { byDay: dayLocations, runs: locationRuns(trip, dayLocations) };

  // The click-to-edit popover is rendered as a sibling of the grid,
  // not nested inside whichever cell its card sits in - a grid cell
  // clips overflow, so a popover nested inside one would get cut off
  // rather than floating freely. Its position on screen is computed
  // separately, in JS, after this HTML lands in the DOM (see
  // positionCalendarPopover(), called from renderTabContent()).
  const openTransportGap = openTransportGapKey
    ? gaps.transport.find((g) => g.key === openTransportGapKey)
    : null;

  // A red sign's details popup (LUV-52): either a night with no bed
  // ("gap-<first night>") or a "Pick one" box of stays sharing a night
  // ("group-<first stay's id>"). Worked out fresh, so if the sign has
  // gone (Dave booked a hotel meanwhile) there's simply nothing to show.
  const openGapRun = openFlagKey && openFlagKey.startsWith("gap-")
    ? gaps.lodgingRuns.find((run) => `gap-${run.start}` === openFlagKey)
    : null;
  const openStayGroup = openFlagKey && openFlagKey.startsWith("group-")
    ? gaps.lodgingItems.find((item) => item.kind === "group" && item.key === openFlagKey)
    : null;

  const popovers = `
      ${openTransportGap ? transportGapPopoverHtml(trip, openTransportGap) : ""}
      ${openGapRun ? lodgingGapPopoverHtml(trip, openGapRun, gaps) : ""}
      ${openStayGroup ? stayGroupPopoverHtml(trip, openStayGroup) : ""}
      <datalist id="location-suggestions">
        ${locationSuggestions(trip.id, dayLocations).map((name) => `<option value="${escapeHtml(name)}"></option>`).join("")}
      </datalist>`;

  // On a phone during the trip, Today instead of the calendar (LUV-10).
  if (showTodayView(trip)) {
    return todayViewHtml(trip, { scheduledIdeas, unscheduledIdeas, itineraryIdeas, stays: calendarStays(scheduledIdeas) });
  }

  // At phone width, one day at a time (LUV-55).
  if (isPhoneCalendar()) {
    return phoneDayHtml(trip, { scheduledIdeas, outsideIdeas, unscheduledIdeas, itineraryIdeas, gaps, dayLocations, popovers });
  }

  // Building blocks hold unplaced cards from every stage (LUV-100),
  // narrowed by the stage button and the filters, and grouped by region
  // in the order you visit (LUV-95). Placing an Ideas or Considering card
  // moves it to Decided (calendarDrop).
  const blockIdeas = unplacedIdeas(trip.id);
  const blocksHtml = blockIdeas.length
    ? buildingBlockGroupsHtml(trip, blockIdeas, dayLocations)
    : emptyStateHtml(activeIdeaFilterCount() || ideaFilters.stages.length ? "No cards here match what you've picked." : "Nothing waiting to be scheduled.");

  return `
    ${planningToolbarHtml(trip)}
    <div class="calendar-layout">
      <div class="calendar-sidebar">
        <h2>Building blocks</h2>
        <div class="muted small">Cards without a day yet. Drag one onto the calendar; a card from Ideas or Considering moves to Decided. Drag a placed card back here to take it off.</div>
        ${blocksHtml}
        ${outsideIdeas.length ? `
          <div class="sidebar-outside-head">Outside the trip dates</div>
          <div class="muted small">Still saved on their day. Drag one onto the calendar, or change the trip's dates.</div>
          ${outsideIdeas.map(calendarOutsideCardHtml).join("")}` : ""}
      </div>
      <div class="calendar-main">
        ${calendarWeekTabsHtml(weeks, trip, gaps)}
        <div class="calendar-grid-wrap">
          ${weeks.map((week, w) => calendarWeekBlockHtml(week, trip, scheduledIdeas, itineraryIdeas, gaps, locations, w)).join("")}
        </div>
      </div>
      ${popovers}
    </div>
  `;
}


// Cards with no day yet, from every stage, as the filters leave them.
function unplacedIdeas(tripId) {
  return applyIdeaFilters(getIdeas(tripId).filter((i) => !(i.scheduled && i.scheduled.date)));
}

function handleCloseCalendarPopover() {
  openCalendarPopoverIdeaId = null;
  openCalendarPopoverAnchorKey = null;
  openTransportGapKey = null;
  openFlagKey = null;
  renderTabContent(getActiveTrip());
}

// Positions the (already-rendered) popover relative to its anchor
// card - always starts below the anchor, then clamps so it never
// flows off the right edge or above the top of the viewport.
//
// Uses pure viewport-relative coordinates throughout, matching
// .cal-edit-popover's `position: fixed` (fixed positions relative to
// the viewport, not the document) - getBoundingClientRect() already
// gives viewport-relative numbers that account for any scrolling
// (including .screen's own internal overflow-y: auto scroll), so no
// scrollX/scrollY offset gets added on top of that. The confirmed
// calendar-mockup.html popover added window.scrollX/scrollY because
// IT used position: absolute (document-relative) - copying that math
// verbatim while using position: fixed here was a real bug (caught
// 2026-09-12 during Step 1 testing): the two positioning models don't
// mix, and the mismatch could push the popover off-screen depending
// on scroll position. Called from renderTabContent().
function positionCalendarPopover() {
  const pop = document.getElementById("cal-edit-popover");
  if (!pop) return;
  const anchor = document.querySelector(`[data-popover-anchor="${openCalendarPopoverAnchorKey}"]`);
  // No anchor means whatever it was attached to is gone (e.g. Dave
  // added the Transport card that cleared a warning) - close quietly.
  if (!anchor) { openCalendarPopoverIdeaId = null; openCalendarPopoverAnchorKey = null; openTransportGapKey = null; openFlagKey = null; return; }

  const r = anchor.getBoundingClientRect();
  let top = r.bottom + 8;
  let left = r.left;
  pop.style.top = top + "px";
  pop.style.left = left + "px";

  requestAnimationFrame(() => {
    const pr = pop.getBoundingClientRect();
    if (pr.right > window.innerWidth - 12) {
      left = window.innerWidth - pr.width - 12;
    }
    if (left < 12) left = 12;

    const minTop = 8;
    const fitsAbove = (r.top - pr.height - 8) >= 8;
    if (pr.bottom > window.innerHeight - 12 && fitsAbove) {
      top = r.top - pr.height - 8;
    }
    // Neither "stay below" nor "flip above" necessarily fits when the
    // popover is tall (e.g. Lodging's 4 fields) and the anchor sits
    // near the top of a short window - the check above only handles
    // the flip-above case, so a too-tall popover with nowhere to flip
    // to was previously left exactly where it started, running past
    // the bottom of the viewport with no way to scroll it into view
    // (position:fixed doesn't respond to page scroll). This clamps the
    // bottom edge to stay on-screen as a second pass - down to minTop,
    // at which point .cal-edit-popover's own max-height + overflow-y:
    // auto (added earlier) takes over for anything still too tall to
    // fully fit, so the rest becomes reachable by scrolling INSIDE the
    // popover instead.
    if (top + pr.height > window.innerHeight - 12) {
      top = Math.max(minTop, window.innerHeight - 12 - pr.height);
    }
    if (top < minTop) top = minTop;

    pop.style.top = top + "px";
    pop.style.left = left + "px";
  });
}

/* ---- The phone calendar: one day at a time (LUV-55) ---- */
// At phone width (640px and under, the width the app already uses for
// phone layouts), seven columns can't fit, so the Itinerary tab shows
// one day: a day strip, the day's place, All day, the parts of the day
// stacked down the screen, and tonight's stay at the bottom. Building
// blocks live in a bar you tap, and you place a card by tapping where
// it goes, because a drag fights scrolling on a phone. Moving and
// resizing happen in the side panel, which is already full screen on
// a phone. Confirmed with Luvean 2026-12-13 (mockup/phone-calendar-
// mockup.html). Nothing about how trips are saved changes: it's the
// same data, drawn a day at a time.
const PHONE_CALENDAR_QUERY = window.matchMedia("(max-width: 640px)");
function isPhoneCalendar() {
  return PHONE_CALENDAR_QUERY.matches;
}
// Turning a phone sideways (or resizing a window) across 640px swaps
// between the week calendar and the day view.
PHONE_CALENDAR_QUERY.addEventListener("change", () => {
  phonePlacingId = null;
  phoneSheet = null;
  todaySheet = null;
  if (currentScreen === "trip" && currentTab === "itinerary") renderTabContent(getActiveTrip());
});

// Which day the phone shows. Kept while the app is open, so coming back
// to the tab returns to the day you were on (Luvean's call); a fresh
// visit starts on Day 1. Cleared when another trip opens.
let phoneDay = null;
// The card being placed (the banner is showing), and the Building
// blocks sheet: null, or { slot } when it was opened from an empty
// spot ("+ Add"), so a tapped card goes straight there.
let phonePlacingId = null;
let phoneSheet = null;

function phoneDayKey(trip) {
  if (!phoneDay || phoneDay < trip.startDate || phoneDay > trip.endDate) phoneDay = trip.startDate;
  return phoneDay;
}

function phoneDayHtml(trip, cal) {
  const day = phoneDayKey(trip);
  const days = scheduledDateRange(trip.startDate, daysBetweenDates(trip.startDate, trip.endDate) + 1);
  const index = days.indexOf(day);
  // Looked up in every stage: Building blocks offer Ideas and Considering
  // cards too.
  const placing = phonePlacingId && getIdeas(trip.id).find((i) => i.id === phonePlacingId && !(i.scheduled && i.scheduled.date && !isPlacedOutsideTrip(i, trip.startDate, trip.endDate)));
  if (phonePlacingId && !placing) phonePlacingId = null; // placed or removed meanwhile
  const placingStay = placing && placing.activityType === "lodging";
  const noBed = (night) => cal.gaps.lodgingRuns.some((run) => run.start <= night && night < run.end);

  const strip = days.map((d) => `
    <button type="button" class="pd-day${d === day ? " on" : ""}" onclick="phoneGoToDay('${d}')"
            aria-label="${escapeHtml(parseLocalDate(d).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }))}${d < trip.endDate && noBed(d) ? ", no lodging" : ""}">
      ${parseLocalDate(d).toLocaleDateString(undefined, { weekday: "short" })}<b>${parseLocalDate(d).getDate()}</b>
      ${d < trip.endDate && noBed(d) ? `<span class="dot" aria-hidden="true"></span>` : ""}
    </button>`).join("");

  // Where you'll be. On a day the place changes, where you wake up and
  // where you sleep both show, with any transport warning beside them.
  const here = cal.dayLocations[day];
  const prevDay = index > 0 ? days[index - 1] : null;
  const prev = prevDay ? cal.dayLocations[prevDay] : null;
  const pill = (name, d) => name
    ? `<button type="button" class="pd-pill" onclick="openPlacePanel(event, '${d}', false)">${boardIconSvg("i-pin")}${escapeHtml(name)}</button>`
    : `<button type="button" class="pd-pill add" onclick="openPlacePanel(event, '${d}', true)">+ Place</button>`;
  const changes = here && prev && locationKey(prev) !== locationKey(here);
  const warnings = cal.gaps.transport.filter((g) => g.day === day).map((g) => transportChipHtml(trip, g)).join("");
  const placeLine = `${changes ? `${pill(prev, prevDay)}<span class="pd-arrow" aria-hidden="true">→</span>` : ""}${pill(here, day)}${warnings}`;

  // All day: every All day bar covering this day.
  const allDay = cal.scheduledIdeas.filter((i) => i.scheduled.slot === "allday" &&
    placedDayKeys(i).includes(day));
  const allDayHtml = allDay.length
    ? allDay.map((i) => {
        const span = i.scheduled.span || 1;
        const n = daysBetweenDates(i.scheduled.date, day) + 1;
        return phoneCardHtml(i, span > 1 ? `Day ${n} of ${span}` : "All day", "allday", placing);
      }).join("")
    : phoneSlotHtml("allday", "+ Add an all-day plan", placing);

  // The parts of the day: one grid row each. Cards in exactly the same
  // spot share a cell (they stack), and a card lasting more than one
  // part of the day spans those rows, like on the laptop.
  const slotLabel = (key) => (CALENDAR_SLOTS.find((s) => s.key === key) || {}).label || "";
  const groups = {};
  cal.scheduledIdeas
    .filter((i) => i.scheduled.date === day && REGULAR_SLOT_KEYS.includes(i.scheduled.slot))
    .forEach((i) => {
      const key = `${i.scheduled.slot}|${i.scheduled.span || 1}`;
      (groups[key] = groups[key] || []).push(i);
    });
  const covered = new Set();
  const cells = REGULAR_SLOT_KEYS.map((key, r) => `<div class="pd-label" style="grid-row:${r + 1}; grid-column:1;">${slotLabel(key)}</div>`);
  Object.keys(groups).forEach((key) => {
    const [slot, spanStr] = key.split("|");
    const r = REGULAR_SLOT_KEYS.indexOf(slot);
    const span = Math.min(parseInt(spanStr, 10), REGULAR_SLOT_KEYS.length - r);
    for (let x = r; x < r + span; x++) covered.add(x);
    const range = span > 1 ? `${slotLabel(slot)} – ${slotLabel(REGULAR_SLOT_KEYS[r + span - 1])}` : "";
    cells.push(`
      <div class="pd-cell" style="grid-row:${r + 1} / span ${span}; grid-column:2;">
        ${groups[key].map((i) => {
          const time = placedCardTimeLabel(i);
          return phoneCardHtml(i, [time ? formatTimeShort(time) : "", range].filter(Boolean).join(" · "), span > 1 ? "span" : "", placing, slot);
        }).join("")}
      </div>`);
  });
  // Arrivals of flights and transport that left on an earlier day:
  // shown in their part of the day, read-only, like the laptop's echo.
  crossDayArrivalEchoes(cal.itineraryIdeas).filter((e) => e.date === day).forEach((e) => {
    const r = REGULAR_SLOT_KEYS.indexOf(e.slot);
    if (r === -1 || covered.has(r)) return;
    covered.add(r);
    cells.push(`
      <div class="pd-cell" style="grid-row:${r + 1}; grid-column:2;">
        <button type="button" class="pd-card" onclick="openCalendarCard(event, '${e.idea.id}')">
          ${categoryTileHtml(e.idea.activityType)}
          <span class="pd-text"><span class="t">Arrives: ${escapeHtml(e.idea.title)}</span><span class="s">${escapeHtml(formatTimeShort(e.idea.arrivalTime))}</span></span>
        </button>
      </div>`);
  });
  REGULAR_SLOT_KEYS.forEach((key, r) => {
    if (!covered.has(r)) cells.push(`<div class="pd-cell" style="grid-row:${r + 1}; grid-column:2;">${phoneSlotHtml(key, "+ Add", placing)}</div>`);
  });

  // Tonight. The last day of the trip has no night.
  let night;
  if (day === trip.endDate) {
    night = `<div class="pd-lastday">Last day of the trip: no night here.</div>`;
  } else {
    const item = cal.gaps.lodgingItems.find((it) => {
      const [inDay, outDay] = it.kind === "group" ? [it.checkIn, it.checkOut] : [it.stay.checkIn, it.stay.checkOut];
      return inDay <= day && day < outDay;
    });
    const gap = cal.gaps.lodgingRuns.find((run) => run.start <= day && day < run.end);
    if (item && item.kind === "stay") {
      const s = item.stay;
      const nights = daysBetweenDates(s.checkIn, s.checkOut);
      const n = daysBetweenDates(s.checkIn, day) + 1;
      const booked = isStayBooked(s.idea);
      night = `
        <button type="button" class="pd-night${openIdeaId === s.idea.id ? " is-open" : ""}${isFadedByFilters(s.idea) ? " is-filtered-out" : ""}" onclick="${placing ? "" : `openCalendarCard(event, '${s.idea.id}')`}">
          ${categoryTileHtml("lodging")}
          <span class="pd-text"><span class="t">${escapeHtml(s.idea.title)}</span><span class="s">Night ${n} of ${nights} · out ${shortDateLabel(s.checkOut)}</span></span>
          ${booked ? "" : `<span class="not-booked-tag">Not booked</span>`}
        </button>`;
    } else if (item) {
      const anchor = `${item.key}-phone`;
      night = `
        <button type="button" class="pd-night pick" data-popover-anchor="${anchor}" onclick="handleOpenFlag(event, '${item.key}', '${anchor}')">
          ${flagIconHtml("i-stop")}
          <span class="pd-text"><span class="t">Pick one</span><span class="s">${item.stays.length} stays ${item.bookedCount > 1 ? "booked" : "chosen"} for this night</span></span>
        </button>`;
    } else if (gap) {
      const options = lodgingGapOptions(gap, cal.gaps);
      const anchor = `gap-${gap.start}-phone`;
      const action = placingStay
        ? `handlePhonePlaceStay('${day}')`
        : placing ? "" : `handleOpenFlag(event, 'gap-${gap.start}', '${anchor}')`;
      night = `
        <button type="button" class="pd-night none${placingStay ? " can" : ""}" data-popover-anchor="${anchor}" onclick="${action}">
          ${flagIconHtml("i-stop")}
          <span class="pd-text"><span class="t">${options.length ? "Pick one" : "No lodging tonight"}</span>
            <span class="s">${placingStay ? `Tap to stay at ${escapeHtml(placing.title)} tonight` : options.length ? `${options.length} ${options.length === 1 ? "option" : "options"} in Considering` : "Tap for options"}</span></span>
        </button>`;
    } else {
      night = "";
    }
  }

  const waiting = cal.unscheduledIdeas.length + cal.outsideIdeas.length;
  return `
    <div class="pd-view">
      <div class="pd-stripbar">
        <div class="pd-strip" role="tablist" aria-label="Days">${strip}</div>
        ${placing ? "" : phoneBlocksChipHtml(waiting)}
        ${!placing && isTripInProgress(trip) ? `<button type="button" class="od-switch" onclick="setPhonePlanMode(false)" aria-label="Back to Today">${boardIconSvg("i-sun")}Today</button>` : ""}
      </div>
      ${placing ? `
        <div class="pd-placing" role="status">
          ${categoryTileHtml(placing.activityType)}
          <span>Tap where <b>${escapeHtml(placing.title)}</b> goes</span>
          <button type="button" onclick="cancelPhonePlacing()">Cancel</button>
        </div>` : ""}
      <div class="pd-head">
        <div>
          <h2>Day ${index + 1}</h2>
          <div class="sub">${parseLocalDate(day).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</div>
        </div>
        <div class="step">
          <button type="button" aria-label="Previous day" ${index > 0 ? `onclick="phoneGoToDay('${days[index - 1]}')"` : "disabled"}>‹</button>
          <button type="button" aria-label="Next day" ${index < days.length - 1 ? `onclick="phoneGoToDay('${days[index + 1]}')"` : "disabled"}>›</button>
        </div>
      </div>
      <div class="pd-place">${placeLine}</div>
      <div class="${allDay.length ? "pd-fullday" : ""}">
        <div class="pd-sec">All day</div>
        <div class="pd-cell">${allDayHtml}</div>
        <div class="pd-sec">Through the day</div>
        <div class="pd-grid">${cells.join("")}</div>
      </div>
      ${night ? `<div class="pd-sec">Tonight</div>${night}` : ""}
    </div>
    ${phoneSheet ? phoneBlocksSheetHtml(trip, day, cal) : ""}
    ${cal.popovers}
  `;
}

// Building blocks on the phone (LUV-79): a chip at the end of the day
// strip instead of a bar floating over the bottom of the day, which hid
// part of it. It's set apart from the day pills on purpose (a divider,
// a purple tint, an icon) so it doesn't read as one more day. The badge
// only appears when something is waiting; with nothing waiting the chip
// goes quiet but stays, so the sheet is always one tap away.
function phoneBlocksChipHtml(waiting) {
  return `
    <span class="pd-divider" aria-hidden="true"></span>
    <button type="button" class="pd-blocks-chip${waiting ? "" : " is-empty"}" onclick="openPhoneBlocks(null)"
            aria-label="Building blocks, ${waiting ? `${waiting} waiting` : "none waiting"}">
      ${boardIconSvg("i-blocks")}Blocks${waiting ? `<span class="n">${waiting}</span>` : ""}
    </button>`;
}

// One card on the phone day. While another card is being placed, a
// card in a part of the day lights up as a spot too (placing there
// follows the usual overlap rules); otherwise a tap opens its panel.
function phoneCardHtml(idea, sub, cls, placing, slot) {
  const canTake = placing && placing.activityType !== "lodging" && slot && !isLockedOnCalendar(idea);
  const action = canTake ? `handlePhonePlace('${slot}')` : placing ? "" : `openCalendarCard(event, '${idea.id}')`;
  const locked = isLockedOnCalendar(idea);
  const removable = !placing && canRemoveFromCalendar(idea);
  // The x sits beside the card's button, not inside it: a button can't
  // hold another button.
  return `
    <div class="pd-card-wrap${removable ? " has-x" : ""}${isFadedByFilters(idea) ? " is-filtered-out" : ""}">
    <button type="button" class="pd-card ${cls || ""}${canTake ? " can-over" : ""}${openIdeaId === idea.id ? " is-open" : ""}"
            data-popover-anchor="${idea.id}" onclick="${action}"
            title="${escapeHtml(idea.title)}${locked ? " · placed by its booked dates" : ""}">
      ${categoryTileHtml(idea.activityType)}
      <span class="pd-text"><span class="t">${escapeHtml(idea.title)}</span>${sub ? `<span class="s">${escapeHtml(sub)}</span>` : ""}</span>
      ${locked ? boardIconSvg("i-pin", "pd-lock") : ""}
    </button>
    ${removable ? `<button type="button" class="pd-x" aria-label="Remove ${escapeHtml(idea.title)} from this day" onclick="removeFromCalendar(event, '${idea.id}')">${boardIconSvg("i-x")}</button>` : ""}
    </div>`;
}

// An empty part of the day: "+ Add" opens Building blocks for this
// spot, or, while placing, "Place here".
function phoneSlotHtml(slot, text, placing) {
  if (placing && placing.activityType === "lodging") return `<div class="pd-slot is-off">${text}</div>`;
  return `<button type="button" class="pd-slot${placing ? " can" : ""}" onclick="${placing ? `handlePhonePlace('${slot}')` : `openPhoneBlocks('${slot}')`}">${placing ? "Place here" : text}</button>`;
}

// Every unplaced card, from every stage, like on a computer (LUV-112):
// grouped by region, starting with where you are on this day.
function phoneBlocksSheetHtml(trip, day, cal) {
  const slot = phoneSheet.slot;
  const slotLabel = slot === "allday" ? "All day" : (CALENDAR_SLOTS.find((s) => s.key === slot) || {}).label;
  const when = `${parseLocalDate(day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · ${slotLabel}`;
  // From an empty spot, only cards that can go in a part of the day.
  const fits = (i) => !slot || !AUTO_SCHEDULE_TYPES.includes(i.activityType);
  const sub = (i) => i.activityType === "lodging" ? " · Goes on a night"
    : AUTO_SCHEDULE_TYPES.includes(i.activityType) ? " · Placed by its departure date" : "";
  const row = (i, extra) => `
    <div class="pd-row">
      <button type="button" class="pd-card" onclick="handlePhoneSheetCard('${i.id}')">
        ${categoryTileHtml(i.activityType)}
        <span class="pd-text"><span class="t">${escapeHtml(i.title)}</span><span class="s">${extra ? escapeHtml(extra) : `${stageDotHtml(columnKeyForIdea(i))}${KANBAN_COLUMN_LABELS[columnKeyForIdea(i)]}${sub(i)}`}</span></span>
      </button>
      ${slot ? "" : `<button type="button" class="pd-details" onclick="handlePhoneDetails(event, '${i.id}')">Details</button>`}
    </div>`;
  const pool = getIdeas(trip.id).filter((i) => !(i.scheduled && i.scheduled.date) && fits(i));
  const hereKey = locationKey(cal.dayLocations[day] || "");
  const groups = groupIdeasByRegion(applyIdeaFilters(pool), cal.dayLocations);
  groups.sort((a, b) => (b.key === hereKey && !!hereKey) - (a.key === hereKey && !!hereKey));
  const outside = cal.outsideIdeas.filter(fits);
  const picked = activeIdeaFilterCount() || ideaFilters.stages.length;
  const still = sheetStillClass("blocks");
  return `
    <div class="pd-sheet-back${still}" data-swipe-scrim onclick="swipeCloseFrom(this)"></div>
    <div class="pd-sheet blocks-sheet${still}" role="dialog" aria-label="Building blocks" data-swipe-close="closePhoneBlocks">
      <div class="pd-grab" aria-hidden="true"></div>
      <h3>${slot ? `Add to ${escapeHtml(when)}` : "Building blocks"}</h3>
      <p class="pd-hint">${slot ? "Tap a card to put it here." : "Tap a card, then tap where it goes."} A card from Ideas or Considering moves to Decided.</p>
      ${stageButtonHtml(pool, "sheet")}
      ${groups.map((group) => `<div class="pd-group">${escapeHtml(group.name)}${hereKey && group.key === hereKey ? " · where you are this day" : ""}</div>${group.ideas.map((i) => row(i)).join("")}`).join("")
        || `<p class="pd-hint">${picked && pool.length ? "No cards here match what you've picked." : "Nothing waiting to be placed."}</p>`}
      ${outside.length ? `<div class="pd-group">Outside the trip dates</div>${outside.map((i) => row(i, `Saved on ${outsidePlacementLabel(i).replace("&middot;", "·")}`)).join("")}` : ""}
    </div>`;
}

// The strip and the page stay where they are (Luvean's ask, LUV-10):
// see keepDayInPlace().
function phoneGoToDay(day) {
  keepDayInPlace(() => { phoneDay = day; });
}

function closeOpenCalendarPopovers() {
  openCalendarPopoverIdeaId = null;
  openCalendarPopoverAnchorKey = null;
  openTransportGapKey = null;
  openFlagKey = null;
}

/* ---- Today: the Itinerary tab on a phone during the trip (LUV-10) ---- */
// From the trip's first day through its last, a phone opens the
// Itinerary tab on Today instead of the planning calendar: what's up
// next, the rest of the day as a timeline, tonight's bed and a peek at
// tomorrow. Designed in round 2 (Product Decisions Log, "Round 2 ·
// On-trip phone view") and confirmed with the real styles in
// mockup/today-view-mockup.html on 2026-12-14.
//
// It's a different drawing of the same cards: nothing new is saved.
// Times come from fields cards already have (a Flight or Transport's
// departure time, an activity's reservation time), and a card with no
// time sits at the start of its part of the day (SLOT_START_MINS).
//
// The laptop keeps the week calendar during the trip (Luvean's call):
// Today is for the phone in your hand.

// Where a card with no exact time sits in the day, for ordering, "Up
// next" and fading. The same cutoffs slotForTime() uses the other way.
const SLOT_START_MINS = { morning: 9 * 60, midday: 12 * 60, afternoon: 15 * 60, evening: 19 * 60 };

// The day Today shows (today, unless you tap another), whether the
// "Earlier today" fold is open, and which sheet is up: null, or
// { kind: "item" | "stay" | "add" | "nostay", id, slot }.
let todayDay = null;
let todayEarlierOpen = false;
let todaySheet = null;
// Plan chip: during the trip, switch the phone to the planning calendar
// (it shows a Today chip to come back). Kept while the app is open.
let phonePlanMode = false;

function localTodayKey() {
  return isoDateKey(new Date());
}

function isTripInProgress(trip) {
  const today = localTodayKey();
  return !!(trip.startDate && trip.endDate && trip.startDate <= today && today <= trip.endDate);
}

function showTodayView(trip) {
  return isPhoneCalendar() && isTripInProgress(trip) && !phonePlanMode;
}

function minsOf(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function clockLabel(mins) {
  const h = Math.floor(mins / 60), m = mins % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
}

// A card's exact time on the day it's placed, if it has one.
function todayTimeOf(idea) {
  if ((idea.activityType === "flight" || idea.activityType === "transport") && idea.departureTime) return idea.departureTime;
  return idea.reservationTime || "";
}

// Everything Today draws for one day, as plain entries:
// { idea?, stay?, kind, title, mins, label, place, locked }.
function todayEntries(day, cal) {
  const allDay = cal.scheduledIdeas
    .filter((i) => i.scheduled.slot === "allday" && scheduledDateRange(i.scheduled.date, i.scheduled.span || 1).includes(day))
    .map((idea) => {
      const span = idea.scheduled.span || 1;
      const n = daysBetweenDates(idea.scheduled.date, day) + 1;
      return { kind: "item", idea, title: idea.title, sub: span > 1 ? `Day ${n} of ${span}` : "All day" };
    });

  const timed = cal.scheduledIdeas
    .filter((i) => i.scheduled.date === day && REGULAR_SLOT_KEYS.includes(i.scheduled.slot))
    .map((idea) => {
      const exact = minsOf(todayTimeOf(idea));
      return {
        kind: "item", idea, title: idea.title, locked: isLockedOnCalendar(idea),
        mins: exact != null ? exact : SLOT_START_MINS[idea.scheduled.slot],
        label: exact != null ? clockLabel(exact) : (CALENDAR_SLOTS.find((s) => s.key === idea.scheduled.slot) || {}).label,
        place: (idea.location && idea.location.placeName) || ""
      };
    });

  // A flight or ferry that lands on a later day shows its arrival there,
  // like the calendar's arrival echo. Read-only: it moves with its card.
  crossDayArrivalEchoes(cal.itineraryIdeas)
    .filter((e) => e.date === day)
    .forEach((e) => {
      const mins = minsOf(e.idea.arrivalTime);
      timed.push({ kind: "item", idea: e.idea, title: `Arrive: ${e.idea.title}`, locked: true, mins, label: clockLabel(mins), place: e.idea.to || "" });
    });

  // The morning you leave a stay: a Check out entry at its time. Worked
  // out from the stay's dates, so nothing extra is saved (Luvean's ask:
  // Tonight only gives the check-in time on the first night).
  cal.stays.filter((s) => s.checkOut === day).forEach((s) => {
    const exact = minsOf(s.idea.checkOutTime);
    timed.push({
      kind: "stay", stay: s, title: `Check out: ${s.idea.title}`, checkout: true,
      mins: exact != null ? exact : SLOT_START_MINS.morning,
      label: exact != null ? clockLabel(exact) : "Morning",
      place: (s.idea.location && s.idea.location.placeName) || ""
    });
  });

  timed.sort((a, b) => a.mins - b.mins);
  return { allDay, timed };
}

// Google Maps directions to a card's place: its pin when it has one,
// otherwise the address as typed. Google Maps rather than Apple Maps
// was Luvean's call (round 2); it can also keep offline maps.
function directionsUrl(idea) {
  const loc = idea.location || {};
  const dest = loc.lat != null && loc.lng != null ? `${loc.lat},${loc.lng}` : (loc.placeName || "");
  return dest ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}` : "";
}

// Confirmation details are free text. The first line is treated as the
// code (shown large and on the Up next chip); the rest is the note.
function confirmationParts(idea) {
  const lines = (idea.confirmationInfo || "").split("\n").map((l) => l.trim()).filter(Boolean);
  return { code: lines[0] || "", note: lines.slice(1).join(" · ") };
}

function todayItemHtml(e, state) {
  const cls = [state ? `is-${state}` : "", e.checkout ? "is-checkout" : ""].filter(Boolean).join(" ");
  const open = e.kind === "stay" ? `openTodaySheet('stay', '${e.stay.idea.id}')` : `openTodaySheet('item', '${e.idea.id}')`;
  const type = e.kind === "stay" ? "lodging" : e.idea.activityType;
  return `
    <button type="button" class="od-item ${cls}" onclick="${open}">
      <span class="tm">${escapeHtml(e.label)}</span><span class="dot" aria-hidden="true"></span>
      <span class="box">${categoryTileHtml(type)}
        <span class="pd-text"><span class="t">${escapeHtml(e.title)}</span>${e.place ? `<span class="s">${escapeHtml(e.place)}</span>` : ""}</span>
        ${e.locked ? boardIconSvg("i-pin", "lock") : ""}</span>
    </button>`;
}

function todayViewHtml(trip, cal) {
  const today = localTodayKey();
  if (!todayDay || todayDay < trip.startDate || todayDay > trip.endDate) todayDay = today;
  const day = todayDay;
  const isToday = day === today;
  const days = scheduledDateRange(trip.startDate, daysBetweenDates(trip.startDate, trip.endDate) + 1);
  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();

  const strip = days.map((d) => `
    <button type="button" class="pd-day${d === day ? " on" : ""}${d === today ? " today" : ""}${d < today ? " past" : ""}" onclick="todayGoToDay('${d}')"
            aria-label="${escapeHtml(parseLocalDate(d).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }))}${d === today ? ", today" : ""}">
      ${parseLocalDate(d).toLocaleDateString(undefined, { weekday: "short" })}<b>${parseLocalDate(d).getDate()}</b>
    </button>`).join("");

  const { allDay, timed } = todayEntries(day, cal);
  const allDayBand = allDay.length ? `
    <div class="pd-sec">All day</div>
    <div class="od-allday">${allDay.map((e) => `
      <button type="button" class="od-ad" onclick="openTodaySheet('item', '${e.idea.id}')">${categoryTileHtml(e.idea.activityType)}
        <span class="pd-text"><span class="t">${escapeHtml(e.title)}</span><span class="s">${escapeHtml(e.sub)}</span></span></button>`).join("")}
    </div>` : "";

  let top = "", timeline = "";
  if (isToday) {
    const next = timed.find((e) => e.mins > nowMins);
    const earlier = timed.filter((e) => e.mins <= nowMins);
    const later = timed.filter((e) => e !== next && e.mins > nowMins);
    if (next) {
      const idea = next.kind === "stay" ? next.stay.idea : next.idea;
      const wait = next.mins - nowMins;
      const url = directionsUrl(idea);
      const code = confirmationParts(idea).code;
      top = `
        <div class="od-next" role="button" tabindex="0" onclick="${next.kind === "stay" ? `openTodaySheet('stay', '${idea.id}')` : `openTodaySheet('item', '${idea.id}')`}">
          <div class="k">Up next</div>
          <div class="row">${categoryTileHtml(next.kind === "stay" ? "lodging" : idea.activityType)}
            <div class="pd-text"><span class="t">${escapeHtml(next.title)}</span>${next.place ? `<span class="s">${escapeHtml(next.place)}</span>` : ""}</div>
            <div class="when"><b>${escapeHtml(next.label)}</b><span>in ${wait >= 60 ? `${Math.floor(wait / 60)} h ${wait % 60} min` : `${wait} min`}</span></div>
          </div>
          ${url || code ? `<div class="acts">
            ${url ? `<a href="${url}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${boardIconSvg("i-nav")}Directions</a>` : ""}
            ${code ? `<button type="button" class="code" onclick="event.stopPropagation(); copyConfirmation('${idea.id}')">${boardIconSvg("i-copy")}${escapeHtml(code.length > 18 ? code.slice(0, 17) + "…" : code)}</button>` : ""}
          </div>` : ""}
        </div>`;
    }
    if (earlier.length) {
      timeline += `<button type="button" class="od-earlier${todayEarlierOpen ? " open" : ""}" onclick="toggleTodayEarlier()" aria-expanded="${todayEarlierOpen}">${boardIconSvg("i-chevron")}Earlier today · ${earlier.length}</button>`;
      if (todayEarlierOpen) timeline += `<div class="od-line">${earlier.map((e) => todayItemHtml(e, "past")).join("")}</div>`;
    }
    timeline += `${allDayBand}<div class="pd-sec">Rest of today</div>
      <div class="od-line">${later.map((e) => todayItemHtml(e)).join("") || `<div class="od-empty">Nothing else planned today.</div>`}</div>`;
  } else {
    const past = day < today;
    timeline = `${allDayBand}${allDay.length ? `<div class="pd-sec">Through the day</div>` : ""}
      <div class="od-line">${timed.map((e) => todayItemHtml(e, past ? "past" : "")).join("") || `<div class="od-empty">Nothing planned this day yet.</div>`}</div>`;
  }

  // Tonight: check-in time on the first night only, then which night
  // it is, and on the last night that you check out tomorrow.
  let night = "";
  if (day < trip.endDate) {
    const stay = cal.stays.find((s) => s.checkIn <= day && day < s.checkOut);
    if (stay) {
      const nights = daysBetweenDates(stay.checkIn, stay.checkOut);
      const n = daysBetweenDates(stay.checkIn, day) + 1;
      const inMins = minsOf(stay.idea.checkInTime), outMins = minsOf(stay.idea.checkOutTime);
      const line = n === 1
        ? `${inMins != null ? `Check in from ${clockLabel(inMins)}` : "Check in today"}${nights > 1 ? ` · ${nights} nights` : ""}`
        : `Night ${n} of ${nights}${n === nights ? ` · check out tomorrow${outMins != null ? ` by ${clockLabel(outMins)}` : ""}` : ""}`;
      night = `
        <button type="button" class="pd-night" onclick="openTodaySheet('stay', '${stay.idea.id}')">
          ${categoryTileHtml("lodging")}
          <span class="pd-text"><span class="t">${escapeHtml(stay.idea.title)}</span><span class="s">${escapeHtml(line)}</span></span>
          ${isStayBooked(stay.idea) ? "" : `<span class="not-booked-tag">Not booked</span>`}
        </button>`;
    } else {
      night = `
        <button type="button" class="pd-night none" onclick="openTodaySheet('nostay')">
          ${flagIconHtml("i-stop")}
          <span class="pd-text"><span class="t">No lodging tonight</span><span class="s">Tap to add a stay</span></span>
        </button>`;
    }
  }

  // Tomorrow: its first plan, and how many more.
  let peek = "";
  if (day < trip.endDate) {
    const next = addDays(day, 1);
    const list = todayEntries(next, cal).timed;
    const nextLabel = parseLocalDate(next).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    peek = `
      <div class="pd-sec">${isToday ? "Tomorrow" : escapeHtml(nextLabel)}</div>
      <button type="button" class="od-peek" onclick="todayGoToDay('${next}')">
        ${list.length
          ? `${categoryTileHtml(list[0].kind === "stay" ? "lodging" : list[0].idea.activityType)}
             <span class="pd-text"><span class="t">${escapeHtml(list[0].title)}</span><span class="s">${escapeHtml(list[0].label)}${list.length > 1 ? ` · + ${list.length - 1} more` : ""}</span></span>`
          : `<span class="pd-text"><span class="t">Nothing planned yet</span><span class="s">${escapeHtml(nextLabel)}</span></span>`}
        ${boardIconSvg("i-chevron", "go")}
      </button>`;
  }

  return `
    <div class="pd-view od-view">
      <div class="pd-stripbar">
        <div class="pd-strip" role="tablist" aria-label="Days">${strip}</div>
        <span class="pd-divider" aria-hidden="true"></span>
        <button type="button" class="od-switch" onclick="setPhonePlanMode(true)" aria-label="Switch to the planning calendar">${boardIconSvg("i-cal")}Plan</button>
      </div>
      <div class="od-title">
        <h2>${isToday ? "Today" : escapeHtml(parseLocalDate(day).toLocaleDateString(undefined, { weekday: "long" }))}</h2>
        <span class="sub">${escapeHtml(parseLocalDate(day).toLocaleDateString(undefined, { month: "long", day: "numeric" }))} · Day ${days.indexOf(day) + 1}</span>
      </div>
      ${top}
      ${timeline}
      ${night ? `<div class="pd-sec">Tonight</div>${night}` : ""}
      ${peek}
    </div>
    ${todaySheet ? todaySheetHtml(trip, cal) : ""}
  `;
}

function todaySheetHtml(trip, cal) {
  const s = todaySheet;
  let body = "";
  if (s.kind === "item" || s.kind === "stay") {
    const idea = cal.itineraryIdeas.find((i) => i.id === s.id);
    if (!idea) { todaySheet = null; return ""; }
    const url = directionsUrl(idea);
    const { code, note } = confirmationParts(idea);
    const place = (idea.location && idea.location.placeName) || "";
    let sub, extra = "";
    if (s.kind === "stay") {
      const stay = cal.stays.find((x) => x.idea.id === idea.id);
      const inMins = minsOf(idea.checkInTime), outMins = minsOf(idea.checkOutTime);
      sub = stay
        ? `Check in ${shortDateLabel(stay.checkIn)}${inMins != null ? ` from ${clockLabel(inMins)}` : ""} · out ${shortDateLabel(stay.checkOut)}${outMins != null ? ` by ${clockLabel(outMins)}` : ""}`
        : "";
      extra = `<button type="button" class="od-link" onclick="todayOpenCard('${idea.id}')">Change nights or details in its card</button>`;
    } else {
      const slot = idea.scheduled.slot;
      const exact = minsOf(todayTimeOf(idea));
      sub = `${shortDateLabel(idea.scheduled.date)} · ${exact != null ? clockLabel(exact) : (CALENDAR_SLOTS.find((x) => x.key === slot) || {}).label || ""}`;
      if (isLockedOnCalendar(idea)) {
        extra = `<p class="pd-hint od-locked">${boardIconSvg("i-pin")}Placed by its departure date and time. <button type="button" class="od-link" onclick="todayOpenCard('${idea.id}')">Change them in its card</button></p>`;
      } else {
        const days = scheduledDateRange(trip.startDate, daysBetweenDates(trip.startDate, trip.endDate) + 1);
        extra = `
          <div class="od-change"><h4>Change plans</h4>
            <div class="od-chips">${CALENDAR_PANEL_SLOTS.map((k) => `<button type="button" class="${k === slot ? "on" : ""}" onclick="todayChangeSlot('${idea.id}', '${k}')">${(CALENDAR_SLOTS.find((x) => x.key === k) || {}).label}</button>`).join("")}</div>
            ${slot === "allday" ? "" : `<label class="od-field">Time<input type="time" value="${escapeHtml(idea.reservationTime || "")}" onchange="todayChangeTime('${idea.id}', this.value)"></label>`}
            <label class="od-field">Day<select onchange="todayChangeDay('${idea.id}', this.value)">${days.map((d) => `<option value="${d}" ${d === idea.scheduled.date ? "selected" : ""}>${escapeHtml(parseLocalDate(d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))}</option>`).join("")}</select></label>
          </div>
          <button type="button" class="od-remove" onclick="todayRemove('${idea.id}')">Remove from day</button>`;
      }
    }
    body = `
      <div class="od-sheet-head">${categoryTileHtml(idea.activityType)}<div><h3>${escapeHtml(idea.title)}</h3>${sub ? `<div class="s">${escapeHtml(sub)}</div>` : ""}</div></div>
      ${place ? `<p class="pd-hint od-place">${escapeHtml(place)}</p>` : ""}
      <div class="od-btns">
        ${url ? `<a class="main" href="${url}" target="_blank" rel="noopener">${boardIconSvg("i-nav")}Directions</a>` : `<button type="button" class="main" disabled>${boardIconSvg("i-nav")}No address yet</button>`}
        <button type="button" onclick="copyConfirmation('${idea.id}')" ${code ? "" : "disabled"}>${boardIconSvg("i-copy")}Copy</button>
      </div>
      ${code ? `<div class="od-code"><div class="k">Confirmation</div><div class="v">${escapeHtml(code)}</div>${note ? `<div class="n">${escapeHtml(note)}</div>` : ""}</div>` : ""}
      ${extra}`;
  } else if (s.kind === "add") {
    const day = todayDay;
    const waiting = cal.unscheduledIdeas.filter((i) => !AUTO_SCHEDULE_TYPES.includes(i.activityType));
    body = `
      <h3>Add to ${day === localTodayKey() ? "today" : escapeHtml(shortDateLabel(day))}</h3>
      <form class="od-quick" onsubmit="event.preventDefault(); todayQuickAdd()">
        <input id="today-quick-title" placeholder="What are you adding?" autocomplete="off" maxlength="25" oninput="this.form.querySelector('button').disabled = !this.value.trim()">
        <button type="submit" disabled>Add</button>
      </form>
      <div class="od-chips od-quick-slots">${REGULAR_SLOT_KEYS.map((k) => `<button type="button" class="${k === s.slot ? "on" : ""}" onclick="todayPickSlot(this, '${k}')">${(CALENDAR_SLOTS.find((x) => x.key === k) || {}).label}</button>`).join("")}</div>
      <div class="pd-group">Or one that isn't on a day yet</div>
      ${waiting.map((i) => `
        <div class="pd-row"><button type="button" class="pd-card" onclick="todayPlaceWaiting('${i.id}')">${categoryTileHtml(i.activityType)}
          <span class="pd-text"><span class="t">${escapeHtml(i.title)}</span>${i.location && i.location.placeName ? `<span class="s">${escapeHtml(i.location.placeName)}</span>` : ""}</span></button></div>`).join("")
        || `<p class="pd-hint">Nothing waiting in Building blocks.</p>`}`;
  } else if (s.kind === "nostay") {
    body = `
      <h3>No lodging: night of ${escapeHtml(shortDateLabel(todayDay))}</h3>
      <p class="pd-hint">Nothing booked for this night.</p>
      <div class="od-btns"><button type="button" class="main" onclick="todayAddStay()">${boardIconSvg("i-plus")}Add a stay</button></div>`;
  }
  // Only slide in when it first opens, not on every redraw while it's up
  // (changing the time of day redraws the sheet in place).
  const settled = s.shown ? " no-enter" : "";
  s.shown = true;
  return `
    <div class="pd-sheet-back${settled}" data-swipe-scrim onclick="swipeCloseFrom(this)"></div>
    <div class="pd-sheet${settled}" role="dialog" aria-label="Details" data-swipe-close="closeTodaySheet"><div class="pd-grab" aria-hidden="true"></div>${body}</div>`;
}

/* Today: what each tap does */

function todayGoToDay(day) {
  todaySheet = null;
  keepDayInPlace(() => { todayDay = day; });
}

function setPhonePlanMode(on) {
  phonePlanMode = on;
  todaySheet = null;
  phoneSheet = null;
  phonePlacingId = null;
  // Each view opens on the day the other was showing.
  if (on && todayDay) phoneDay = todayDay;
  if (!on && phoneDay) todayDay = phoneDay;
  renderTabContent(getActiveTrip());
}

function toggleTodayEarlier() {
  todayEarlierOpen = !todayEarlierOpen;
  renderTabContent(getActiveTrip());
}

function openTodaySheet(kind, id) {
  if (kind === "add") {
    // "+" starts on the part of the day you're in now (Morning on any
    // other day), the same cutoffs the calendar uses.
    const now = new Date();
    const slot = todayDay === localTodayKey() ? slotForTime(`${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`) : "morning";
    todaySheet = { kind, slot };
  } else {
    todaySheet = { kind, id };
  }
  renderTabContent(getActiveTrip());
}

function closeTodaySheet() {
  todaySheet = null;
  renderTabContent(getActiveTrip());
}

function todayOpenCard(ideaId) {
  todaySheet = null;
  openCalendarCard(null, ideaId);
}

function copyConfirmation(ideaId) {
  const idea = getIdeas(getActiveTrip().id).find((i) => i.id === ideaId);
  if (!idea || !idea.confirmationInfo) return;
  const done = () => showToast("Confirmation details copied.");
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(idea.confirmationInfo).then(done, () => showToast("Couldn't copy. Long-press the text instead."));
  else showToast("Couldn't copy. Long-press the text instead.");
}

function todayChangeSlot(ideaId, slot) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === ideaId);
  if (!idea || idea.scheduled.slot === slot) return;
  placeIdeaOnCalendar(trip.id, ideaId, idea.scheduled.date, slot);
  // An exact time from another part of the day would contradict the
  // new one, so it's cleared; All day has no time at all.
  const t = minsOf(idea.reservationTime);
  if (t != null && (slot === "allday" || slotForTime(idea.reservationTime) !== slot)) updateIdea(trip.id, ideaId, { reservationTime: "" });
  renderTabContent(trip);
}

function todayChangeTime(ideaId, value) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === ideaId);
  if (!idea) return;
  updateIdea(trip.id, ideaId, { reservationTime: value });
  // A time in another part of the day moves the card there too.
  const slot = slotForTime(value);
  if (slot && slot !== idea.scheduled.slot) placeIdeaOnCalendar(trip.id, ideaId, idea.scheduled.date, slot);
  renderTabContent(trip);
}

function todayChangeDay(ideaId, day) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === ideaId);
  if (!idea || idea.scheduled.date === day) return;
  todaySheet = null;
  placeIdeaOnCalendar(trip.id, ideaId, day, idea.scheduled.slot);
  renderTabContent(trip);
  showToast(`${idea.title} moved to ${shortDateLabel(day)}.`);
}

function todayRemove(ideaId) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === ideaId);
  if (!idea) return;
  const was = { ...idea.scheduled };
  todaySheet = null;
  unscheduleIdea(trip.id, ideaId);
  renderTabContent(trip);
  showToast(`${idea.title} is back in Building blocks.`, {
    label: "Undo",
    run: () => { scheduleIdea(trip.id, ideaId, was); renderTabContent(getActiveTrip()); }
  });
}

// Time-of-day chips in the add sheet switch in place, so the title
// you've typed isn't lost to a redraw.
function todayPickSlot(btn, slot) {
  if (todaySheet) todaySheet.slot = slot;
  btn.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === btn));
}

// "+" with a typed title: a new card straight into Decided on
// this day (confirmed in round 2, interaction 8). It's an "Other" card
// with just a title; the rest can be filled in later from its card.
function todayQuickAdd() {
  const trip = getActiveTrip();
  const input = document.getElementById("today-quick-title");
  const title = input ? input.value.trim() : "";
  if (!title || !todaySheet) return;
  const slot = todaySheet.slot || "morning";
  const idea = addIdea(trip.id, { title, activityType: "other", selected: true });
  // addIdea always starts a card outside Decided (see storage.js);
  // this one is going straight onto the day, so it moves in here.
  updateIdea(trip.id, idea.id, { finalized: true });
  placeIdeaOnCalendar(trip.id, idea.id, todayDay, slot);
  todaySheet = null;
  renderTabContent(trip);
  showToast(`Added ${title} to ${(CALENDAR_SLOTS.find((x) => x.key === slot) || {}).label}.`, {
    label: "Undo",
    run: () => { deleteIdea(trip.id, idea.id); renderTabContent(getActiveTrip()); }
  });
}

function todayPlaceWaiting(ideaId) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === ideaId);
  if (!idea || !todaySheet) return;
  const slot = todaySheet.slot || "morning";
  todaySheet = null;
  placeIdeaOnCalendar(trip.id, ideaId, todayDay, slot);
  renderTabContent(trip);
  showToast(`${idea.title} added to ${(CALENDAR_SLOTS.find((x) => x.key === slot) || {}).label}.`, {
    label: "Undo",
    run: () => { unscheduleIdea(trip.id, ideaId); renderTabContent(getActiveTrip()); }
  });
}

function todayAddStay() {
  const trip = getActiveTrip();
  todaySheet = null;
  handleAddLodgingCardForGap(trip.id, todayDay, addDays(todayDay, 1));
}

// The countdown on Up next and the fading of past plans follow the
// clock: Today redraws itself once a minute while it's on screen and
// nothing is open on top of it.
setInterval(() => {
  if (document.visibilityState !== "visible" || currentScreen !== "trip" || currentTab !== "itinerary") return;
  if (todaySheet || openIdeaId || openPlaceDay) return;
  const trip = getActiveTrip();
  if (trip && showTodayView(trip)) renderTabContent(trip);
}, 60 * 1000);

/* ---- Switching days without the page jumping (LUV-10) ---- */
// Tapping a day in the strip (Today or the phone calendar) changes the
// day below and nothing else moves: the strip keeps its sideways scroll
// and stays pinned, and the page only scrolls if you'd scrolled past the
// top of the old day (then the new day starts right under the strip).
let phoneStripX = null;
function keepDayInPlace(change) {
  const bar = document.querySelector(".pd-stripbar");
  const strip = bar && bar.querySelector(".pd-strip");
  if (strip) phoneStripX = strip.scrollLeft;
  const view = document.querySelector(".pd-view");
  let y = window.scrollY;
  if (bar && view) {
    const firstBelow = bar.nextElementSibling;
    const dayTop = firstBelow ? firstBelow.getBoundingClientRect().top + window.scrollY - bar.offsetHeight - 8 : 0;
    y = Math.min(window.scrollY, Math.max(0, dayTop));
  }
  change();
  closeOpenCalendarPopovers();
  renderTabContent(getActiveTrip());
  window.scrollTo(0, y);
}

// Runs after every redraw of the Itinerary tab on a phone: puts the
// strip back where it was, and only scrolls it if the chosen day is off
// screen (the first time, or after jumping from Tomorrow's peek).
function restorePhoneStrip() {
  const strip = document.querySelector(".pd-stripbar .pd-strip");
  if (!strip) { phoneStripX = null; return; }
  const first = phoneStripX == null;
  if (!first) strip.scrollLeft = phoneStripX;
  const on = strip.querySelector(".pd-day.on");
  if (on) {
    const left = on.offsetLeft - strip.offsetLeft, right = left + on.offsetWidth;
    if (left < strip.scrollLeft || right > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: left - (strip.clientWidth - on.offsetWidth) / 2, behavior: first ? "auto" : "smooth" });
    }
  }
  strip.onscroll = () => { phoneStripX = strip.scrollLeft; };
  phoneStripX = strip.scrollLeft;
}

/* ---- Swipe down to close (LUV-10) ---- */
// Every bottom sheet, and the full-screen card panel on a phone, closes
// by pulling it down (Luvean's ask, 2026-12-14), as well as by tapping
// outside it. Anything that should get this carries
// data-swipe-close="<name of the function that closes it>".
//
// How it feels, since that was the point of the review:
//   - It only starts following the finger after a clear 8px pull down,
//     so taps on buttons inside still work.
//   - It only starts while whatever's under the finger is scrolled to
//     its top, so a long list or panel still scrolls normally.
//   - Past about a quarter of its height, or on a quick flick, it slides
//     away; anything less springs back. The easing is the one iOS uses
//     for its own sheets (no bounce).
//   - While anything is open, the page behind it is frozen, so pulling
//     never drags the day underneath along with it.
function wireSwipeToClose() {
  // Phone width only: on a laptop the panel is a side panel, and a
  // mouse drag shouldn't close it.
  if (!isPhoneCalendar()) { lockPageScroll(false); return; }
  document.querySelectorAll("[data-swipe-close]").forEach((el) => {
    if (el.dataset.swipeWired) return;
    el.dataset.swipeWired = "1";
    let g = null;
    const scrolledAbove = (target) => {
      for (let n = target; n && n !== el.parentElement; n = n.parentElement) if (n.scrollTop > 0) return true;
      return false;
    };
    el.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || e.target.closest("input, select, textarea, [contenteditable]")) return;
      g = { y0: e.clientY, last: e.clientY, t: performance.now(), v: 0, dy: 0, on: false, id: e.pointerId, target: e.target };
    });
    el.addEventListener("pointermove", (e) => {
      if (!g) return;
      const dy = e.clientY - g.y0;
      if (!g.on) {
        if (dy < -8) { g = null; return; }
        if (dy < 8) return;
        if (scrolledAbove(g.target)) { g = null; return; }
        g.on = true; g.y0 = e.clientY;
        try { el.setPointerCapture(g.id); } catch (err) { /* pointer already gone */ }
        el.classList.add("is-dragging");
      }
      const now = performance.now();
      g.v = (e.clientY - g.last) / Math.max(1, now - g.t);
      g.last = e.clientY; g.t = now;
      g.dy = Math.max(0, e.clientY - g.y0);
      const y = g.dy || Math.min(0, e.clientY - g.y0) / 4; // pulling up meets resistance
      el.style.transform = `translate3d(0, ${y}px, 0)`;
      const scrim = swipeScrimFor(el);
      if (scrim) scrim.style.opacity = String(1 - Math.min(1, g.dy / el.offsetHeight));
    });
    el.addEventListener("touchmove", (e) => { if (g && g.on) e.preventDefault(); }, { passive: false });
    const end = () => {
      if (!g) return;
      const was = g; g = null;
      if (!was.on) return;
      el.classList.remove("is-dragging");
      // The click that ends a drag shouldn't press whatever's under it.
      el.dataset.draggedAt = String(Date.now());
      if (was.dy > el.offsetHeight * 0.25 || was.v > 0.5) slideClosed(el);
      else {
        const scrim = swipeScrimFor(el);
        el.classList.add("is-settling"); if (scrim) scrim.classList.add("is-settling");
        el.style.transform = ""; if (scrim) scrim.style.opacity = "";
      }
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("click", (e) => {
      if (Date.now() - Number(el.dataset.draggedAt || 0) < 350) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  });
  lockPageScroll(isPhoneCalendar() && !!document.querySelector("[data-swipe-close]"));
}

function swipeScrimFor(el) {
  const prev = el.previousElementSibling;
  return prev && prev.hasAttribute("data-swipe-scrim") ? prev : null;
}

// Slides a sheet or panel away, then runs its close function.
function slideClosed(el) {
  const scrim = swipeScrimFor(el);
  const close = window[el.dataset.swipeClose];
  el.classList.remove("is-dragging");
  el.classList.add("is-settling");
  if (scrim) { scrim.classList.add("is-settling"); scrim.style.opacity = "0"; }
  el.style.transform = "translate3d(0, 105%, 0)";
  setTimeout(() => { if (typeof close === "function") close(); }, 360);
}

// Tapping outside a sheet slides it away the same way.
function swipeCloseFrom(scrim) {
  const el = scrim.nextElementSibling;
  if (el && el.hasAttribute("data-swipe-close")) slideClosed(el);
}

// iPhone Safari ignores overflow:hidden on the page, so the page is
// pinned with position:fixed at its current scroll while something is
// open, and put back exactly there when it closes.
let lockedPageY = null;
function lockPageScroll(on) {
  const b = document.body;
  if (on && lockedPageY == null) {
    lockedPageY = window.scrollY;
    Object.assign(b.style, { position: "fixed", top: `-${lockedPageY}px`, left: "0", right: "0" });
  } else if (!on && lockedPageY != null) {
    const y = lockedPageY;
    lockedPageY = null;
    Object.assign(b.style, { position: "", top: "", left: "", right: "" });
    window.scrollTo(0, y);
  }
}

function openPhoneBlocks(slot) {
  closeOpenCalendarPopovers();
  phoneSheet = { slot };
  renderTabContent(getActiveTrip());
}

function closePhoneBlocks() {
  phoneSheet = null;
  renderTabContent(getActiveTrip());
}

function handlePhoneDetails(event, ideaId) {
  phoneSheet = null;
  openCalendarCard(event, ideaId);
}

// A card tapped in the Building blocks sheet: straight into the spot
// the sheet was opened from, or start placing it. Flights and timed
// transport place themselves from their own dates, so they open their
// panel instead (same rule as dropping one on the laptop).
function handlePhoneSheetCard(ideaId) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === ideaId);
  if (!idea) return;
  const slot = phoneSheet && phoneSheet.slot;
  phoneSheet = null;
  if (idea.activityType !== "lodging" && AUTO_SCHEDULE_TYPES.includes(idea.activityType)) {
    showToast("Flights and transport go on the calendar from their departure date and time. Add them here.");
    openCalendarCard(null, ideaId);
    return;
  }
  if (slot) {
    phonePlace(trip, idea, slot);
    return;
  }
  phonePlacingId = ideaId;
  renderTabContent(trip);
  window.scrollTo(0, 0);
}

function cancelPhonePlacing() {
  phonePlacingId = null;
  renderTabContent(getActiveTrip());
}

function handlePhonePlace(slot) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === phonePlacingId);
  phonePlacingId = null;
  if (idea) phonePlace(trip, idea, slot);
  else renderTabContent(trip);
}

// Where every Itinerary card sits right now, so a placement can be
// undone exactly: the card itself and anything it bumped back to
// Building blocks (used by phonePlace and calendarDrop).
function placementSnapshot(tripId) {
  return getIdeas(tripId)
    .filter((i) => columnKeyForIdea(i) === "itinerary")
    .map((i) => ({ id: i.id, title: i.title, scheduled: i.scheduled && i.scheduled.date ? { ...i.scheduled } : null }));
}

// Cards in the snapshot that were placed before and aren't now.
function bumpedSince(tripId, before, placedId) {
  const after = getIdeas(tripId);
  return before.filter((b) => b.scheduled && b.id !== placedId && !(after.find((i) => i.id === b.id) || {}).scheduled?.date);
}

// Puts the placed card and everything it bumped back where it was.
function undoPlacement(tripId, before, placedId, bumped) {
  [{ id: placedId, scheduled: (before.find((b) => b.id === placedId) || {}).scheduled }, ...bumped].forEach((b) => {
    if (b.scheduled) scheduleIdea(tripId, b.id, b.scheduled);
    else unscheduleIdea(tripId, b.id);
  });
}

// The All day item covering a day, if any (LUV-101). A card dropped on
// such a day still goes in; the toast just says so, with Undo.
function allDayItemOn(tripId, dayKey, exceptId) {
  return getIdeas(tripId).find((i) => i.id !== exceptId && i.scheduled && i.scheduled.date &&
    i.scheduled.slot === "allday" && placedDayKeys(i).includes(dayKey)) || null;
}

// Places a card on the day shown, by the calendar's usual rules
// (placeIdeaOnCalendar: a partial overlap bumps the other card back to
// Building blocks, an identical spot stacks). The toast says where it
// went, names anything bumped, and offers Undo.
function phonePlace(trip, idea, slot) {
  const day = phoneDayKey(trip);
  // A card from Ideas or Considering moves to Decided as it's placed, the
  // same as dropping one on a computer (calendarDrop).
  const fromStage = columnKeyForIdea(idea);
  const toDecided = fromStage !== "itinerary";
  const backToStage = () => updateIdea(trip.id, idea.id, { selected: fromStage !== "ideas", finalized: false });
  const before = placementSnapshot(trip.id);
  if (toDecided) updateIdea(trip.id, idea.id, { selected: true, finalized: true });
  if (!placeIdeaOnCalendar(trip.id, idea.id, day, slot)) {
    if (toDecided) backToStage();
    showToast("That doesn't fit before the trip ends.");
    renderTabContent(trip);
    return;
  }
  const bumped = bumpedSince(trip.id, before, idea.id);
  const slotLabel = slot === "allday" ? "All day" : (CALENDAR_SLOTS.find((s) => s.key === slot) || {}).label;
  const allDay = slot === "allday" ? null : allDayItemOn(trip.id, day, idea.id);
  const msg = `Placed on ${shortDateLabel(day)} · ${slotLabel}${allDay ? `, an all-day day: ${allDay.title}` : ""}${toDecided ? ", and moved to Decided" : ""}.${bumped.length ? ` ${bumped.map((b) => b.title).join(", ")} went back to Building blocks.` : ""}`;
  renderTabContent(trip);
  showToast(msg, {
    label: "Undo",
    run: () => {
      undoPlacement(trip.id, before, idea.id, bumped);
      if (toDecided) backToStage();
      renderTabContent(getActiveTrip());
    }
  });
}

// A Lodging card placed on a night with no bed: one night, like
// dropping an undated Lodging card on the laptop.
function handlePhonePlaceStay(day) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === phonePlacingId);
  phonePlacingId = null;
  if (!idea) { renderTabContent(trip); return; }
  const checkOut = addDays(day, 1);
  const problem = stayEditProblem(trip, idea.id, day, checkOut);
  if (problem) { showToast(problem); renderTabContent(trip); return; }
  const toDecided = columnKeyForIdea(idea) !== "itinerary";
  if (toDecided) updateIdea(trip.id, idea.id, { selected: true, finalized: true });
  saveStayDates(trip, idea.id, day, checkOut);
  renderTabContent(trip);
  showToast(`${idea.title} is tonight's stay (1 night)${toDecided ? " and moved to Decided" : ""}. Change its nights in its panel.`);
}

/* ---- Week tabs (LUV-22 redesign, step 4a) ---- */
// A sticky strip of tabs, one per week, above the stacked weeks: click
// to jump to a week, the week in view is highlighted, and a red dot
// marks weeks with nights that have nowhere to sleep yet. One of the
// familiar fixes for stacked weeks agreed in round 2. (Holding a
// dragged card over a tab to jump there comes with the new drag in 4b.)
function calendarWeekTabsHtml(weeks, trip, gaps) {
  if (weeks.length < 2) return "";
  const tabs = weeks.map((week, w) => {
    const keys = week.map(isoDateKey);
    const inTripKeys = keys.filter((k) => k >= trip.startDate && k <= trip.endDate);
    const unbooked = gaps.lodgingRuns.some((run) => keys.some((k) => k >= run.start && k < run.end));
    const first = parseLocalDate(inTripKeys[0] || keys[0]);
    const last = parseLocalDate(inTripKeys[inTripKeys.length - 1] || keys[6]);
    const firstLabel = first.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const range = first.getTime() === last.getTime()
      ? firstLabel
      : `${firstLabel} – ${last.toLocaleDateString(undefined, first.getMonth() === last.getMonth() ? { day: "numeric" } : { month: "short", day: "numeric" })}`;
    return `
      <button type="button" class="cal-week-tab${w === calendarActiveWeek ? " is-active" : ""}" data-week-tab="${w}"
              onclick="jumpToCalendarWeek(${w})" title="${unbooked ? "Has nights with no lodging" : ""}">
        <span class="wk">Week ${w + 1}</span><span class="rng">${range}</span>${unbooked ? `<span class="wk-dot" aria-label="Has nights with no lodging"></span>` : ""}
      </button>`;
  }).join("");
  return `<nav class="cal-week-tabs" aria-label="Weeks">${tabs}</nav>`;
}

let calendarActiveWeek = 0;

function jumpToCalendarWeek(w) {
  const block = document.getElementById(`cal-week-${w}`);
  if (!block) return;
  const tabs = document.querySelector(".cal-week-tabs");
  const offset = (tabs ? tabs.getBoundingClientRect().bottom : 0) + 8;
  calendarJumpTarget = w;
  window.scrollTo({ top: window.scrollY + block.getBoundingClientRect().top - offset, behavior: "smooth" });
  setActiveCalendarWeek(w);
}

function setActiveCalendarWeek(w) {
  highlightBlocksForWeek(w);
  if (w === calendarActiveWeek && document.querySelector(".cal-week-tab.is-active")) return;
  calendarActiveWeek = w;
  document.querySelectorAll(".cal-week-tab").forEach((t) => t.classList.toggle("is-active", Number(t.dataset.weekTab) === w));
}

// The highlighted tab is the last week whose top has scrolled up under
// the tabs. While a tab's own jump is still scrolling, the tab you
// clicked stays highlighted.
let calendarJumpTarget = null;
let calendarScrollQueued = false;
function updateActiveCalendarWeek() {
  calendarScrollQueued = false;
  if (currentScreen !== "trip" || currentTab !== "itinerary") return;
  const tabs = document.querySelector(".cal-week-tabs");
  if (!tabs) return;
  const line = tabs.getBoundingClientRect().bottom + 40;
  const blocks = [...document.querySelectorAll(".cal-week-block")];
  let active = 0;
  blocks.forEach((b, i) => { if (b.getBoundingClientRect().top <= line) active = i; });
  // Near the bottom of the page the last week may never reach the line.
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) active = blocks.length - 1;
  if (calendarJumpTarget !== null) {
    if (active !== calendarJumpTarget) return;
    calendarJumpTarget = null;
  }
  setActiveCalendarWeek(active);
}
window.addEventListener("scroll", () => {
  if (!calendarScrollQueued) { calendarScrollQueued = true; requestAnimationFrame(updateActiveCalendarWeek); }
}, { passive: true });
// A wheel or touch scroll by you ends a tab's jump early.
["wheel", "touchstart"].forEach((type) => window.addEventListener(type, () => { calendarJumpTarget = null; }, { passive: true }));

function watchCalendarWeeks() {
  updateActiveCalendarWeek();
}

/* ---- The side panel, calendar version (LUV-22 redesign, step 4a) ---- */
// Clicking a card on the calendar (or in Building blocks) opens the same
// side panel as the Ideas board, with the calendar's own controls on
// top: which day, which part of the day, how long, and Remove from calendar,
// blocks. Confirmed in round 2 (interaction 8). It replaces the small
// popover that used to open under the card.
function openCalendarCard(event, ideaId) {
  if (event) event.stopPropagation();
  openTransportGapKey = null;
  openFlagKey = null;
  openIdeaPanel(ideaId);
}

const CALENDAR_PANEL_SLOTS = ["allday", "morning", "midday", "afternoon", "evening"];

function calendarPanelPlacementHtml(trip, idea) {
  const slotLabel = (key) => (CALENDAR_SLOTS.find((x) => x.key === key) || {}).label || "";
  // Stays have their own controls (step 4b-2). Flights and timed
  // transport sit where their booked date and time say: those move by
  // changing the dates below (confirmed, interaction 6).
  if (idea.activityType === "lodging") return stayPanelHtml(trip, idea);
  if (isLockedOnCalendar(idea)) {
    return `<div class="cal-panel-locked">${boardIconSvg("i-pin")}<span>Placed on the calendar by its departure date and time. Change them below to move it.</span></div>`;
  }
  const placed = !!(idea.scheduled && idea.scheduled.date);
  const days = scheduledDateRange(trip.startDate, daysBetweenDates(trip.startDate, trip.endDate) + 1);
  const dayOptions = days.map((d) => `<option value="${d}" ${placed && idea.scheduled.date === d ? "selected" : ""}>${parseLocalDate(d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</option>`).join("");
  const slot = placed ? idea.scheduled.slot : null;
  const slotButtons = CALENDAR_PANEL_SLOTS.map((k) => `
    <button type="button" class="${k === slot ? "on" : ""}" ${placed ? `onclick="handleCalendarPanelSlot('${k}')"` : "disabled"}>${slotLabel(k)}</button>`).join("");
  let length = "";
  if (placed) {
    const span = idea.scheduled.span || 1;
    const unit = slot === "allday" ? ["day", "days"] : ["part of the day", "parts of the day"];
    const canGrow = slot === "allday" ? canExtendAllDay(idea, parseLocalDate(trip.endDate)) : canExtendSlot(idea);
    length = `
      <div class="pf"><span>Length</span>
        <div class="stepper">
          <button type="button" aria-label="Shorter" ${span > 1 ? `onclick="handleCalendarPanelLength(-1)"` : "disabled"}>&minus;</button>
          <span>${span} ${span === 1 ? unit[0] : unit[1]}</span>
          <button type="button" aria-label="Longer" ${canGrow ? `onclick="handleCalendarPanelLength(1)"` : "disabled"}>+</button>
        </div>
      </div>`;
  }
  return `
    <div class="pf"><span>Day</span>
      <select onchange="handleCalendarPanelDay(this.value)">
        ${placed ? "" : `<option value="" selected disabled>Not on the calendar yet: choose a day</option>`}
        ${dayOptions}
      </select></div>
    <div class="pf"><span>Time of day</span><div class="stage-pick slot-pick">${slotButtons}</div></div>
    ${length}
    ${placed ? `<button type="button" class="panel-secondary" onclick="removeFromCalendar(event, '${idea.id}')">${boardIconSvg("i-x")}Remove from calendar</button>` : ""}`;
}

function calendarPanelHtml(trip, idea) {
  const placed = !!(idea.scheduled && idea.scheduled.date);
  const dayPill = placed
    ? `${parseLocalDate(idea.scheduled.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}${idea.scheduled.slot !== "lodging" ? ` · ${(CALENDAR_SLOTS.find((x) => x.key === idea.scheduled.slot) || {}).label || ""}` : ""}`
    : "In Building blocks";
  const f = (field) => `data-field="${field}" oninput="panelInput(this)" onchange="panelCommit(this)"`;
  return `
    <aside id="idea-panel" class="idea-panel ${panelJustOpened ? "is-entering" : ""}" role="dialog" aria-label="Calendar card details" data-swipe-close="closeIdeaPanel">
      <div class="idea-panel-head">
        ${HOME_WAVES_SVG}
        <div class="idea-panel-row">
          ${categoryTileHtml(idea.activityType, "is-big")}
          <input class="idea-panel-title" type="text" maxlength="25" placeholder="Name this idea" value="${escapeHtml(idea.title)}" ${f("title")} aria-label="Title" />
          <button type="button" class="close-x" aria-label="Close" onclick="closeIdeaPanel()">${boardIconSvg("i-x")}</button>
        </div>
        <div class="idea-panel-pills">
          <span class="pill-sky">${dayPill}</span>
          ${idea.region ? `<span class="pill-sky">${escapeHtml(idea.region)}</span>` : ""}
        </div>
      </div>
      <div class="idea-panel-body">
        <section class="pf-section is-first"><h4>On the calendar</h4>${calendarPanelPlacementHtml(trip, idea)}</section>
        ${panelLogisticsHtml(trip, idea)}
        <section class="pf-section"><h4>Details</h4>
          <label class="pf">Address or meeting point
            <input type="text" placeholder="An address, or paste a Google Maps link" value="${escapeHtml(idea.location.placeName)}" data-field="placeName" onchange="panelCommit(this)" /></label>
          <div class="pf-row">
            <label class="pf">Time <small class="muted">(optional)</small><input type="time" value="${escapeHtml(idea.reservationTime)}" data-field="reservationTime" onchange="panelCommit(this)" /></label>
            <span></span>
          </div>
          <label class="pf">Confirmation details<textarea placeholder="Confirmation #, phone number, pickup instructions…" ${f("confirmationInfo")}>${escapeHtml(idea.confirmationInfo)}</textarea></label>
        </section>
      </div>
      <div class="idea-panel-foot">
        <span class="muted small">Saves as you type</span>
        <button type="button" class="panel-link" onclick="handleOpenIdeaOnBoard('${idea.id}')">Open full idea ${boardIconSvg("i-chevron")}</button>
      </div>
    </aside>`;
}

// Puts a card on a day and part of the day, by the calendar's usual
// rules: a card that partly overlaps a different one bumps that one
// back to Building blocks, while identical spots stack. Switching
// between All day and a time slot resets the length to 1 (confirmed,
// interaction 3). Returns false when it can't fit (a multi-day All day
// bar moved too close to the end of the trip).
function placeIdeaOnCalendar(tripId, ideaId, dayKey, slotKey) {
  const trip = getActiveTrip();
  const idea = getIdeas(tripId).find((i) => i.id === ideaId);
  if (!idea || !trip) return false;
  const wasAllDay = idea.scheduled && idea.scheduled.date && idea.scheduled.slot === "allday";
  let span = 1;
  if (wasAllDay && slotKey === "allday") {
    span = idea.scheduled.span || 1;
    const range = scheduledDateRange(dayKey, span);
    if (range[range.length - 1] > trip.endDate) span = 1;
  }
  if (slotKey === "allday") {
    evictOverlappingAllDayIdeas(tripId, ideaId, scheduledDateRange(dayKey, span));
  } else {
    evictOverlappingRegularSlotIdeas(tripId, ideaId, dayKey, [REGULAR_SLOT_KEYS.indexOf(slotKey)]);
  }
  scheduleIdea(tripId, ideaId, { date: dayKey, slot: slotKey, span });
  return true;
}

function handleCalendarPanelDay(dayKey) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === openIdeaId);
  if (!idea || !dayKey) return;
  const slot = idea.scheduled && idea.scheduled.date ? idea.scheduled.slot : "morning";
  placeIdeaOnCalendar(trip.id, idea.id, dayKey, slot);
  // On the phone's one-day view, follow the card to its new day.
  if (isPhoneCalendar()) phoneDay = dayKey;
  refreshIdeaPanel();
  renderTabContent(trip);
}

function handleCalendarPanelSlot(slotKey) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === openIdeaId);
  if (!idea || !idea.scheduled.date || idea.scheduled.slot === slotKey) return;
  placeIdeaOnCalendar(trip.id, idea.id, idea.scheduled.date, slotKey);
  refreshIdeaPanel();
  renderTabContent(trip);
}

function handleCalendarPanelLength(change) {
  const trip = getActiveTrip();
  if (change > 0) handleExtendScheduled(trip.id, openIdeaId);
  else handleShrinkScheduled(trip.id, openIdeaId);
  refreshIdeaPanel();
}

/* ---- Taking a card off the calendar (LUV-112) ----
   An x on the card itself (always there on a phone, on hover on a
   computer) and the same button in its panel. The card goes back to
   Building blocks and stays in Decided. Undo makes a stray tap harmless,
   so it doesn't ask first.
   Flights, timed transport and stays have no x: their booked dates put
   them on the calendar, so they'd come straight back. */
function canRemoveFromCalendar(idea) {
  return !!(idea.scheduled && idea.scheduled.date) && idea.activityType !== "lodging" && !isLockedOnCalendar(idea);
}

function removeFromCalendar(event, ideaId) {
  if (event) event.stopPropagation();
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === ideaId);
  if (!idea || !canRemoveFromCalendar(idea)) return;
  const was = { ...idea.scheduled };
  unscheduleIdea(trip.id, ideaId);
  if (openIdeaId === ideaId) closeIdeaPanel();
  else renderTabContent(trip);
  const day = parseLocalDate(was.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  showToast(`Removed from ${day}. It's back in Building blocks.`, {
    label: "Undo",
    run: () => {
      scheduleIdea(trip.id, ideaId, was);
      renderTabContent(getActiveTrip());
    }
  });
}

// Building blocks grouped by region (LUV-95): regions in the order the
// Location row visits them, then any other regions A-Z, then cards with
// no region. Each heading carries its region's key, so the region of the
// week you're looking at can be highlighted (setActiveCalendarWeek).
function groupIdeasByRegion(ideas, dayLocations) {
  const order = [];
  const names = new Map();
  Object.keys(dayLocations).sort().forEach((day) => {
    const k = locationKey(dayLocations[day]);
    if (k && !order.includes(k)) { order.push(k); names.set(k, dayLocations[day].trim()); }
  });
  const groups = new Map();
  ideas.forEach((idea) => {
    const k = locationKey(idea.region);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(idea);
    if (k && !names.has(k)) names.set(k, idea.region.trim());
  });
  const keys = [
    ...order.filter((k) => groups.has(k)),
    ...[...groups.keys()].filter((k) => k && !order.includes(k)).sort((a, b) => names.get(a).localeCompare(names.get(b))),
    ...(groups.has("") ? [""] : [])
  ];
  return keys.map((key) => ({ key, name: key ? names.get(key) : "No region", ideas: groups.get(key) }));
}

function buildingBlockGroupsHtml(trip, ideas, dayLocations) {
  return groupIdeasByRegion(ideas, dayLocations).map((group) => `
    <div class="bb-region" data-region="${escapeHtml(group.key)}">${escapeHtml(group.name)}</div>
    ${group.ideas.map(calendarSidebarCardHtml).join("")}`).join("");
}

// Highlights the regions you're in during week `w`.
function highlightBlocksForWeek(w) {
  const trip = getActiveTrip();
  if (!trip || !hasPlanningRow()) return;
  const week = calendarWeeksForTrip(trip.startDate, trip.endDate)[w];
  if (!week) return;
  const locs = getDayLocations(trip.id);
  const here = new Set(week.map((d) => locationKey(locs[isoDateKey(d)])).filter(Boolean));
  document.querySelectorAll(".bb-region[data-region]").forEach((el) => el.classList.toggle("is-here", here.has(el.dataset.region)));
}

function calendarSidebarCardHtml(idea) {
  return `
    <div class="calendar-sidebar-card${openIdeaId === idea.id ? " is-open" : ""}"
         title="${escapeHtml(idea.title)}" tabindex="0" role="button"
         onpointerdown="calPointerDown(event, '${idea.id}')" onkeydown="calCardKey(event, '${idea.id}')">
      ${categoryTileHtml(idea.activityType, "is-small")}
      <div class="row-title">${escapeHtml(idea.title)}</div>
    </div>
  `;
}

/* ---- Cards outside the trip dates (LUV-50) ---- */
// Shrinking a trip's dates never moves or deletes a placed card: it
// keeps its day and slot, so widening the dates again puts it straight
// back. Until then it's listed in the sidebar instead of the calendar.

// Every day a placed card covers: one day for a regular slot, several
// for All Day bars and Lodging stays (span counts days there).
function placedDayKeys(idea) {
  const { date, slot, span } = idea.scheduled;
  if (slot === "allday" || slot === "lodging") return scheduledDateRange(date, span || 1);
  return [date];
}

// True when none of a placed card's days fall inside start..end. A
// card with even one day inside still draws on the calendar, clipped.
// ISO date strings ("2027-07-29") sort the same as the dates they name,
// so plain string comparison is enough here.
function isPlacedOutsideTrip(idea, startDate, endDate) {
  if (!idea.scheduled || !idea.scheduled.date || !startDate || !endDate) return false;
  return !placedDayKeys(idea).some((day) => day >= startDate && day <= endDate);
}

// "Aug 8 · Morning" for a slot card, "Aug 8 - Aug 10" for a multi-day one.
function outsidePlacementLabel(idea) {
  const days = placedDayKeys(idea);
  const short = (key) => parseLocalDate(key).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  if (days.length > 1) return `${short(days[0])} - ${short(days[days.length - 1])}`;
  const slot = CALENDAR_SLOTS.find((s) => s.key === idea.scheduled.slot);
  return `${short(days[0])}${slot ? ` &middot; ${slot.label}` : ""}`;
}

// Flight, Transport and Lodging cards place themselves from their own
// dates (syncAutoScheduledIdeas), so dragging one would just snap back:
// they aren't draggable here, and say what moves them instead.
function calendarOutsideCardHtml(idea) {
  if (AUTO_SCHEDULE_TYPES.includes(idea.activityType)) {
    const from = idea.activityType === "lodging" ? "its check-in date" : "its departure date";
    return `
      <div class="calendar-sidebar-card outside auto">
        <span class="pill pill-activity">${activityTypeIconHtml(idea.activityType)}${escapeHtml(activityTypeLabel(idea.activityType))}</span>
        <div class="row-title">${escapeHtml(idea.title)}</div>
        <div class="outside-date">${outsidePlacementLabel(idea)} &middot; places itself from ${from}</div>
      </div>`;
  }
  return `
    <div class="calendar-sidebar-card outside" tabindex="0" role="button"
         onpointerdown="calPointerDown(event, '${idea.id}')" onkeydown="calCardKey(event, '${idea.id}')">
      <span class="pill pill-activity">${activityTypeIconHtml(idea.activityType)}${escapeHtml(activityTypeLabel(idea.activityType))}</span>
      <div class="row-title">${escapeHtml(idea.title)}</div>
      <div class="outside-date">${outsidePlacementLabel(idea)}</div>
    </div>`;
}

// Returns an array of weeks (Sunday-Saturday) covering the trip's full
// date range, padded at both ends to a full week the same way a real
// month-view calendar does.
function calendarWeeksForTrip(startDate, endDate) {
  const start = parseLocalDate(startDate);
  const end = parseLocalDate(endDate);

  const gridStart = new Date(start);
  gridStart.setDate(gridStart.getDate() - gridStart.getDay());

  const gridEnd = new Date(end);
  gridEnd.setDate(gridEnd.getDate() + (6 - gridEnd.getDay()));

  const weeks = [];
  let cursor = new Date(gridStart);
  while (cursor <= gridEnd) {
    const week = [];
    for (let i = 0; i < 7; i++) {
      week.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}

// "2026-10-12" -> local Date at midnight, without the UTC-shift bug you
// get from `new Date("2026-10-12")` in some timezones.
function parseLocalDate(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function isoDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// Given a scheduled item's start date + how many days it spans, returns
// the array of ISO day keys it covers. Only meaningful for All Day
// items (span there means calendar days) - a regular slot item's span
// means slots-within-one-day, so it never needs this.
function scheduledDateRange(startDateKey, spanDays) {
  const start = parseLocalDate(startDateKey);
  const days = [];
  for (let i = 0; i < spanDays; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    days.push(isoDateKey(d));
  }
  return days;
}

function calendarWeekBlockHtml(week, trip, scheduledIdeas, itineraryIdeas, gaps, locations, weekIndex) {
  const tripStart = parseLocalDate(trip.startDate);
  const tripEnd = parseLocalDate(trip.endDate);
  const inTrip = (date) => date >= tripStart && date <= tripEnd;

  // Every cell below gets an EXPLICIT grid-row/grid-column, not just the
  // placed items further down. This isn't optional styling - as soon as
  // one grid child has an explicit position, CSS reserves that cell
  // first and then auto-places every other (position-less) child around
  // it, which silently shifts the whole rest of the grid sideways. That
  // caused a real bug: dropping one card onto the calendar pushed every
  // cell after it in the document by one column. Explicit positions for
  // every cell removes the auto-placement step entirely, so nothing can
  // shift regardless of how many placed items get layered in.
  const headerCells = week
    .map((date, i) => `
      <div class="cal-day-header${inTrip(date) ? "" : " outside-trip"}" style="grid-row:1; grid-column:${2 + i};">
        ${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
        <span class="dow">${date.toLocaleDateString(undefined, { weekday: "short" })}</span>
      </div>`)
    .join("");

  // Backdrop cells only, one per (slot, day) - these are the real drop
  // targets. Placed items are no longer nested inside them; see
  // calendarPlacedItemsHtml below for why.
  const backdropRows = CALENDAR_SLOTS
    .map((slot) => {
      const row = CALENDAR_SLOT_ROWS[slot.key];
      const cells = week
        .map((date, i) => {
          const col = 2 + i;
          if (!inTrip(date)) return `<div class="cal-cell outside-trip" style="grid-row:${row}; grid-column:${col};"></div>`;
          const dayKey = isoDateKey(date);
          // The drag finds where it is by these data-day/data-slot
          // attributes (calendarTargetAt()); Lodging cells don't take
          // drops until stays become editable (step 4b-2).
          return `<div class="cal-cell" data-slot="${slot.key}" data-day="${dayKey}" style="grid-row:${row}; grid-column:${col};"></div>`;
        })
        .join("");
      return `<div class="cal-row-label" style="grid-row:${row}; grid-column:1;">${slot.label}</div>${cells}`;
    })
    .join("");

  const weekDayKeys = week.map(isoDateKey);
  const placedHtml = calendarPlacedItemsHtml(scheduledIdeas, weekDayKeys, trip, itineraryIdeas)
    + calendarNightTrackHtml(weekDayKeys, trip, gaps);

  return `
    <div class="cal-week-block" id="cal-week-${weekIndex}" data-week="${weekIndex}">
      <div class="cal-grid">
        <div class="cal-corner" style="grid-row:1; grid-column:1;"></div>
        ${headerCells}
        ${calendarLocationRowHtml(week, trip, inTrip, locations, gaps)}
        ${backdropRows}
        ${placedHtml}
      </div>
    </div>
  `;
}

/* ---- Location row (LUV-51; place panel LUV-22 step 4b-3) ---- */
// A row right under the dates for planning which region you'll be in
// each day, before any lodging is booked: Luvean's ask, so she can map
// out the trip's overall flow first and book lodging to match. Saved
// as one place name per date (getDayLocations() in storage.js); days in
// a row with the same place are drawn as one bar.
//
// Since step 4b-3, places are edited in the side panel, not with
// buttons on the bar: click a bar to rename it, change its first or
// last day, add or remove a day, or clear it. Places don't drag
// (Luvean's call in round 2): a day can only have one place, so a drag
// would quietly overwrite whatever it landed on, and the panel can say
// what's being taken first.

// Place names are typed freely, so "Glasgow" and " glasgow" have to
// count as the same place wherever two are compared.
function locationKey(name) {
  return (name || "").trim().toLowerCase();
}

// Runs of trip days in a row with the same place, as { name, days }
// in date order, over the whole trip (so a run keeps going across a
// week boundary, like an All Day bar). Days outside the trip's dates
// are skipped: their saved place stays, it just isn't shown.
function locationRuns(trip, dayLocations) {
  const days = scheduledDateRange(trip.startDate, daysBetweenDates(trip.startDate, trip.endDate) + 1);
  const runs = [];
  days.forEach((day, i) => {
    const name = dayLocations[day];
    if (!name) return;
    const last = runs[runs.length - 1];
    if (last && last.days[last.days.length - 1] === days[i - 1] && locationKey(last.name) === locationKey(name)) {
      last.days.push(day);
    } else {
      runs.push({ name, days: [day] });
    }
  });
  return runs;
}

// What the name field suggests: every region already on this trip's
// cards plus every place already planned, one per spelling-ignoring-
// case. When the same place is spelled two ways ("Fort William" on
// one card, "fort william" on another), the spelling used most wins,
// and on a tie a card's spelling beats a planned day's.
function locationSuggestions(tripId, dayLocations) {
  const spellings = new Map(); // key -> Map(spelling -> times used)
  [...getIdeas(tripId).map((i) => i.region), ...Object.values(dayLocations)].forEach((name) => {
    const k = locationKey(name);
    if (!k) return;
    if (!spellings.has(k)) spellings.set(k, new Map());
    const counts = spellings.get(k);
    counts.set(name.trim(), (counts.get(name.trim()) || 0) + 1);
  });
  return [...spellings.values()]
    .map((counts) => [...counts.entries()].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0])
    .sort((a, b) => a.localeCompare(b));
}

// Typing "glasgow" saves "Glasgow" when that spelling is already in
// use, so one place doesn't end up spelled two ways - which matters
// because the "Pick one" sign matches Plan hotels to days by name.
function snapLocationSpelling(tripId, typed) {
  const match = locationSuggestions(tripId, getDayLocations(tripId)).find((s) => locationKey(s) === locationKey(typed));
  return match || typed.trim();
}

// The days the open place panel covers right now, so the row can mark
// them: a saved place's bar gets the "open" ring, and a new place not
// saved yet outlines its empty cells.
function openPlaceRange(trip) {
  if (!openPlaceDay) return null;
  if (placeDraft) return { from: placeDraft.from, to: placeDraft.to, isNew: true };
  const run = locationRunAt(trip, openPlaceDay);
  return run ? { from: run.days[0], to: run.days[run.days.length - 1], isNew: false } : null;
}

function calendarLocationRowHtml(week, trip, inTrip, locations, gaps) {
  const weekDayKeys = week.map(isoDateKey);
  const parts = [`<div class="cal-row-label" style="grid-row:${LOCATION_ROW}; grid-column:1;">Location</div>`];
  const open = openPlaceRange(trip);

  // A cell for each day with no place yet. Days that have a place get a
  // bar instead, below. Clicking an empty cell opens the place panel
  // for a new place starting that day.
  week.forEach((date, i) => {
    const col = 2 + i;
    const day = weekDayKeys[i];
    const pos = `grid-row:${LOCATION_ROW}; grid-column:${col};`;
    if (!inTrip(date)) {
      parts.push(`<div class="cal-cell outside-trip cal-location-outside" style="${pos}"></div>`);
      return;
    }
    if (locations.byDay[day]) return;
    const drafting = open && open.isNew && day >= open.from && day <= open.to;
    parts.push(`
      <button type="button" class="cal-cell cal-location-cell${drafting ? " is-drafting" : ""}" style="${pos}"
              title="Plan where you'll be on ${shortDateLabel(day)}"
              onclick="openPlacePanel(event, '${day}', true)">
        <span class="loc-add">+ Place</span>
      </button>`);
  });

  // The transport warnings (LUV-29) whose travel day falls in this
  // week. Each sits in a notch on this row at the middle of that day,
  // where one place hands over to the next (round 2): on the stay it
  // used to cover the stay's name.
  const weekFirst = weekDayKeys[0];
  const warnings = gaps.transport.filter((g) => weekDayKeys.includes(g.day) && g.day >= trip.startDate && g.day <= trip.endDate);
  const warningDays = new Set(warnings.map((g) => g.day));

  // One bar per run, clipped to this week, drawn on a half-day track
  // so it lines up with the Lodging row below (Luvean's call after
  // testing v1: whole-day bars sat half a day off from their stays).
  // Same idea as calendarNightTrackHtml(): one child of the week's
  // grid spanning all seven days, holding 14 half-day columns - day d
  // (0 = Sunday) has its morning at column 2d+1 and its evening at
  // 2d+2. On a day the place changes, the morning belongs to the place
  // you woke up in and the evening to the place you sleep, so:
  //   - a bar starts on the EVENING of its first day when the day
  //     before has a different place (else that morning);
  //   - it runs to the MORNING after its last day when the day after
  //     has a different place (else to that last evening).
  // What's saved doesn't change: one place per day, meaning where you
  // sleep that night.
  const runs = locations.runs;
  const half = (day, evening) => 2 * daysBetweenDates(weekFirst, day) + (evening ? 2 : 1);
  const items = [];
  runs.forEach((run, r) => {
    const firstDay = run.days[0];
    const lastDay = run.days[run.days.length - 1];
    const prev = runs[r - 1];
    const next = runs[r + 1];
    const nextDay = addDays(lastDay, 1);
    const handoverIn = prev && addDays(prev.days[prev.days.length - 1], 1) === firstDay;
    const handoverOut = next && next.days[0] === nextDay;
    let from = half(firstDay, handoverIn);
    let to = handoverOut ? half(nextDay, false) : half(lastDay, true);
    if (to < 1 || from > 14) return; // none of it in this week
    const startsEarlier = from < 1;
    const continues = to > 14;
    from = Math.max(from, 1);
    to = Math.min(to, 14);

    // Pull the bar back from a warning's notch: its end when it hands
    // over on that day, its start when it takes over on it.
    const notchEnd = !continues && warningDays.has(handoverOut ? nextDay : null);
    const notchStart = !startsEarlier && warningDays.has(handoverIn ? firstDay : null);
    const isOpen = open && !open.isNew && open.from === firstDay;
    const range = run.days.length > 1 ? `${shortDateLabel(firstDay)} - ${shortDateLabel(lastDay)}` : shortDateLabel(firstDay);
    const classes = ["cal-location-bar",
      startsEarlier ? "loc-starts-earlier" : "", continues ? "loc-continues" : "",
      notchStart ? "loc-notch-start" : "", notchEnd ? "loc-notch-end" : "",
      isOpen ? "is-open" : ""].filter(Boolean).join(" ");
    items.push(`
      <div class="${classes}"
           style="grid-row:1; grid-column:${from} / ${to + 1};"
           title="${escapeHtml(`${run.name}, ${range}. Click to edit.`)}"
           tabindex="0" role="button"
           onclick="openPlacePanel(event, '${firstDay}', false)"
           onkeydown="if ((event.key === 'Enter' || event.key === ' ') && event.target === this) { event.preventDefault(); openPlacePanel(event, '${firstDay}', false); }">
        <span class="loc-left">
          ${startsEarlier ? `<span class="seg-arrow" aria-hidden="true">‹</span>` : boardIconSvg("i-pin")}<span class="loc-name">${escapeHtml(run.name)}${startsEarlier ? ` <span class="seg-cont">(continued)</span>` : ""}</span>
        </span>
      </div>`);
  });

  // The warnings go after the bars so they paint on top. Each spans its
  // whole day (both halves) and centres itself, so it lands exactly on
  // the line between the morning and the evening.
  warnings.forEach((gap) => {
    const d = 2 * daysBetweenDates(weekFirst, gap.day);
    items.push(`
      <div class="loc-notch" style="grid-row:1; grid-column:${d + 1} / ${d + 3};">
        ${transportChipHtml(trip, gap)}
      </div>`);
  });

  if (items.length) {
    parts.push(`
      <div class="cal-night-track cal-location-track" style="grid-row:${LOCATION_ROW}; grid-column:2 / span 7;">
        ${items.join("")}
      </div>`);
  }

  return parts.join("");
}

// The run that includes `day`, worked out fresh from what's saved now.
function locationRunAt(trip, day) {
  return locationRuns(trip, getDayLocations(trip.id)).find((run) => run.days.includes(day)) || null;
}

/* ---- The place panel (LUV-22 step 4b-3) ---- */
// Opens in the same side panel as calendar cards (it replaces the small
// rename/clear popover and the - / + / x buttons that used to sit on
// the bar). `isNew` is for "+ Place" on an empty day: nothing is saved
// until "Add place", so picking days before typing a name works, and
// closing the panel leaves the calendar as it was.
function openPlacePanel(event, day, isNew) {
  if (event) event.stopPropagation();
  flushPanelSave();
  const wasOpen = !!(openIdeaId || openPlaceDay);
  openIdeaId = null;
  openCalendarPopoverIdeaId = null;
  openCalendarPopoverAnchorKey = null;
  openTransportGapKey = null;
  openFlagKey = null;
  openPlaceDay = day;
  placeDraft = isNew ? { from: day, to: day, name: "" } : null;
  panelJustOpened = !wasOpen;
  refreshIdeaPanel();
  renderTabContent(getActiveTrip());
  if (isNew) {
    const field = document.getElementById("place-panel-name");
    if (field) field.focus();
  }
}

// "Sat, Jul 17 · Day 3" for the first/last day pickers.
function placeDayLabel(trip, day) {
  const date = parseLocalDate(day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  return `${date} · Day ${daysBetweenDates(trip.startDate, day) + 1}`;
}

// The other places a range would take days from, as
// [{ day, name }], in date order. Days with this same place (or none)
// aren't taken from anyone.
function placeDaysTaken(trip, from, to, name) {
  const byDay = getDayLocations(trip.id);
  return scheduledDateRange(from, daysBetweenDates(from, to) + 1)
    .filter((day) => byDay[day] && locationKey(byDay[day]) !== locationKey(name))
    .map((day) => ({ day, name: byDay[day] }));
}

// "Sat, Jul 17 from Inverness" / "Jul 17 - Jul 18 from Inverness and
// Jul 19 from Oban", for the toast after days are taken.
function placeDaysTakenText(taken) {
  const byName = [];
  taken.forEach((t) => {
    const last = byName[byName.length - 1];
    if (last && locationKey(last.name) === locationKey(t.name) && addDays(last.to, 1) === t.day) last.to = t.day;
    else byName.push({ name: t.name, from: t.day, to: t.day });
  });
  return byName.map((g) => `${g.from === g.to ? shortDateLabel(g.from) : `${shortDateLabel(g.from)} - ${shortDateLabel(g.to)}`} from ${g.name}`).join(" and ");
}

function placePanelHtml(trip) {
  const isNew = !!placeDraft;
  const run = isNew ? null : locationRunAt(trip, openPlaceDay);
  if (!isNew && !run) return ""; // cleared meanwhile (Dave, on his phone)
  const from = isNew ? placeDraft.from : run.days[0];
  const to = isNew ? placeDraft.to : run.days[run.days.length - 1];
  const name = isNew ? placeDraft.name : run.name;
  const n = daysBetweenDates(from, to) + 1;
  const nextDay = addDays(to, 1);
  const canGrow = nextDay <= trip.endDate;

  // What + would do, said before you press it (confirmed design).
  const byDay = getDayLocations(trip.id);
  const neighbour = canGrow && byDay[nextDay] && locationKey(byDay[nextDay]) !== locationKey(name) ? byDay[nextDay] : null;
  const note = !canGrow
    ? "This place already runs to the trip's last day."
    : neighbour
      ? `Adding a day takes ${placeDayLabel(trip, nextDay).split(" · ")[0]} from ${escapeHtml(neighbour)}.`
      : `Adding a day extends ${name ? escapeHtml(name) : "this place"} to ${placeDayLabel(trip, nextDay).split(" · ")[0]}.`;

  // A new place's range may already cover other places' days (you
  // picked a later last day). Say so before "Add place".
  const takenNow = isNew ? placeDaysTaken(trip, from, to, name) : [];
  const takenNote = takenNow.length ? `<p class="muted small pf-note place-taken">Adding this place takes ${escapeHtml(placeDaysTakenText(takenNow))}.</p>` : "";

  const days = scheduledDateRange(trip.startDate, daysBetweenDates(trip.startDate, trip.endDate) + 1);
  const option = (d, selected) => `<option value="${d}" ${d === selected ? "selected" : ""}>${placeDayLabel(trip, d)}</option>`;
  const pill = n > 1 ? `${shortDateLabel(from)} – ${shortDateLabel(to)}` : shortDateLabel(from);

  return `
    <aside id="idea-panel" class="idea-panel place-panel ${panelJustOpened ? "is-entering" : ""}" role="dialog" aria-label="Place details" data-swipe-close="closeIdeaPanel">
      <div class="idea-panel-head">
        ${HOME_WAVES_SVG}
        <div class="idea-panel-row">
          <span class="cat-tile is-big place-tile">${boardIconSvg("i-pin")}</span>
          <div class="idea-panel-title place-panel-title">${name ? escapeHtml(name) : "Where will you be?"}</div>
          <button type="button" class="close-x" aria-label="Close" onclick="closeIdeaPanel()">${boardIconSvg("i-x")}</button>
        </div>
        <div class="idea-panel-pills">
          <span class="pill-sky">Location</span>
          <span class="pill-sky">${pill}</span>
          <span class="pill-sky">${n} ${n === 1 ? "day" : "days"}</span>
        </div>
      </div>
      <div class="idea-panel-body">
        <section class="pf-section is-first">
          <label class="pf">Place
            <input type="text" id="place-panel-name" list="location-suggestions" placeholder="e.g. Isle of Skye"
                   value="${escapeHtml(name)}"
                   ${isNew ? `oninput="placeDraft.name = this.value" onkeydown="if (event.key === 'Enter') { event.preventDefault(); handleAddPlace(); }"`
                           : `onchange="handlePlaceRename(this.value)" onkeydown="if (event.key === 'Enter') this.blur()"`} />
          </label>
        </section>
        <section class="pf-section"><h4>Days</h4>
          <div class="pf-row">
            <label class="pf">First day
              <select onchange="handlePlaceFrom(this.value)">${days.map((d) => option(d, from)).join("")}</select></label>
            <label class="pf">Last day
              <select onchange="handlePlaceTo(this.value)">${days.filter((d) => d >= from).map((d) => option(d, to)).join("")}</select></label>
          </div>
          <div class="pf"><span>Length</span>
            <div class="stepper">
              <button type="button" aria-label="One day fewer" ${n > 1 ? `onclick="handlePlaceLength(-1)"` : "disabled"}>&minus;</button>
              <span>${n} ${n === 1 ? "day" : "days"}</span>
              <button type="button" aria-label="One more day" ${canGrow ? `onclick="handlePlaceLength(1)"` : "disabled"}>+</button>
            </div>
          </div>
          <p class="muted small pf-note">${note}</p>
          ${takenNote}
        </section>
      </div>
      <div class="idea-panel-foot">
        ${isNew ? "" : `<button type="button" class="panel-delete place-clear" onclick="handleClearPlace()">${boardIconSvg("i-x")}Clear this place</button>`}
        <button type="button" class="place-done" onclick="${isNew ? "handleAddPlace()" : "closeIdeaPanel()"}">${isNew ? "Add place" : "Done"}</button>
      </div>
    </aside>`;
}

// Moves the open place to from..to: days it leaves are cleared, days it
// gains are taken from whatever place had them (each day has one
// place), with a toast naming what was taken. A new place only updates
// its draft until "Add place".
function applyPlaceRange(from, to) {
  const trip = getActiveTrip();
  if (!trip) return;
  if (to < from) to = from;
  if (to > trip.endDate) to = trip.endDate;
  if (placeDraft) {
    placeDraft.from = from;
    placeDraft.to = to;
    refreshIdeaPanel();
    renderTabContent(trip);
    return;
  }
  const run = locationRunAt(trip, openPlaceDay);
  if (!run) return;
  const range = scheduledDateRange(from, daysBetweenDates(from, to) + 1);
  const taken = placeDaysTaken(trip, from, to, run.name);
  const leaving = run.days.filter((d) => !range.includes(d));
  if (leaving.length) clearDayLocations(trip.id, leaving);
  setDayLocations(trip.id, range, run.name);
  openPlaceDay = from;
  if (taken.length) showToast(`Took ${placeDaysTakenText(taken)}.`);
  refreshIdeaPanel();
  renderTabContent(trip);
}

function handlePlaceFrom(day) {
  const current = openPlaceRange(getActiveTrip());
  if (current) applyPlaceRange(day, current.to < day ? day : current.to);
}

function handlePlaceTo(day) {
  const current = openPlaceRange(getActiveTrip());
  if (current) applyPlaceRange(current.from, day);
}

function handlePlaceLength(change) {
  const current = openPlaceRange(getActiveTrip());
  if (!current) return;
  const to = addDays(current.to, change);
  if (to < current.from) return;
  applyPlaceRange(current.from, to);
}

// Renames every day of the open place. An empty name puts the old one
// back rather than clearing: clearing has its own button.
function handlePlaceRename(value) {
  const trip = getActiveTrip();
  const run = trip && locationRunAt(trip, openPlaceDay);
  if (!run) return;
  const typed = value.trim();
  if (!typed) { refreshIdeaPanel(); return; }
  const name = snapLocationSpelling(trip.id, typed);
  if (name === run.name) return;
  setDayLocations(trip.id, run.days, name);
  if (name !== typed) showToast(`Saved as "${name}", the spelling already on this trip.`);
  // Update the panel in place rather than redrawing it: this runs as the
  // field loses focus, often because you're clicking Done, and redrawing
  // the panel mid-click would swallow that click.
  const title = document.querySelector(".place-panel-title");
  if (title) title.textContent = name;
  const field = document.getElementById("place-panel-name");
  if (field) field.value = name;
  renderTabContent(trip);
}

function handleAddPlace() {
  const trip = getActiveTrip();
  if (!trip || !placeDraft) return;
  const field = document.getElementById("place-panel-name");
  const typed = (field ? field.value : placeDraft.name).trim();
  if (!typed) {
    showToast("Type where you'll be first.");
    if (field) field.focus();
    return;
  }
  const name = snapLocationSpelling(trip.id, typed);
  const { from, to } = placeDraft;
  const taken = placeDaysTaken(trip, from, to, name);
  setDayLocations(trip.id, scheduledDateRange(from, daysBetweenDates(from, to) + 1), name);
  const notes = [];
  if (taken.length) notes.push(`Took ${placeDaysTakenText(taken)}.`);
  if (name !== typed) notes.push(`Saved as "${name}", the spelling already on this trip.`);
  if (notes.length) showToast(notes.join(" "));
  closeIdeaPanel();
}

function handleClearPlace() {
  const trip = getActiveTrip();
  const run = trip && locationRunAt(trip, openPlaceDay);
  if (run) clearDayLocations(trip.id, run.days);
  closeIdeaPanel();
}

// Placed items are rendered as their OWN grid children (siblings of the
// backdrop cells above, appearing after them in the markup so they
// paint on top), each positioned with an explicit grid-row/grid-column
// rather than nested inside one specific .cal-cell - that's what lets a
// stretched item's box actually span multiple rows (a regular slot item
// extended across e.g. Morning+Midday) or multiple columns (an All Day
// item extended across several days). CSS grid items stretch to fill
// their assigned area by default, so this "just works" with no extra
// sizing rules.
function calendarPlacedItemsHtml(scheduledIdeas, weekDayKeys, trip, itineraryIdeas) {
  const parts = [];

  // Regular slot items: grouped by their exact (day, slot, span)
  // footprint, so more than one item landing in the identical spot
  // stacks inside one wrapper instead of overlapping - per the
  // multi-item-stacking decision (product-decisions.md, 2026-09-10).
  const bySlotFootprint = {};
  scheduledIdeas
    .filter((i) => REGULAR_SLOT_KEYS.includes(i.scheduled.slot) && weekDayKeys.includes(i.scheduled.date))
    .forEach((i) => {
      const span = i.scheduled.span || 1;
      const key = `${i.scheduled.date}|${i.scheduled.slot}|${span}`;
      (bySlotFootprint[key] = bySlotFootprint[key] || []).push(i);
    });

  Object.keys(bySlotFootprint).forEach((key) => {
    const [dayKey, slotKey, spanStr] = key.split("|");
    const span = parseInt(spanStr, 10);
    const col = 2 + weekDayKeys.indexOf(dayKey);
    const row = CALENDAR_SLOT_ROWS[slotKey];
    const items = bySlotFootprint[key];
    // Two (or more) DIFFERENT ideas sharing the exact same footprint
    // is the deliberate stacking case (never evicted - see the
    // multi-item-stacking decision above). They used to get a red
    // border and a warning sign in case it was an accidental double
    // booking (LUV-7 Step 3); LUV-52 removed it, since short activities
    // often share a slot on purpose and a warning on something that's
    // fine teaches you to ignore warnings.
    // This group sits on top of its backdrop .cal-cell (later in the
    // markup, same grid area), so it's what's actually under the
    // cursor once a cell holds anything - without its own drop
    // handlers here, a drop on an occupied cell fell through and did
    // nothing (no stacking, no eviction). Same target info as the
    // backdrop cell underneath it.
    parts.push(`
      <div class="cal-placed-group"
           style="grid-column:${col}; grid-row:${row} / span ${span};">
        ${items.map((idea) => calendarPlacedCardHtml(idea, trip, span)).join("")}
      </div>
    `);
  });

  // All Day items: each one's full date range gets clipped to whatever
  // part of it falls inside THIS week, so a bar spanning the week-1/
  // week-2 boundary draws as two connected segments, one per week -
  // matching a real month-view calendar and the confirmed mockup. The
  // live +/-/x controls only render on the chronologically-last
  // segment (the "growing edge").
  scheduledIdeas
    .filter((i) => i.scheduled.slot === "allday")
    .forEach((idea) => {
      const span = idea.scheduled.span || 1;
      const fullRange = scheduledDateRange(idea.scheduled.date, span);
      const segmentDays = fullRange.filter((d) => weekDayKeys.includes(d));
      if (!segmentDays.length) return;
      const col = 2 + weekDayKeys.indexOf(segmentDays[0]);
      const isFirstSegment = fullRange[0] === segmentDays[0];
      const isLastSegment = fullRange[fullRange.length - 1] === segmentDays[segmentDays.length - 1];
      // Same reasoning as the regular-slot groups above - a drop
      // anywhere on this bar targets the first day of THIS segment,
      // same as dropping on the backdrop cell there would.
      // The full-day card (LUV-101): a see-through card from the All
      // day row down through Evening, so the day reads as taken by this
      // item while its slots still show through for other cards. It
      // takes no clicks: drops find the cells under it by position
      // (calendarTargetAt), and the bar below is its handle.
      parts.push(`
        <div class="cal-allday-body${isFirstSegment ? "" : " seg-continued-start"}${isLastSegment ? "" : " seg-continued-end"}" aria-hidden="true"
             style="grid-column:${col} / span ${segmentDays.length}; grid-row:${CALENDAR_SLOT_ROWS.allday} / ${CALENDAR_SLOT_ROWS.lodging};"></div>
        <div class="cal-placed-group allday-group"
             style="grid-column:${col} / span ${segmentDays.length}; grid-row:${CALENDAR_SLOT_ROWS.allday};">
          ${calendarPlacedCardHtml(idea, trip, span, isLastSegment, isFirstSegment)}
        </div>
      `);
    });

  // Lodging bars aren't drawn here: the bottom row has its own
  // half-day track - see calendarNightTrackHtml() below (LUV-29).

  // Cross-day Flight/Transport arrival echoes - derived, read-only
  // markers on the arrival day (see crossDayArrivalEchoes() and
  // product-decisions.md's "Phase 4, Step 2"). Deliberately grouped
  // separately from the real scheduled items above rather than merged
  // into bySlotFootprint - an echo never evicts or gets evicted, and
  // in the rare case its slot exactly coincides with a differently-
  // spanned real item, the two can visually overlap. Known, accepted
  // edge case - cheap to revisit once real trip data shows whether
  // it's actually a problem in practice.
  const echoesByFootprint = {};
  crossDayArrivalEchoes(itineraryIdeas)
    .filter((e) => weekDayKeys.includes(e.date))
    .forEach((e) => {
      const key = `${e.date}|${e.slot}`;
      (echoesByFootprint[key] = echoesByFootprint[key] || []).push(e.idea);
    });
  Object.keys(echoesByFootprint).forEach((key) => {
    const [dayKey, slotKey] = key.split("|");
    const col = 2 + weekDayKeys.indexOf(dayKey);
    const row = CALENDAR_SLOT_ROWS[slotKey];
    const ideas = echoesByFootprint[key];
    parts.push(`
      <div class="cal-placed-group echo-group" style="grid-column:${col}; grid-row:${row};">
        ${ideas.map((idea) => calendarArrivalEchoHtml(idea, trip)).join("")}
      </div>
    `);
  });

  return parts.join("");
}

// The bottom (Lodging) row, one week at a time (LUV-29).
//
// Each day in this row is split in half: the morning you wake up (left)
// and where you sleep tonight (right). A stay runs from the evening of
// its check-in day to the morning of its check-out day, so on a
// changeover day you see both the place you check out of and the place
// you sleep that night - Luvean's ask once she saw a full-day bar make
// a no-bed night look covered.
//
// Drawn as ONE child of the week's grid (row 8, spanning all seven day
// columns) holding its own inner grid of 14 half-day columns. With the
// same 6px gap as .cal-grid, two halves plus the gap between them come
// out exactly one day wide, so the halves line up with the days above.
// Every child of the inner grid gets an explicit grid-row/grid-column
// too, for the same reason the outer grid's children do (Hard-to-Change
// entry 8: mixing explicit and auto-placed children shifts things).
//
// The stored placement (scheduled.span, check-in through check-out
// day inclusive) is unchanged - this is purely how it's drawn.
function calendarNightTrackHtml(weekDayKeys, trip, gaps) {
  const weekFirst = weekDayKeys[0];
  const weekLast = weekDayKeys[weekDayKeys.length - 1];

  // Inner columns for something shaped like a stay: from the evening
  // of `start` to the morning of `end`, clipped to this week. Day d
  // (0 = Sunday) has its morning at column 2d+1 and its evening at
  // 2d+2. Returns null when none of it falls in this week.
  function placement(start, end) {
    if (end < weekFirst || start > weekLast) return null;
    const startsEarlier = start < weekFirst;
    const continues = end > weekLast;
    let from = startsEarlier ? 1 : 2 * weekDayKeys.indexOf(start) + 2;
    let to = continues ? 14 : 2 * weekDayKeys.indexOf(end) + 1;
    // Checking in and out on the same day means no night at all, which
    // would leave nothing to draw - give it that whole day instead.
    if (start === end) {
      from = 2 * weekDayKeys.indexOf(start) + 1;
      to = from + 1;
    }
    return { column: `${from} / ${to + 1}`, startsEarlier, continues };
  }

  const clipClasses = (p) => `${p.startsEarlier ? " stay-starts-earlier" : ""}${p.continues ? " stay-continues" : ""}`;
  const parts = [];

  gaps.lodgingItems.forEach((item) => {
    const isGroup = item.kind === "group";
    const p = isGroup ? placement(item.checkIn, item.checkOut) : placement(item.stay.checkIn, item.stay.checkOut);
    if (!p) return;
    // The transport warning used to ride on the stay you're travelling
    // TO; since step 4b-3 it sits on the Location row instead.
    parts.push(isGroup
      ? stayGroupBoxHtml(item, p, clipClasses(p), weekFirst)
      : calendarLodgingBarHtml(item.stay, trip, p, clipClasses(p)));
  });

  gaps.lodgingRuns.forEach((run) => {
    const p = placement(run.start, run.end);
    if (!p) return;
    const options = lodgingGapOptions(run, gaps);
    const label = options.length
      ? `${flagIconHtml("i-stop")}<span class="gap-lines"><span>Pick one</span><span class="gap-sub">${options.length} ${options.length === 1 ? "option" : "options"} in Considering</span></span>`
      : `${flagIconHtml("i-stop")}<span>No lodging</span>`;
    // A real <button>, so it can be clicked, tapped or reached by
    // keyboard (LUV-52). Its details used to live only in a hover
    // tooltip, which is slow to appear and doesn't exist on a phone.
    // A gap that crosses a week boundary draws twice, so the anchor
    // names the week too - the popup opens under the one clicked.
    const anchorKey = `gap-${run.start}-${weekFirst}`;
    parts.push(`
      <button type="button" class="cal-gap-flag${options.length ? " gap-pick" : ""}${clipClasses(p)}"
              style="grid-row:1; grid-column:${p.column};"
              data-popover-anchor="${anchorKey}"
              aria-label="${escapeHtml(`${options.length ? "Pick one" : "No lodging"}: ${lodgingGapWhen(run)}. Show details.`)}"
              onclick="handleOpenFlag(event, 'gap-${run.start}', '${anchorKey}')">
        ${label}
      </button>`);
  });

  if (!parts.length) return "";
  return `
    <div class="cal-night-track" style="grid-row:${CALENDAR_SLOT_ROWS.lodging}; grid-column:2 / span 7;">
      ${parts.join("")}
    </div>`;
}

// "the night of Jul 9" / "the nights of Jul 9 to Jul 11" for a run of
// nights with no bed.
function lodgingGapWhen(run) {
  const nights = daysBetweenDates(run.start, run.end);
  const lastNightKey = scheduledDateRange(run.start, nights)[nights - 1];
  return nights === 1
    ? `the night of ${shortDateLabel(run.start)}`
    : `the nights of ${shortDateLabel(run.start)} to ${shortDateLabel(lastNightKey)}`;
}

// Lodging cards in Considering that could fill a run of nights with no
// bed: dated ones whose stay overlaps any of those nights, plus undated
// ones whose region matches where the Location row says you'll be on
// one of those nights (LUV-51).
function lodgingGapOptions(run, gaps) {
  const nights = scheduledDateRange(run.start, daysBetweenDates(run.start, run.end));
  const plannedHere = nights.map((night) => locationKey(gaps.dayLocations[night])).filter(Boolean);
  return [
    ...gaps.planLodging.filter((o) => o.checkInDate < run.end && o.checkOutDate > run.start),
    ...gaps.planUndatedLodging.filter((o) => locationKey(o.region) && plannedHere.includes(locationKey(o.region)))
  ];
}

// The places the Location row has planned for a run of nights, each
// once, in order - for the popup's "you'll be in ..." line.
function plannedPlacesFor(run, dayLocations) {
  const nights = scheduledDateRange(run.start, daysBetweenDates(run.start, run.end));
  const seen = new Map();
  nights.forEach((night) => {
    const name = (dayLocations[night] || "").trim();
    if (name && !seen.has(locationKey(name))) seen.set(locationKey(name), name);
  });
  return [...seen.values()];
}

// "2027-07-09" -> "Jul 9", matching the calendar's own day headers.
function shortDateLabel(isoDate) {
  return parseLocalDate(isoDate).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// The red stop sign and amber warning icons are filled (unlike the
// line icons for activity types) so they read as signs at 14px.
function flagIconHtml(id) {
  return `<svg class="flag-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#${id}"/></svg>`;
}

// One stay's bar (or the part of it in this week). Not draggable - the
// Lodging row has always been placed automatically from the card's
// check-in/check-out dates - but clickable to open the same edit
// popover as every other placed card.
function calendarLodgingBarHtml(stay, trip, place, clipClasses) {
  const idea = stay.idea;
  const times = [];
  if (!place.startsEarlier && idea.checkInTime) times.push(`In ${formatTimeShort(idea.checkInTime)}`);
  if (!place.continues && idea.checkOutTime) times.push(`Out ${formatTimeShort(idea.checkOutTime)}`);
  // Chosen isn't booked (LUV-52): a stay that isn't booked yet gets a
  // yellow dashed outline and a tag, so it doesn't pass for a done
  // deal. See isStayBooked() for what counts.
  const booked = isStayBooked(idea);
  return `
    <div class="cal-placed-card allday-bar lodging-bar${clipClasses}${booked ? "" : " not-booked"}${openIdeaId === idea.id ? " is-open" : ""}"
         style="grid-row:1; grid-column:${place.column};"
         data-popover-anchor="${idea.id}" title="${escapeHtml(idea.title)}"
         tabindex="0" role="button" onkeydown="calCardKey(event, '${idea.id}')"
         onpointerdown="calPointerDown(event, '${idea.id}')">
      ${place.startsEarlier ? "" : `<span class="stretch-handle stretch-left" title="Drag to change check-in" onpointerdown="calStayStretchDown(event, '${idea.id}', 'in')"></span>`}
      ${place.continues ? "" : `<span class="stretch-handle stretch-right" title="Drag to change check-out" onpointerdown="calStayStretchDown(event, '${idea.id}', 'out')"></span>`}
      <div class="placed-top-row">
        <span class="placed-label">${place.startsEarlier ? `<span class="seg-arrow" aria-hidden="true">‹</span>` : ""}<span class="placed-title">${escapeHtml(idea.title)}${place.startsEarlier ? ` <span class="seg-cont">(continued)</span>` : ""}</span></span>
      </div>
      ${times.length ? `<div class="placed-time-row">${times.join(" &middot; ")}</div>` : ""}
      ${booked ? "" : `<span class="not-booked-tag">Not booked</span>`}
    </div>`;
}

// Red "Pick one" box: stays in Decided that share a night, where
// none - or more than one - is booked (see lodgingRowItems()). One box
// across all their nights instead of the stays stacked on top of each
// other (Luvean's call, LUV-52). A <div> acting as a button rather than
// a real <button>: it used to hold the transport chip, a button itself,
// and buttons can't nest.
function stayGroupBoxHtml(group, place, clipClasses, weekFirst) {
  const n = group.stays.length;
  const sub = group.bookedCount > 1 ? `${n} stays booked` : `${n} stays chosen`;
  const anchorKey = `${group.key}-${weekFirst}`;
  const open = `handleOpenFlag(event, '${group.key}', '${anchorKey}')`;
  return `
    <div class="cal-gap-flag gap-pick stay-group-box${clipClasses}"
         style="grid-row:1; grid-column:${place.column};"
         data-popover-anchor="${anchorKey}"
         role="button" tabindex="0"
         aria-label="${escapeHtml(`Pick one: ${group.stays.map((s) => s.idea.title).join(", ")}. Show details.`)}"
         onclick="${open}"
         onkeydown="if ((event.key === 'Enter' || event.key === ' ') && event.target === this) { event.preventDefault(); ${open}; }">
      <span class="stay-group-head">${flagIconHtml("i-stop")}<span class="gap-lines"><span>Pick one</span><span class="gap-sub">${sub}</span></span></span>
    </div>`;
}

// "Jul 9 -> Jul 10" for a Lodging card's own dates, or "No dates yet".
function stayDatesLabel(idea) {
  return idea.checkInDate && idea.checkOutDate && idea.checkInDate < idea.checkOutDate
    ? `${shortDateLabel(idea.checkInDate)} &rarr; ${shortDateLabel(idea.checkOutDate)}`
    : "No dates yet";
}

// One line in a flag popup: a card's name, a detail line, and buttons.
function flagOptionHtml(title, sub, buttons) {
  return `
    <div class="flag-option">
      <div class="flag-option-text">
        <div class="flag-option-name">${escapeHtml(title)}</div>
        <div class="flag-option-sub">${sub}</div>
      </div>
      <div class="flag-option-btns">${buttons}</div>
    </div>`;
}

function flagOpenButtonHtml(ideaId) {
  return `<button type="button" class="btn-secondary" onclick="handleOpenIdeaOnBoard('${ideaId}')">Open</button>`;
}

// The popup for a night (or run of nights) with no bed. Shares the
// card popover's id (#cal-edit-popover), like the transport and
// location popups, so it reuses their positioning and click-outside
// closing.
function lodgingGapPopoverHtml(trip, run, gaps) {
  const options = lodgingGapOptions(run, gaps);
  const when = lodgingGapWhen(run);
  const places = plannedPlacesFor(run, gaps.dayLocations);
  const placesText = places.length ? ` The Location row says ${escapeHtml(places.join(", "))}.` : "";
  const nights = daysBetweenDates(run.start, run.end);
  const title = `${options.length ? "Pick one" : "No lodging"} &middot; ${nights === 1 ? "night" : "nights"} of ${shortDateLabel(run.start)}${nights === 1 ? "" : "&ndash;" + shortDateLabel(scheduledDateRange(run.start, nights)[nights - 1])}`;
  const head = `
    <div class="cal-edit-popover-head">
      <span class="cal-edit-popover-title">${flagIconHtml("i-stop")}<span>${title}</span></span>
      <button type="button" class="cal-edit-popover-close" title="Close" onclick="handleCloseCalendarPopover()">&times;</button>
    </div>`;

  if (!options.length) {
    return `
      <div class="cal-edit-popover flag-popover" id="cal-edit-popover">
        ${head}
        <p class="popover-hint">Nothing booked for ${when}, and nothing waiting in Considering for it.${placesText}</p>
        <div class="popover-actions">
          <button type="button" class="btn-primary" onclick="handleAddLodgingCardForGap('${trip.id}', '${run.start}', '${run.end}')">+ Add a Lodging card</button>
        </div>
      </div>`;
  }

  // Only a dated option can be chosen from here: an undated one moved
  // into Decided wouldn't land on the calendar, so the sign
  // would stay.
  const rows = options.map((o) => {
    const dated = o.checkInDate && o.checkOutDate && o.checkInDate < o.checkOutDate;
    const sub = `${stayDatesLabel(o)}${o.region ? ` &middot; ${escapeHtml(o.region)}` : ""}`;
    const choose = dated ? `<button type="button" class="btn-primary" onclick="handleChooseLodgingOption('${trip.id}', '${o.id}')">Choose</button>` : "";
    return flagOptionHtml(o.title, sub, choose + flagOpenButtonHtml(o.id));
  }).join("");
  const undatedCount = options.filter((o) => !(o.checkInDate && o.checkOutDate && o.checkInDate < o.checkOutDate)).length;
  const undatedHint = undatedCount === options.length
    ? "Add check-in and check-out dates to one to choose it."
    : "To choose one with no dates yet, add its check-in and check-out first.";
  return `
    <div class="cal-edit-popover flag-popover" id="cal-edit-popover">
      ${head}
      <p class="popover-hint">No bed chosen for ${when}.${placesText} Waiting in Considering:</p>
      <div class="flag-options">${rows}</div>
      ${undatedCount ? `<p class="popover-hint flag-after-hint">${undatedHint}</p>` : ""}
    </div>`;
}

// The popup for a "Pick one" box: every stay in it, each with "Keep
// this one" (the rest go back to Considering) and "Open".
function stayGroupPopoverHtml(trip, group) {
  const n = group.stays.length;
  const hint = group.bookedCount > 1
    ? `${group.bookedCount} of these are booked for the same nights. Keep one; the others go back to Considering, and their bookings will need canceling.`
    : `${n} stays in Decided share a night. Keep one; the others go back to Considering.`;
  const rows = group.stays.map((s) => {
    const idea = s.idea;
    const sub = `${shortDateLabel(s.checkIn)} &rarr; ${shortDateLabel(s.checkOut)}${idea.checkInTime ? ` &middot; In ${formatTimeShort(idea.checkInTime)}` : ""} &middot; ${isStayBooked(idea) ? "Booked" : "Not booked"}`;
    const keep = `<button type="button" class="btn-primary" onclick="handleKeepStay('${trip.id}', '${idea.id}', '${group.key}')">Keep this one</button>`;
    return flagOptionHtml(idea.title, sub, keep + flagOpenButtonHtml(idea.id));
  }).join("");
  return `
    <div class="cal-edit-popover flag-popover" id="cal-edit-popover">
      <div class="cal-edit-popover-head">
        <span class="cal-edit-popover-title">${flagIconHtml("i-stop")}<span>Pick one &middot; ${shortDateLabel(group.checkIn)} &rarr; ${shortDateLabel(group.checkOut)}</span></span>
        <button type="button" class="cal-edit-popover-close" title="Close" onclick="handleCloseCalendarPopover()">&times;</button>
      </div>
      <p class="popover-hint">${hint}</p>
      <div class="flag-options">${rows}</div>
    </div>`;
}

function handleOpenFlag(event, flagKey, anchorKey) {
  event.stopPropagation();
  openFlagKey = flagKey;
  openCalendarPopoverIdeaId = null;
  openTransportGapKey = null;
  openCalendarPopoverAnchorKey = anchorKey;
  renderTabContent(getActiveTrip());
}

// "Choose": moves a Plan hotel into Decided. Its dates place it
// on the calendar automatically (syncAutoScheduledIdeas()), so its bar
// replaces the sign straight away - marked "Not booked" until it is.
function handleChooseLodgingOption(tripId, ideaId) {
  const idea = getIdeas(tripId).find((i) => i.id === ideaId);
  openFlagKey = null;
  moveIdeaToColumn(tripId, ideaId, "itinerary");
  if (idea) showToast(`Moved "${idea.title}" into Decided.`);
}

// "Keep this one": every other stay in the box goes back to Considering.
// moveIdeaToColumn() asks first about any with an active reservation,
// as the board does; saying no leaves that one where it is.
function handleKeepStay(tripId, keepId, groupKey) {
  const trip = getActiveTrip();
  const scheduled = getIdeas(tripId).filter((i) => columnKeyForIdea(i) === "itinerary" && i.scheduled && i.scheduled.date);
  const group = lodgingRowItems(calendarStays(scheduled)).items.find((item) => item.kind === "group" && item.key === groupKey);
  openFlagKey = null;
  if (!group) { renderTabContent(trip); return; }
  group.stays
    .filter((s) => s.idea.id !== keepId)
    .forEach((s) => moveIdeaToColumn(tripId, s.idea.id, "plan"));
  renderTabContent(getActiveTrip());
}

// "+ Add a Lodging card": a Lodging card in Considering with the missing
// nights and the planned place already filled in, then opened on the
// board so the hotel's name can go straight in. Like "+ Add a
// Transport card", the sign stays until it's in Decided.
function handleAddLodgingCardForGap(tripId, start, end) {
  const place = plannedPlacesFor({ start, end }, getDayLocations(tripId))[0] || "";
  const idea = addIdea(tripId, {
    title: place ? `Lodging: ${place}` : "Lodging",
    activityType: "lodging",
    region: place,
    checkInDate: start,
    checkOutDate: end,
    reservationNeeded: true,
    selected: true
  });
  showToast("Added a Lodging card to Considering. It clears the sign once it's in Decided.");
  handleOpenIdeaOnBoard(idea.id);
}

// "Open": switches to the Ideas board with that card expanded and
// scrolled into view. Filters go back to showing everything, and Map
// switches to Board, so nothing can hide the card being opened.
function handleOpenIdeaOnBoard(ideaId) {
  openFlagKey = null;
  openCalendarPopoverAnchorKey = null;
  ideaFilters = defaultIdeaFilters();
  ideasView = "board";
  showTab("ideas");
  openIdeaPanel(ideaId);
  const card = document.querySelector(`.idea-card[data-idea-id="${ideaId}"]`);
  if (card) {
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.add("just-opened");
    setTimeout(() => card.classList.remove("just-opened"), 1600);
  }
}

// The amber transport warning, or - once marked sorted - a calm grey
// chip showing the note. A real <button> so it's reachable by keyboard.
// It sits in a notch on the Location row, over the place bars, so its
// handler stops the click from also opening a place.
function transportChipHtml(trip, gap) {
  const sorted = gap.sortedNote !== null;
  const label = sorted
    ? (gap.sortedNote || "Transport sorted")
    : `Transport: ${gap.fromRegion} → ${gap.toRegion}`;
  const title = sorted
    ? `${gap.fromRegion} to ${gap.toRegion}: sorted.${gap.sortedNote ? " " + gap.sortedNote : ""}`
    : `${gap.fromRegion} to ${gap.toRegion}: no dated Flight or Transport card yet. Click to mark it sorted or add one.`;
  return `
    <button type="button" class="transport-chip${sorted ? " sorted" : ""}"
            data-popover-anchor="transport-${gap.key}"
            title="${escapeHtml(title)}"
            onclick="handleOpenTransportGap(event, '${gap.key}')">
      ${sorted ? "&#10003;" : flagIconHtml("i-warn")}<span>${escapeHtml(label)}</span>
    </button>`;
}

// Shares the card popover's id (#cal-edit-popover) on purpose: only one
// is ever open, and that lets it reuse the same positioning and
// click-outside-to-close code.
function transportGapPopoverHtml(trip, gap) {
  const sorted = gap.sortedNote !== null;
  const hint = sorted
    ? "Marked as sorted. Everyone on this trip sees this note."
    : `No dated Flight or Transport card between ${escapeHtml(gap.fromRegion)} and ${escapeHtml(gap.toRegion)}. If it doesn't need booking (rental car, local train), mark it sorted. If it does, add a Transport card so the booking has somewhere to live.`;
  return `
    <div class="cal-edit-popover transport-popover" id="cal-edit-popover">
      <div class="cal-edit-popover-head">
        <span class="cal-edit-popover-title">
          ${flagIconHtml("i-warn")}
          ${escapeHtml(gap.fromRegion)} &rarr; ${escapeHtml(gap.toRegion)}
        </span>
        <button type="button" class="cal-edit-popover-close" title="Close" onclick="handleCloseCalendarPopover()">&times;</button>
      </div>
      <p class="popover-hint">${hint}</p>
      <label class="confirmation-info-field">
        <span>How are you getting there?</span>
        <textarea id="transport-gap-note" placeholder="e.g. rental car, train (no booking needed)">${escapeHtml(gap.sortedNote || "")}</textarea>
      </label>
      <div class="popover-actions">
        <button type="button" class="btn-primary" onclick="handleMarkTransportSorted('${trip.id}', '${gap.key}')">${sorted ? "Save note" : "Mark as sorted"}</button>
        ${sorted ? `<button type="button" class="btn-secondary" onclick="handleUnmarkTransportSorted('${trip.id}', '${gap.key}')">Flag it again</button>` : ""}
        <button type="button" class="btn-secondary" onclick="handleAddTransportCardForGap('${trip.id}', '${gap.key}')">+ Add a Transport card</button>
      </div>
    </div>`;
}

function handleOpenTransportGap(event, key) {
  event.stopPropagation();
  openTransportGapKey = key;
  openCalendarPopoverIdeaId = null;
  openFlagKey = null;
  openCalendarPopoverAnchorKey = `transport-${key}`;
  renderTabContent(getActiveTrip());
}

function handleMarkTransportSorted(tripId, key) {
  const field = document.getElementById("transport-gap-note");
  setTransportGapNote(tripId, key, field ? field.value.trim() : "");
  handleCloseCalendarPopover();
}

function handleUnmarkTransportSorted(tripId, key) {
  clearTransportGapNote(tripId, key);
  handleCloseCalendarPopover();
}

// Creates a Transport card in Considering (selected, not yet finalized),
// with from/to filled in from the two stays' regions and "needs a
// reservation" on - the reason to add one is that something needs
// booking. The warning stays until that card is moved into The
// Itinerary with a date, exactly like any other card.
function handleAddTransportCardForGap(tripId, key) {
  const [fromId, toId] = key.split("__");
  const ideas = getIdeas(tripId);
  const fromStay = ideas.find((i) => i.id === fromId);
  const toStay = ideas.find((i) => i.id === toId);
  if (!fromStay || !toStay) { handleCloseCalendarPopover(); return; }
  const from = fromStay.region.trim();
  const to = toStay.region.trim();
  addIdea(tripId, {
    title: `${from} → ${to}`,
    activityType: "transport",
    from,
    to,
    reservationNeeded: true,
    selected: true
  });
  handleCloseCalendarPopover();
  showToast(`Added "${from} → ${to}" to Considering. The warning clears once it's in Decided with a date.`);
}

// A short message at the bottom of the screen that fades by itself.
// Lives outside #app (which is redrawn wholesale) so a re-render can't
// wipe it mid-message.
let toastTimer = null;
// `action` (optional) adds a button to the toast, like Undo after a
// delete: { label, run }. A toast with a button stays a little longer.
function showToast(message, action) {
  let toast = document.getElementById("app-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "app-toast";
    toast.className = "app-toast";
    toast.setAttribute("role", "status");
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  if (action) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "app-toast-action";
    btn.textContent = action.label;
    btn.onclick = () => {
      toast.classList.remove("visible");
      clearTimeout(toastTimer);
      action.run();
    };
    toast.appendChild(btn);
  }
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), action ? 6000 : 4000);
}

// isLastSegment defaults to true (the normal case: a regular slot
// item, or the only/last segment of a multi-day bar). An earlier
// week's segment of a bar that continues past the week boundary
// passes false explicitly, since the confirmed mockup keeps the live
// +/-/x controls on the chronologically-last segment only.
//
// interactive defaults to true. Lodging bars used to pass false; since
// LUV-29 they're drawn by calendarLodgingBarHtml() on their own
// half-day track instead, so no caller passes false today. The
// parameter stays so a future non-draggable card type can reuse it.
function calendarPlacedCardHtml(idea, trip, span, isLastSegment, isFirstSegment, interactive) {
  const slotKey = idea.scheduled.slot;
  const isMultiDayBar = slotKey === "allday" || slotKey === "lodging";
  const lastSegment = isLastSegment === undefined ? true : isLastSegment;
  const firstSegment = isFirstSegment === undefined ? true : isFirstSegment;
  const isInteractive = interactive === undefined ? true : interactive;
  const timeLabel = placedCardTimeLabel(idea, firstSegment, lastSegment);

  // The redesign moved the old - / + / x buttons into the side panel
  // (Length, and Remove from calendar); step 4b adds stretching by
  // the card's edge. A bar cut by the end of a week gets a squared-off
  // end, and its next-week piece says so (round 2: "Rental car
  // (continued)"), like Google, Apple and Outlook calendars.
  const locked = isLockedOnCalendar(idea);
  const dragAttrs = isInteractive && !locked
    ? `onpointerdown="calPointerDown(event, '${idea.id}')"`
    : `onclick="openCalendarCard(event, '${idea.id}')"`;
  // The stretch handle sits on the edge that grows: the bottom for parts
  // of the day, the right end of an All day bar's last piece.
  const handle = isInteractive && !locked && lastSegment
    ? `<span class="stretch-handle ${slotKey === "allday" ? "stretch-right" : "stretch-bottom"}" title="Drag to make it longer or shorter" onpointerdown="calStretchDown(event, '${idea.id}')"></span>`
    : "";
  const filteredOut = isFadedByFilters(idea);
  const segClasses = `${firstSegment ? "" : " seg-continued-start"}${lastSegment ? "" : " seg-continued-end"}${locked ? " is-locked" : ""}${filteredOut ? " is-filtered-out" : ""}`;
  const fullTitle = `${idea.title}${timeLabel ? ` · ${formatTimeShort(timeLabel)}` : ""}`;

  return `
    <div class="cal-placed-card${isMultiDayBar ? " allday-bar" : ""}${slotKey === "lodging" ? " lodging-bar" : ""}${segClasses}${openIdeaId === idea.id ? " is-open" : ""}"
         data-popover-anchor="${idea.id}" title="${escapeHtml(fullTitle)}${locked ? " · placed by its booked dates" : ""}"
         tabindex="0" role="button" onkeydown="calCardKey(event, '${idea.id}')"
         ${dragAttrs}>
      <div class="placed-top-row">
        <span class="placed-label">
          ${firstSegment ? categoryTileHtml(idea.activityType, "is-tiny") : `<span class="seg-arrow" aria-hidden="true">‹</span>`}
          <span class="placed-title">${escapeHtml(idea.title)}${firstSegment ? "" : ` <span class="seg-cont">(continued)</span>`}</span>
        </span>
      </div>
      ${timeLabel ? `<div class="placed-time-row">${escapeHtml(formatTimeShort(timeLabel))}</div>` : ""}
      ${handle}
      ${isInteractive && lastSegment && canRemoveFromCalendar(idea) ? `<button type="button" class="placed-x" aria-label="Remove ${escapeHtml(idea.title)} from the calendar" title="Remove from calendar"
        onpointerdown="event.stopPropagation()" onkeydown="event.stopPropagation()" onclick="removeFromCalendar(event, '${idea.id}')">${boardIconSvg("i-x")}</button>` : ""}
    </div>
  `;
}

// A cross-day flight/transport's derived arrival echo (see
// crossDayArrivalEchoes above) - deliberately its own, much simpler
// render function rather than another branch of calendarPlacedCardHtml
// above, since it shares almost nothing with a real placed card: no
// scheduled.slot/span to read (it's not stored), no controls, no
// drag. Still clickable to open the same idea's popover - the anchor
// key is idea.id + "-echo" (see openCalendarPopoverAnchorKey above) so
// positioning finds THIS element specifically, not the departure
// card's, even though both share the same idea.id.
function calendarArrivalEchoHtml(idea, trip) {
  const anchorKey = `${idea.id}-echo`;
  return `
    <div class="cal-placed-card cal-arrival-echo" data-popover-anchor="${anchorKey}"
         onclick="openCalendarCard(event, '${idea.id}')">
      <div class="placed-top-row">
        <span class="placed-label">
          ${categoryTileHtml(idea.activityType, "is-tiny")}
          <span class="placed-title">Arrives: ${escapeHtml(idea.title)}</span>
        </span>
      </div>
      <div class="placed-time-row">${escapeHtml(formatTimeShort(idea.arrivalTime))}</div>
    </div>
  `;
}

// "HH:MM" (24hr, from <input type="time">) -> a short 12-hour label like
// "9:30am". Falls back to the raw value if it doesn't parse (shouldn't
// happen from a real time input, but keeps a bad/legacy value visible
// rather than silently disappearing).
function formatTimeShort(timeStr) {
  if (!timeStr) return "";
  const match = /^(\d{1,2}):(\d{2})/.exec(timeStr);
  if (!match) return timeStr;
  let hour = parseInt(match[1], 10);
  const minute = match[2];
  const suffix = hour >= 12 ? "pm" : "am";
  hour = hour % 12;
  if (hour === 0) hour = 12;
  return `${hour}:${minute}${suffix}`;
}

// Which time (if any) a placed card shows - see product-decisions.md's
// "Placed-card tag display + time label" (2026-09-11). Time is scoped
// to hard commitments only, since the slot row itself already conveys
// rough time-of-day for everything else:
//   - Flight/Transport: departureTime. (Only one point in time is ever
//     placed on the calendar for these today - a separate
//     arrival-day placement is Phase 4 auto-scheduling territory.)
//   - Lodging: not handled here - stay bars are drawn by
//     calendarLodgingBarHtml(), which shows "In <checkInTime>" and
//     "Out <checkOutTime>" on the segments where the stay starts and
//     ends (LUV-29).
//   - Anything else: reservationTime, only if a reservation is
//     actually needed AND a time was actually given (always optional -
//     see the decision above).
function placedCardTimeLabel(idea, isFirstSegment, isLastSegment) {
  if (idea.activityType === "flight" || idea.activityType === "transport") {
    return idea.departureTime || "";
  }
  if (idea.reservationNeeded && idea.reservationTime) return idea.reservationTime;
  return "";
}

function canExtendSlot(idea) {
  const rowIndex = REGULAR_SLOT_KEYS.indexOf(idea.scheduled.slot);
  const span = idea.scheduled.span || 1;
  return rowIndex !== -1 && rowIndex + span < REGULAR_SLOT_KEYS.length;
}

function canExtendAllDay(idea, tripEndDate) {
  const span = idea.scheduled.span || 1;
  const range = scheduledDateRange(idea.scheduled.date, span + 1);
  return parseLocalDate(range[range.length - 1]) <= tripEndDate;
}

// Rows (indices into REGULAR_SLOT_KEYS) a regular-slot-scheduled idea
// currently covers. Empty for anything not on a regular slot (All Day,
// Lodging, or unscheduled).
function regularSlotRowsCovered(idea) {
  if (!idea.scheduled.date || !REGULAR_SLOT_KEYS.includes(idea.scheduled.slot)) return [];
  const start = REGULAR_SLOT_KEYS.indexOf(idea.scheduled.slot);
  const span = idea.scheduled.span || 1;
  const rows = [];
  for (let i = 0; i < span; i++) rows.push(start + i);
  return rows;
}

// Two footprints "collide" if they share at least one row but aren't
// identical. An identical footprint (same date, same start slot, same
// span) is the deliberate two-activities-share-one-block stacking case
// (see the multi-item stacking decision, product-decisions.md,
// 2026-09-10) and must never be evicted - only a genuine partial
// overlap should be.
function rowsOverlapButDiffer(rowsA, rowsB) {
  if (!rowsA.length || !rowsB.length) return false;
  const sameSet = rowsA.length === rowsB.length && rowsA.every((r) => rowsB.includes(r));
  if (sameSet) return false;
  return rowsA.some((r) => rowsB.includes(r));
}

// Finds every OTHER regular-slot idea on the same date whose footprint
// overlaps (but doesn't exactly match) the given rows, and unschedules
// each one - back to the Itinerary Building Blocks sidebar, rather
// than leaving it sitting invisibly underneath whatever now covers its
// slot. See the 2026-09-12 "evict on overlap" decision (product-
// decisions.md) - this replaced silently hiding one card behind the
// other, which is what extending into an occupied neighbor used to do.
function evictOverlappingRegularSlotIdeas(tripId, exceptIdeaId, dateKey, rows) {
  getIdeas(tripId).forEach((other) => {
    if (other.id === exceptIdeaId) return;
    if (other.scheduled.date !== dateKey) return;
    const otherRows = regularSlotRowsCovered(other);
    if (rowsOverlapButDiffer(rows, otherRows)) {
      unscheduleIdea(tripId, other.id);
    }
  });
}

// Same idea, for All Day items - "rows" become calendar days instead
// of slot rows.
function evictOverlappingAllDayIdeas(tripId, exceptIdeaId, days) {
  getIdeas(tripId).forEach((other) => {
    if (other.id === exceptIdeaId) return;
    if (other.scheduled.slot !== "allday" || !other.scheduled.date) return;
    const otherDays = scheduledDateRange(other.scheduled.date, other.scheduled.span || 1);
    const sameSet = days.length === otherDays.length && days.every((d) => otherDays.includes(d));
    if (sameSet) return;
    if (days.some((d) => otherDays.includes(d))) {
      unscheduleIdea(tripId, other.id);
    }
  });
}

/* ---- Calendar drag, stretch and auto-scroll (LUV-22 redesign, step 4b) ----
   Confirmed in round 2 (calendar interactions 2, 3, 5, 6, 1 and 14):
   - drag a card from Building blocks onto a day, between days, or back
     to Building blocks to take it off. It lifts and tilts like the
     Ideas board's cards, and the cell it will land in lights up.
   - stretch a card by its edge, bottom edge for parts of the day, right
     edge for All day (including into the next week), to grow or
     shrink it. This replaced the old - / + buttons.
   - near the top or bottom of the screen, the page scrolls itself while
     you carry a card; holding a card over a week tab for about half a
     second jumps to that week.
   - flights, timed transport and stays sit where their booked dates
     put them, so they don't drag or stretch here (stays get their own
     editing in 4b-2).
   It replaces the browser's built-in drag-and-drop on the calendar,
   which can't tilt a card, didn't work on touch screens, and couldn't
   scroll the page while carrying something. */

let calPress = null;
let calDrag = null;
let calStretch = null;
let calPointer = { x: 0, y: 0 };
let calAutoScrollRunning = false;
let calSpringTab = null;

// The calendar spot under the pointer: a day cell (by its data-day and
// data-slot), Building blocks, or a week tab. Looks through everything
// stacked under the pointer, since placed cards sit on top of cells.
function calendarTargetAt(x, y) {
  const stack = document.elementsFromPoint(x, y);
  for (const el of stack) {
    if (el.closest(".drag-ghost")) continue;
    const tab = el.closest(".cal-week-tab");
    if (tab) return { kind: "tab", el: tab, week: Number(tab.dataset.weekTab) };
    if (el.closest(".calendar-sidebar")) return { kind: "sidebar", el: el.closest(".calendar-sidebar") };
    if (el.matches(".cal-cell[data-day][data-slot]")) return { kind: "cell", el, day: el.dataset.day, slot: el.dataset.slot };
  }
  return null;
}

// Flights and timed transport sit where their booked date and time
// say. Stays used to be the same, but they're edited on the calendar
// since step 4b-2 (by rewriting their dates).
function isLockedOnCalendar(idea) {
  return (idea.activityType === "flight" || idea.activityType === "transport") && !!computeAutoSchedule(idea);
}

function calPointerDown(event, ideaId) {
  if (event.button > 0 || calDrag || calStretch) return;
  if (event.target.closest(".stretch-handle, button, a, input")) return;
  const under = calendarTargetAt(event.clientX, event.clientY);
  calPress = { card: event.currentTarget, id: ideaId, x: event.clientX, y: event.clientY, touch: event.pointerType === "touch", holdTimer: null, day: under && under.kind === "cell" ? under.day : null };
  if (calPress.touch) {
    const press = calPress;
    press.holdTimer = setTimeout(() => { if (calPress === press) startCalDrag(); }, TOUCH_HOLD_MS);
  }
}

function calCardKey(event, ideaId) {
  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openCalendarCard(null, ideaId); }
}

function startCalDrag() {
  const press = calPress;
  calPress = null;
  const trip = getActiveTrip();
  const idea = trip && getIdeas(trip.id).find((i) => i.id === press.id);
  if (!idea || isLockedOnCalendar(idea)) return;
  const card = press.card;
  const rect = card.getBoundingClientRect();
  card.style.width = `${rect.width}px`;
  card.style.height = `${rect.height}px`;
  card.classList.add("drag-ghost");
  document.body.appendChild(card);
  document.body.classList.add("is-dragging-card");
  calDrag = {
    card, id: press.id, grabX: press.x - rect.left, grabY: press.y - rect.top, x: rect.left, y: rect.top,
    lastX: press.x, vx: 0, rot: 0, rotV: 0, scale: 1, scaleV: 0, dropping: false, target: null, home: rect
  };
  // A stay keeps its number of nights, and the night you grabbed stays
  // under the pointer. A Lodging card with no dates yet lands as one night.
  if (idea.activityType === "lodging") {
    document.body.classList.add("is-dragging-stay");
    const dated = idea.checkInDate && idea.checkOutDate && idea.checkOutDate > idea.checkInDate;
    calDrag.stay = {
      nights: dated ? daysBetweenDates(idea.checkInDate, idea.checkOutDate) : 1,
      offset: dated && press.day ? Math.max(0, daysBetweenDates(idea.checkInDate, press.day)) : 0
    };
  }
  requestAnimationFrame(calDragTick);
  startCalAutoScroll();
}

function calDragTick() {
  const d = calDrag;
  if (!d) return;
  if (dragSpringStep(d)) return finishCalDrag();
  d.card.style.transform = `translate3d(${d.x}px, ${d.y}px, 0) rotate(${d.rot}deg) scale(${d.scale})`;
  requestAnimationFrame(calDragTick);
}

// Lights up the cell the card would land in (or Building blocks), and
// springs to a week when a card is held over its tab.
function updateCalDragTarget() {
  const d = calDrag;
  const t = calendarTargetAt(calPointer.x, calPointer.y);
  document.querySelectorAll(".drop-hot").forEach((el) => el.classList.remove("drop-hot"));
  d.target = null;
  if (d.stay) {
    // Stays only go on the Lodging row (activities and stays don't land
    // on each other's rows). The outline shows the nights it'd cover,
    // in red when it can't go there.
    document.querySelectorAll(".stretch-preview, .stretch-preview-bad").forEach((el) => el.classList.remove("stretch-preview", "stretch-preview-bad"));
    if (t && t.kind === "cell" && t.slot === "lodging") {
      const trip = getActiveTrip();
      const checkIn = addDays(t.day, -d.stay.offset);
      const checkOut = addDays(checkIn, d.stay.nights);
      const problem = stayEditProblem(trip, d.id, checkIn, checkOut);
      showStayPreview(checkIn, checkOut, !problem);
      const first = document.querySelector(`.cal-cell[data-slot="lodging"][data-day="${checkIn}"]`) || t.el;
      d.target = { kind: "stay", el: first, checkIn, checkOut, problem };
    }
    springWeekTab(t && t.kind === "tab" ? t : null);
    return;
  }
  if (t && t.kind === "cell" && t.slot !== "lodging") { t.el.classList.add("drop-hot"); d.target = t; }
  if (t && t.kind === "sidebar") { t.el.classList.add("drop-hot"); d.target = t; }
  springWeekTab(t && t.kind === "tab" ? t : null);
}

function springWeekTab(t) {
  if (calSpringTab && (!t || calSpringTab.week !== t.week)) {
    clearTimeout(calSpringTab.timer);
    calSpringTab.el.classList.remove("is-springing");
    calSpringTab = null;
  }
  if (t && !calSpringTab) {
    t.el.classList.add("is-springing");
    calSpringTab = { week: t.week, el: t.el, timer: setTimeout(() => {
      t.el.classList.remove("is-springing");
      jumpToCalendarWeek(t.week);
      calSpringTab = null;
    }, 550) };
  }
}

function endCalDrag() {
  const d = calDrag;
  springWeekTab(null);
  // Settle into the cell it's dropping into, or float back home (a stay
  // that can't go where it was dropped floats back too).
  if (d.target && d.target.kind === "stay" && d.target.problem) {
    showToast(d.target.problem);
    d.target = null;
  }
  const r = d.target ? d.target.el.getBoundingClientRect() : d.home;
  d.toX = r.left + (d.target && d.target.kind === "cell" ? 2 : 0);
  d.toY = r.top + (d.target && d.target.kind === "cell" ? 2 : 0);
  d.dropping = true;
}

function finishCalDrag() {
  const d = calDrag;
  calDrag = null;
  stopCalAutoScroll();
  document.body.classList.remove("is-dragging-card", "is-dragging-stay");
  document.querySelectorAll(".drop-hot, .stretch-preview, .stretch-preview-bad").forEach((el) => el.classList.remove("drop-hot", "stretch-preview", "stretch-preview-bad"));
  d.card.remove();
  const trip = getActiveTrip();
  if (d.target) calendarDrop(trip, d.id, d.target);
  renderTabContent(trip);
  if (openIdeaId === d.id) refreshIdeaPanel();
}

// What a drop does. The overlap rules are placeIdeaOnCalendar()'s.
function calendarDrop(trip, ideaId, target) {
  const idea = getIdeas(trip.id).find((i) => i.id === ideaId);
  if (!idea) return;
  // A card from Ideas or Considering (Building blocks show every stage
  // on a computer, LUV-100) moves to Decided as it's placed, so "on the
  // calendar" and "Decided" keep meaning the same thing.
  const fromStage = columnKeyForIdea(idea);
  const toDecided = fromStage !== "itinerary" && target.kind !== "sidebar";
  const backToStage = () => updateIdea(trip.id, ideaId, { selected: fromStage !== "ideas", finalized: false });
  if (target.kind === "stay") {
    if (toDecided) updateIdea(trip.id, ideaId, { selected: true, finalized: true });
    saveStayDates(trip, ideaId, target.checkIn, target.checkOut);
    if (toDecided) showToast(`${idea.title} moved to Decided.`);
    return;
  }
  if (target.kind === "sidebar") {
    if (idea.scheduled && idea.scheduled.date) unscheduleIdea(trip.id, ideaId);
    return;
  }
  // Flights, transport and stays go where their dates say, so a drop
  // can't place them; say what will.
  if (AUTO_SCHEDULE_TYPES.includes(idea.activityType)) {
    showToast("Flights and transport go on the calendar from their departure date and time. Click the card to add them.");
    return;
  }
  // Dropped onto a day an All day item covers, arriving from another
  // day: it goes in, and the toast says so with Undo (LUV-101). Moving
  // a card between parts of the same day stays quiet.
  const fromDay = idea.scheduled && idea.scheduled.date ? idea.scheduled.date : null;
  const allDay = target.slot === "allday" || fromDay === target.day ? null : allDayItemOn(trip.id, target.day, ideaId);
  const before = allDay || toDecided ? placementSnapshot(trip.id) : null;
  if (toDecided) updateIdea(trip.id, ideaId, { selected: true, finalized: true });
  if (!placeIdeaOnCalendar(trip.id, ideaId, target.day, target.slot)) {
    if (toDecided) backToStage();
    return;
  }
  if (allDay || toDecided) {
    const bumped = bumpedSince(trip.id, before, ideaId);
    const msg = toDecided
      ? `Placed on ${shortDateLabel(target.day)} · moved to Decided${allDay ? ` · all-day day: ${allDay.title}` : ""}`
      : `Added on an all-day day: ${allDay.title}`;
    showToast(msg, {
      label: "Undo",
      run: () => {
        undoPlacement(trip.id, before, ideaId, bumped);
        if (toDecided) backToStage();
        renderTabContent(getActiveTrip());
        if (openIdeaId === ideaId) refreshIdeaPanel();
      }
    });
  }
}

/* Stretching by the edge */
function calStretchDown(event, ideaId) {
  event.stopPropagation();
  event.preventDefault();
  const trip = getActiveTrip();
  const idea = trip && getIdeas(trip.id).find((i) => i.id === ideaId);
  if (!idea || !idea.scheduled.date) return;
  const allday = idea.scheduled.slot === "allday";
  calStretch = {
    id: ideaId, allday, startDay: idea.scheduled.date,
    startRow: allday ? 0 : REGULAR_SLOT_KEYS.indexOf(idea.scheduled.slot),
    span0: idea.scheduled.span || 1, span: idea.scheduled.span || 1, tripEnd: trip.endDate
  };
  calPointer = { x: event.clientX, y: event.clientY };
  document.body.classList.add(allday ? "is-stretching-x" : "is-stretching-y");
  const card = event.target.closest(".cal-placed-card");
  if (card) card.classList.add("is-stretching");
  showStretchPreview();
  startCalAutoScroll();
}

function updateCalStretch() {
  const s = calStretch;
  const t = calendarTargetAt(calPointer.x, calPointer.y);
  if (t && t.kind === "cell") {
    if (s.allday) {
      if (t.day >= s.startDay && t.day <= s.tripEnd) s.span = daysBetweenDates(s.startDay, t.day) + 1;
    } else if (t.day === s.startDay && REGULAR_SLOT_KEYS.includes(t.slot)) {
      const row = REGULAR_SLOT_KEYS.indexOf(t.slot);
      if (row >= s.startRow) s.span = row - s.startRow + 1;
    }
  }
  showStretchPreview();
}

// Outlines the cells the card will cover when you let go.
function showStretchPreview() {
  const s = calStretch;
  document.querySelectorAll(".stretch-preview").forEach((el) => el.classList.remove("stretch-preview"));
  if (s.allday) {
    scheduledDateRange(s.startDay, s.span).forEach((day) => {
      document.querySelectorAll(`.cal-cell[data-slot="allday"][data-day="${day}"]`).forEach((el) => el.classList.add("stretch-preview"));
    });
  } else {
    for (let r = s.startRow; r < s.startRow + s.span; r++) {
      document.querySelectorAll(`.cal-cell[data-slot="${REGULAR_SLOT_KEYS[r]}"][data-day="${s.startDay}"]`).forEach((el) => el.classList.add("stretch-preview"));
    }
  }
}

function endCalStretch() {
  const s = calStretch;
  calStretch = null;
  stopCalAutoScroll();
  document.body.classList.remove("is-stretching-x", "is-stretching-y");
  document.querySelectorAll(".stretch-preview").forEach((el) => el.classList.remove("stretch-preview"));
  const trip = getActiveTrip();
  if (s.span !== s.span0) {
    // Same overlap rules as everywhere else: a partly covered card goes
    // back to Building blocks; an identical footprint stacks.
    if (s.allday) {
      evictOverlappingAllDayIdeas(trip.id, s.id, scheduledDateRange(s.startDay, s.span));
      scheduleIdea(trip.id, s.id, { date: s.startDay, slot: "allday", span: s.span });
    } else {
      const rows = [];
      for (let r = s.startRow; r < s.startRow + s.span; r++) rows.push(r);
      evictOverlappingRegularSlotIdeas(trip.id, s.id, s.startDay, rows);
      scheduleIdea(trip.id, s.id, { date: s.startDay, slot: REGULAR_SLOT_KEYS[s.startRow], span: s.span });
    }
  }
  renderTabContent(trip);
  if (openIdeaId === s.id) refreshIdeaPanel();
}

/* Auto-scroll: carry a card near the top or bottom of the screen (or
   the sides of the calendar) and it scrolls, faster the closer you get. */
function startCalAutoScroll() {
  if (calAutoScrollRunning) return;
  calAutoScrollRunning = true;
  requestAnimationFrame(calAutoScrollTick);
}
function stopCalAutoScroll() { calAutoScrollRunning = false; }

function calAutoScrollTick() {
  if (!calAutoScrollRunning) return;
  const edge = 70;
  const tabs = document.querySelector(".cal-week-tabs");
  const top = tabs ? tabs.getBoundingClientRect().bottom : 0;
  // The bottom tab bar only covers the screen when it's actually shown
  // (on wide screens the sidebar replaces it, LUV-87).
  const tabBar = document.querySelector(".tab-bar");
  const bottom = window.innerHeight - (tabBar && tabBar.getClientRects().length ? 60 : 0);
  let dy = 0;
  // Over the week tabs or the header, don't scroll: that's where you
  // hold a card to jump to a week, and the two would fight.
  if (calPointer.y < top) dy = 0;
  else if (calPointer.y < top + edge) dy = -Math.ceil((top + edge - calPointer.y) / 6);
  else if (calPointer.y > bottom - edge) dy = Math.ceil((calPointer.y - (bottom - edge)) / 6);
  if (dy) window.scrollBy(0, Math.max(-24, Math.min(24, dy)));
  const wrap = document.querySelector(".calendar-grid-wrap");
  if (wrap && wrap.scrollWidth > wrap.clientWidth) {
    const b = wrap.getBoundingClientRect();
    let dx = 0;
    if (calPointer.x < b.left + 40) dx = -12; else if (calPointer.x > b.right - 40) dx = 12;
    if (dx) wrap.scrollLeft += dx;
  }
  if (dy || calDrag || calStretch || stayStretch) {
    if (calDrag && !calDrag.dropping) updateCalDragTarget();
    else if (calStretch) updateCalStretch();
    else if (stayStretch) updateStayStretch();
  }
  requestAnimationFrame(calAutoScrollTick);
}

document.addEventListener("pointermove", (event) => {
  calPointer = { x: event.clientX, y: event.clientY };
  if (calPress && !calDrag) {
    const moved = Math.hypot(event.clientX - calPress.x, event.clientY - calPress.y);
    if (calPress.touch) { if (moved > 8) { clearTimeout(calPress.holdTimer); calPress = null; } }
    else if (moved > DRAG_START_PX) startCalDrag();
  }
  if (calDrag && !calDrag.dropping) {
    calDrag.x = event.clientX - calDrag.grabX;
    calDrag.y = event.clientY - calDrag.grabY;
    calDrag.vx = event.clientX - calDrag.lastX;
    calDrag.lastX = event.clientX;
    updateCalDragTarget();
  }
  if (calStretch) updateCalStretch();
  if (stayStretch) updateStayStretch();
});

document.addEventListener("pointerup", () => {
  if (calStretch) return endCalStretch();
  if (stayStretch) return endStayStretch();
  if (calDrag) { if (!calDrag.dropping) endCalDrag(); return; }
  if (calPress) {
    clearTimeout(calPress.holdTimer);
    const id = calPress.id;
    calPress = null;
    openCalendarCard(null, id);
  }
});

document.addEventListener("pointercancel", () => {
  if (calPress) { clearTimeout(calPress.holdTimer); calPress = null; }
  if (calStretch) endCalStretch();
  if (stayStretch) endStayStretch();
  if (calDrag && !calDrag.dropping) endCalDrag();
});

document.addEventListener("touchmove", (event) => {
  if (calDrag || calStretch || stayStretch) event.preventDefault();
}, { passive: false });

/* ---- Editable stays (LUV-22 redesign, step 4b-2) ----
   Reverses the old "the Lodging row is hands-off" rule (Luvean, round 2:
   stays should work "like the activities so I can edit the cards and
   days as necessary"). The dates stay the only thing saved: every edit
   here rewrites the stay's checkInDate / checkOutDate, and the calendar
   draws it from those, as before.
   - drag a stay along the Lodging row: it keeps its number of nights.
   - stretch either end: the left edge moves check-in, the right edge
     moves check-out.
   - drop an undated Lodging card from Building blocks onto a night.
   - a drag or stretch can't run past the trip's dates or land on
     another stay (or "Pick one" box). Choosing between overlapping
     stays still works as before: that's done with their dates. */

// Why a stay can't go on these dates, or null when it can. `ideaId` is
// the stay being moved (it doesn't clash with itself).
function stayEditProblem(trip, ideaId, checkIn, checkOut) {
  if (checkOut <= checkIn) return "A stay needs at least one night.";
  if (checkIn < trip.startDate) return "That's before the trip starts.";
  if (checkOut > trip.endDate) return "That runs past the end of the trip.";
  const itinerary = getIdeas(trip.id).filter((i) => columnKeyForIdea(i) === "itinerary" && i.scheduled && i.scheduled.date);
  const { items } = lodgingRowItems(calendarStays(itinerary));
  for (const item of items) {
    if (item.kind === "stay") {
      if (item.stay.idea.id === ideaId) continue;
      if (checkIn < item.stay.checkOut && item.stay.checkIn < checkOut) return `That overlaps ${item.stay.idea.title}.`;
    } else {
      if (item.stays.some((s) => s.idea.id === ideaId)) continue;
      if (checkIn < item.checkOut && item.checkIn < checkOut) return "That overlaps stays you're choosing between.";
    }
  }
  return null;
}

// "2027-07-12" plus n days (n can be negative), as a "YYYY-MM-DD" key.
function addDays(dateKey, n) {
  const d = parseLocalDate(dateKey);
  d.setDate(d.getDate() + n);
  return isoDateKey(d);
}

// Outlines the Lodging cells a stay would cover, in red when it can't go there.
function showStayPreview(checkIn, checkOut, ok) {
  document.querySelectorAll(".stretch-preview, .stretch-preview-bad").forEach((el) => el.classList.remove("stretch-preview", "stretch-preview-bad"));
  scheduledDateRange(checkIn, daysBetweenDates(checkIn, checkOut) + 1).forEach((day) => {
    document.querySelectorAll(`.cal-cell[data-slot="lodging"][data-day="${day}"]`).forEach((el) => el.classList.add(ok ? "stretch-preview" : "stretch-preview-bad"));
  });
}

function saveStayDates(trip, ideaId, checkIn, checkOut) {
  updateIdea(trip.id, ideaId, { checkInDate: checkIn, checkOutDate: checkOut });
}

/* Stretching a stay's ends */
let stayStretch = null;

function calStayStretchDown(event, ideaId, end) {
  event.stopPropagation();
  event.preventDefault();
  const trip = getActiveTrip();
  const idea = trip && getIdeas(trip.id).find((i) => i.id === ideaId);
  if (!idea || !idea.checkInDate || !idea.checkOutDate) return;
  stayStretch = { id: ideaId, end, checkIn: idea.checkInDate, checkOut: idea.checkOutDate, problem: null, changed: false };
  calPointer = { x: event.clientX, y: event.clientY };
  document.body.classList.add("is-stretching-x", "is-dragging-stay");
  const bar = event.target.closest(".cal-placed-card");
  if (bar) bar.classList.add("is-stretching");
  showStayPreview(stayStretch.checkIn, stayStretch.checkOut, true);
  startCalAutoScroll();
}

function updateStayStretch() {
  const s = stayStretch;
  const trip = getActiveTrip();
  const t = calendarTargetAt(calPointer.x, calPointer.y);
  if (t && t.kind === "cell") {
    const idea = getIdeas(trip.id).find((i) => i.id === s.id);
    let checkIn = idea.checkInDate;
    let checkOut = idea.checkOutDate;
    // The left edge moves check-in (check-out stays put); the right edge
    // moves check-out. At least one night either way.
    if (s.end === "in") checkIn = t.day < checkOut ? t.day : addDays(checkOut, -1);
    else checkOut = t.day > checkIn ? t.day : addDays(checkIn, 1);
    s.checkIn = checkIn;
    s.checkOut = checkOut;
    s.problem = stayEditProblem(trip, s.id, checkIn, checkOut);
    s.changed = checkIn !== idea.checkInDate || checkOut !== idea.checkOutDate;
  }
  showStayPreview(s.checkIn, s.checkOut, !s.problem);
}

function endStayStretch() {
  const s = stayStretch;
  stayStretch = null;
  stopCalAutoScroll();
  document.body.classList.remove("is-stretching-x", "is-dragging-stay");
  document.querySelectorAll(".stretch-preview, .stretch-preview-bad").forEach((el) => el.classList.remove("stretch-preview", "stretch-preview-bad"));
  const trip = getActiveTrip();
  if (s.changed) {
    if (s.problem) showToast(s.problem);
    else saveStayDates(trip, s.id, s.checkIn, s.checkOut);
  }
  renderTabContent(trip);
  if (openIdeaId === s.id) refreshIdeaPanel();
}

/* The panel's Nights stepper: one night more or less, by moving
   check-out (check-in stays put). */
function handleStayNights(change) {
  const trip = getActiveTrip();
  const idea = getIdeas(trip.id).find((i) => i.id === openIdeaId);
  if (!idea || !idea.checkInDate || !idea.checkOutDate) return;
  const checkOut = addDays(idea.checkOutDate, change);
  const problem = stayEditProblem(trip, idea.id, idea.checkInDate, checkOut);
  if (problem) { showToast(problem); return; }
  saveStayDates(trip, idea.id, idea.checkInDate, checkOut);
  refreshIdeaPanel();
  renderTabContent(trip);
}

function stayPanelHtml(trip, idea) {
  if (!idea.checkInDate || !idea.checkOutDate || idea.checkOutDate <= idea.checkInDate) {
    return `<div class="cal-panel-locked">${boardIconSvg("i-bed")}<span>Add check-in and check-out dates below, or drag this card from Building blocks onto a night.</span></div>`;
  }
  const nights = daysBetweenDates(idea.checkInDate, idea.checkOutDate);
  const canGrow = !stayEditProblem(trip, idea.id, idea.checkInDate, addDays(idea.checkOutDate, 1));
  return `
    <div class="pf"><span>Nights</span>
      <div class="stepper">
        <button type="button" aria-label="One night fewer" ${nights > 1 ? `onclick="handleStayNights(-1)"` : "disabled"}>&minus;</button>
        <span>${nights} ${nights === 1 ? "night" : "nights"}</span>
        <button type="button" aria-label="One more night" ${canGrow ? `onclick="handleStayNights(1)"` : "disabled"}>+</button>
      </div>
    </div>
    <p class="muted small pf-note">Drag the stay along the Lodging row to move it, or stretch either end. Changing check-in below keeps check-out where it is.</p>`;
}

/* ---- Length in the side panel ---- */
// One step longer or shorter, for the panel's Length - and + (the same
// result as stretching the card's edge by one cell).
function handleExtendScheduled(tripId, ideaId) {
  const idea = getIdeas(tripId).find((i) => i.id === ideaId);
  const trip = getActiveTrip();
  if (!idea || !trip || !idea.scheduled.date) return;
  const span = idea.scheduled.span || 1;

  if (idea.scheduled.slot === "allday") {
    if (!canExtendAllDay(idea, parseLocalDate(trip.endDate))) return;
    const newDays = scheduledDateRange(idea.scheduled.date, span + 1);
    evictOverlappingAllDayIdeas(tripId, ideaId, newDays);
    scheduleIdea(tripId, ideaId, { date: idea.scheduled.date, slot: "allday", span: span + 1 });
  } else {
    if (!canExtendSlot(idea)) return;
    const startRow = REGULAR_SLOT_KEYS.indexOf(idea.scheduled.slot);
    const newRows = [];
    for (let i = 0; i < span + 1; i++) newRows.push(startRow + i);
    evictOverlappingRegularSlotIdeas(tripId, ideaId, idea.scheduled.date, newRows);
    scheduleIdea(tripId, ideaId, { date: idea.scheduled.date, slot: idea.scheduled.slot, span: span + 1 });
  }
  renderTabContent(getActiveTrip());
}

function handleShrinkScheduled(tripId, ideaId) {
  const idea = getIdeas(tripId).find((i) => i.id === ideaId);
  if (!idea || !idea.scheduled.date) return;
  const span = idea.scheduled.span || 1;
  if (span <= 1) return;
  scheduleIdea(tripId, ideaId, { date: idea.scheduled.date, slot: idea.scheduled.slot, span: span - 1 });
  renderTabContent(getActiveTrip());
}

function handleUnscheduleIdea(tripId, ideaId) {
  unscheduleIdea(tripId, ideaId);
  renderTabContent(getActiveTrip());
}

/* ----------------------------- Packing tab ----------------------------- */

function packingTabHtml(trip) {
  const items = getPackingItems(trip.id);
  const byCategory = groupBy(items, (i) => i.category || "General");

  const sections = Object.keys(byCategory)
    .sort()
    .map((cat) => {
      const rows = byCategory[cat]
        .map(
          (i) => `
        <label class="check-row">
          <input type="checkbox" ${i.checked ? "checked" : ""} onchange="handleTogglePacking('${trip.id}', '${i.id}')" />
          <span class="${i.checked ? "checked-text" : ""}">${escapeHtml(i.text)}</span>
          <button class="icon-btn danger" type="button" onclick="handleDeletePacking('${trip.id}', '${i.id}')" aria-label="Delete">&times;</button>
        </label>`
        )
        .join("");
      return `<div class="card"><h2>${escapeHtml(cat)}</h2>${rows}</div>`;
    })
    .join("");

  const packed = items.filter((i) => i.checked).length;

  return `
    ${items.length ? `<p class="muted small">${packed} / ${items.length} packed</p>` : ""}
    ${items.length ? sections : emptyStateHtml("No packing items yet. Add some below.")}
    <form class="card form" onsubmit="handleAddPacking(event, '${trip.id}')">
      <h2>Add packing item</h2>
      <div class="row">
        <label>Item
          <input name="text" type="text" placeholder="e.g. Passport" required />
        </label>
        <label>Category
          <input name="category" type="text" placeholder="e.g. Documents" />
        </label>
      </div>
      <button class="primary" type="submit">Add item</button>
    </form>
  `;
}

function handleAddPacking(event, tripId) {
  event.preventDefault();
  const form = event.target;
  addPackingItem(tripId, form.text.value.trim(), form.category.value.trim());
  renderTabContent(getActiveTrip());
}

function handleTogglePacking(tripId, itemId) {
  togglePackingItem(tripId, itemId);
  renderTabContent(getActiveTrip());
}

function handleDeletePacking(tripId, itemId) {
  deletePackingItem(tripId, itemId);
  renderTabContent(getActiveTrip());
}

/* ----------------------------- Budget tab ------------------------------ */

function budgetTabHtml(trip) {
  const items = getBudgetItems(trip.id);
  const total = items.reduce((sum, i) => sum + (parseFloat(i.amount) || 0), 0);

  const rows = items
    .map(
      (i) => `
      <div class="card list-row">
        <div>
          <div class="row-title">${escapeHtml(i.description)}</div>
          <div class="muted small">${escapeHtml(i.category || "")} ${i.date ? "&middot; " + formatDate(i.date) : ""}</div>
        </div>
        <div class="row-right">
          <span class="amount">${formatAmount(i.amount, i.currency)}</span>
          <button class="icon-btn danger" onclick="handleDeleteBudget('${trip.id}', '${i.id}')" aria-label="Delete">&times;</button>
        </div>
      </div>`
    )
    .join("");

  return `
    <div class="card total-card">
      <span>Total spent</span>
      <span class="total-amount">${formatAmount(total, items[0]?.currency)}</span>
    </div>
    ${items.length ? rows : emptyStateHtml("No expenses logged yet.")}
    <form class="card form" onsubmit="handleAddBudget(event, '${trip.id}')">
      <h2>Log an expense</h2>
      <label>Description
        <input name="description" type="text" placeholder="e.g. Hotel deposit" required />
      </label>
      <div class="row">
        <label>Amount
          <input name="amount" type="number" step="0.01" placeholder="0.00" required />
        </label>
        <label>Currency
          <input name="currency" type="text" placeholder="USD" maxlength="6" />
        </label>
      </div>
      <div class="row">
        <label>Category
          <input name="category" type="text" placeholder="e.g. Lodging" />
        </label>
        <label>Date
          <input name="date" type="date" />
        </label>
      </div>
      <button class="primary" type="submit">Add expense</button>
    </form>
  `;
}

function handleAddBudget(event, tripId) {
  event.preventDefault();
  const form = event.target;
  addBudgetItem(tripId, {
    description: form.description.value.trim(),
    amount: form.amount.value,
    currency: form.currency.value.trim().toUpperCase(),
    category: form.category.value.trim(),
    date: form.date.value
  });
  renderTabContent(getActiveTrip());
}

function handleDeleteBudget(tripId, itemId) {
  deleteBudgetItem(tripId, itemId);
  renderTabContent(getActiveTrip());
}

/* ------------------------------ Notes tab ------------------------------- */
// Used for confirmation numbers, passport/visa reminders, insurance info, etc.

function notesTabHtml(trip) {
  const notes = getNotes(trip.id);
  const rows = notes
    .map(
      (n) => `
      <div class="card list-row">
        <div>
          <div class="row-title">${escapeHtml(n.title)}</div>
          <div class="small note-body">${escapeHtml(n.body)}</div>
        </div>
        <button class="icon-btn danger" onclick="handleDeleteNote('${trip.id}', '${n.id}')" aria-label="Delete">&times;</button>
      </div>`
    )
    .join("");

  return `
    ${notes.length ? rows : emptyStateHtml("No notes yet. Good things to save here: confirmation numbers, passport/visa expiry dates, insurance policy numbers, emergency contacts.")}
    <form class="card form" onsubmit="handleAddNote(event, '${trip.id}')">
      <h2>Add a note</h2>
      <label>Title
        <input name="title" type="text" placeholder="e.g. Passport expiry" required />
      </label>
      <label>Details
        <textarea name="body" placeholder="e.g. Expires 2029-03-14" required></textarea>
      </label>
      <button class="primary" type="submit">Save note</button>
    </form>
  `;
}

function handleAddNote(event, tripId) {
  event.preventDefault();
  const form = event.target;
  addNote(tripId, { title: form.title.value.trim(), body: form.body.value.trim() });
  renderTabContent(getActiveTrip());
}

function handleDeleteNote(tripId, noteId) {
  deleteNote(tripId, noteId);
  renderTabContent(getActiveTrip());
}

/* ------------------------------- Helpers -------------------------------- */

function emptyStateHtml(text) {
  return `<p class="muted empty-state">${escapeHtml(text)}</p>`;
}

function groupBy(arr, keyFn) {
  return arr.reduce((acc, item) => {
    const key = keyFn(item);
    (acc[key] = acc[key] || []).push(item);
    return acc;
  }, {});
}

function formatDate(dateStr) {
  if (!dateStr) return "";
  const d = new Date(dateStr + "T00:00:00");
  if (isNaN(d)) return dateStr;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatDateRange(start, end) {
  if (!start && !end) return "";
  if (start && end) return `&middot; ${formatDate(start)} - ${formatDate(end)}`;
  return `&middot; ${formatDate(start || end)}`;
}

function formatAmount(amount, currency) {
  const num = parseFloat(amount) || 0;
  return `${num.toFixed(2)} ${currency || ""}`.trim();
}

// Prevents anything typed into a form (like a trip name) from being
// interpreted as HTML/JS when we drop it into innerHTML later.
function escapeHtml(str) {
  if (str === undefined || str === null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/* -------------------------------- Boot ----------------------------------- */

// Clicking anywhere outside an open calendar popover closes it.
// Clicks on the card that opened it already stopPropagation()'d
// before this can fire. Clicks INSIDE the popover itself (typing into
// a field, clicking a label) must NOT close it - only the explicit
// close button, or a genuine click elsewhere, should.
document.addEventListener("click", (event) => {
  if (!isCalendarPopoverOpen()) return;
  if (event.target.closest("#cal-edit-popover")) return;
  handleCloseCalendarPopover();
});

document.addEventListener("DOMContentLoaded", () => {
  render();

  // Register the service worker so the app keeps working with no signal.
  // This is what makes "Add to Home Screen" behave like a real offline app.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch((err) => {
      console.error("Service worker registration failed:", err);
    });
  }
});
