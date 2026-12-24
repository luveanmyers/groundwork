/*
  Mockup only (LUV-112). Runs the real app with a sample trip, no sign-in
  and nothing saved, then replaces a few of its functions with the
  proposed phone Planning. ?v=now|a|b picks the version and &when=trip
  puts today inside the trip.
*/
const MK = new URLSearchParams(location.search);
const MK_V = MK.get("v") || "a";
const MK_ADD = MK.get("add") || "row";       // where + lives: row | list | tab
const MK_STAGE = MK.get("stage") || "menu"; // picked: menu (also tried: title | block | bar)

// Nothing is kept: settings live in memory, and saves go nowhere.
let mkSettings = { planningKeysTipSeen: true };
loadDeviceSettings = () => mkSettings;
saveDeviceSettings = (s) => { mkSettings = s; };
remote = () => {};
window.setoutGeocode = { locate: async () => null, locateAllPending: () => {}, findCentre: async () => ({ lat: 56.8, lng: -4.8 }) };

/* ---- Sample trip ---- */
const mkIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const mkStart = MK.get("when") === "trip" ? (() => { const d = new Date(); d.setDate(d.getDate() - 5); return d; })() : new Date(2027, 6, 8);
const mkDay = (n) => { const d = new Date(mkStart); d.setDate(d.getDate() + n); return mkIso(d); };
const MK_PLACES = { Athens: [37.972, 23.728], Edinburgh: [55.950, -3.188], Skye: [57.413, -6.196], Glencoe: [56.682, -5.102], Inverness: [57.478, -4.225] };
let mkN = 0;
function mkCard(title, type, region, stage, extra = {}) {
  const p = MK_PLACES[region] || MK_PLACES.Edinburgh, n = ++mkN, off = [(n * 7 % 5 - 2) * 0.012, (n * 3 % 5 - 2) * 0.02];
  return { id: `c${String(n).padStart(2, "0")}`, title, description: "", link: "", region, activityType: type, category: null, tags: [], style: "none",
    urgent: false, urgencyNotes: "", reservationNeeded: false, reserved: false, confirmationInfo: "", from: "", to: "", departureDate: "", departureTime: "",
    arrivalDate: "", arrivalTime: "", checkInDate: "", checkOutDate: "", checkInTime: "", checkOutTime: "", reservationTime: "",
    scheduled: { date: null, slot: null, span: 1 }, selected: stage !== "ideas", finalized: stage === "itinerary",
    location: { placeName: "", lat: p[0] + off[0], lng: p[1] + off[1], geocodeStatus: "success", precision: "place" }, ...extra };
}
const at = (day, slot, span = 1) => ({ scheduled: { date: mkDay(day), slot, span } });
const MK_CARDS = [
  mkCard("Philadelphia to Athens", "flight", "Athens", "itinerary", { from: "Philadelphia", to: "Athens",  fromLocation: { lat: 39.872, lng: -75.241, geocodeStatus: "success" }, toLocation: { lat: 37.936, lng: 23.947, geocodeStatus: "success" }, departureDate: mkDay(0), departureTime: "17:30", arrivalDate: mkDay(1), arrivalTime: "10:15", reservationNeeded: true, reserved: true }),
  mkCard("Hotel in Plaka", "lodging", "Athens", "itinerary", { checkInDate: mkDay(1), checkOutDate: mkDay(4), reservationNeeded: true, reserved: true }),
  mkCard("Acropolis at opening", "culture", "Athens", "itinerary", { ...at(2, "morning"), reservationNeeded: true, reserved: true, reservationTime: "08:00" }),
  mkCard("Lunch in Koukaki", "food", "Athens", "itinerary", at(2, "midday")),
  mkCard("Athens to Edinburgh", "flight", "Edinburgh", "itinerary", { from: "Athens", to: "Edinburgh", fromLocation: { lat: 37.936, lng: 23.947, geocodeStatus: "success" }, toLocation: { lat: 55.950, lng: -3.372, geocodeStatus: "success" }, departureDate: mkDay(4), departureTime: "09:40", arrivalDate: mkDay(4), arrivalTime: "14:10" }),
  mkCard("Edinburgh Old Town hotel", "lodging", "Edinburgh", "itinerary", { checkInDate: mkDay(4), checkOutDate: mkDay(6) }),
  mkCard("Arthur's Seat", "outdoors", "Edinburgh", "itinerary", at(5, "morning")),
  mkCard("National Museum of Scotland", "culture", "Edinburgh", "itinerary", at(5, "afternoon")),
  mkCard("Dinner in Leith", "food", "Edinburgh", "itinerary", { ...at(5, "evening"), reservationNeeded: true, reservationTime: "19:30" }),
  mkCard("Guesthouse on Skye", "lodging", "Skye", "itinerary", { checkInDate: mkDay(7), checkOutDate: mkDay(10), reservationNeeded: true, reserved: true }),
  mkCard("Old Man of Storr", "outdoors", "Skye", "itinerary"),
  mkCard("Boat trip to Loch Coruisk", "outdoors", "Skye", "itinerary", { reservationNeeded: true }),
  mkCard("Glencoe viewpoints", "exploring", "Glencoe", "plan"),
  mkCard("Whisky distillery tour", "food", "Skye", "plan", { reservationNeeded: true }),
  mkCard("Royal Yacht Britannia", "culture", "Edinburgh", "plan"),
  mkCard("Fairy Pools", "outdoors", "Skye", "plan"),
  mkCard("Loch Ness by kayak", "outdoors", "Inverness", "ideas"),
  mkCard("Rooftop bar with a view", "food", "Athens", "ideas"),
  mkCard("Thermal spa in Vouliagmeni", "wellness", "Athens", "ideas"),
  mkCard("Culloden Battlefield", "culture", "Inverness", "ideas"),
  mkCard("Dean Village walk", "exploring", "Edinburgh", "ideas")
];
const MK_TRIP = { id: "mk", name: "Athens + Scotland", destination: "Greece and Scotland", startDate: mkDay(0), endDate: mkDay(13), memberEmails: ["luvean@example.com", "dave@example.com"], createdBy: "luvean@example.com", schemaVersion: 1,
  dayLocations: Object.fromEntries([...Array(14)].map((_, i) => [mkDay(i), i < 4 ? "Athens" : i < 7 ? "Edinburgh" : i < 11 ? "Skye" : "Inverness"])) };

function mkBoot() {
  setSyncUser({ uid: "mk", email: "luvean@example.com" });
  applyRemoteTrips([MK_TRIP]);
  applyRemoteList("mk", "ideas", MK_CARDS);
  ["packing", "budget", "notes"].forEach((l) => applyRemoteList("mk", l, []));
  markSyncReady();
  setActiveTrip("mk");
  currentScreen = "trip";
  if (typeof syncStatus !== "undefined") syncStatus = MK.get("sync") || "synced";
  phoneDay = mkDay(5);
  if (typeof mkStartView === "function") mkStartView();
  handleAuthChange({ uid: "mk", email: "luvean@example.com", displayName: "Luvean" });
}

/* ==== The proposal ==== */
const MK_NEW = MK_V !== "now";
const mkPhone = () => window.innerWidth <= 640;
// Phones and upright tablets: anything narrower than the sidebar layout.
const mkNarrow = () => window.innerWidth < 1024;
const mkOnMap = () => isPlanningTab(currentTab) && planningView() === "map";
document.documentElement.dataset.v = MK_V;
document.documentElement.dataset.stage = MK_STAGE;
document.documentElement.dataset.add = MK_ADD;
const MK_HD = MK.get("hd") || "sheet";       // header: icons | sheet
document.documentElement.dataset.hd = MK_HD;
let mkFiltersOpen = false, mkSheetFresh = false;

if (MK_NEW) {
  // Tablets held upright: the computer's Planning row, with the bottom tabs.
  isPlanningDesktop = () => window.innerWidth > 640;

  /* ---- The shared filter, as a sheet from the bottom ---- */
  window.mkOpenFilters = () => { mkFiltersOpen = true; mkSheetFresh = true; renderTabContent(getActiveTrip()); };
  window.mkCloseFilters = () => { mkFiltersOpen = false; renderTabContent(getActiveTrip()); };
  const mkFilterButton = () => {
    const n = activeIdeaFilterCount();
    return `<button type="button" class="head-icon-btn ${n ? "is-active" : ""}" onclick="mkOpenFilters()" aria-label="Filters${n ? ` (${n} on)` : ""}">${boardIconSvg("i-filter")}${n ? `<span class="filter-count">${n}</span>` : ""}</button>`;
  };
  const mkAddButton = () => `<button type="button" class="head-icon-btn is-add" onclick="handleAddIdeaButton()" aria-label="Add idea">${boardIconSvg("i-plus")}</button>`;
  // Round 2: Today's floating + covered the page, so it moves.
  /* ---- Round 6: one stage choice for Board, Map and Calendar ----
     The same button everywhere, starting on All stages. It writes to
     ideaFilters.stages, the shared filter the computer already uses, so
     a choice made in one view holds in the others. Region, category and
     reservation stay in Filters.
     On the calendar, stage only decides which cards Building blocks
     offers. Everything already on the calendar is Decided, so fading by
     stage would gray out the whole trip. */
  let mkMenuOpen = false;
  mapStagesFor = () => [];
  const mkNoStage = (fn) => {
    const keep = ideaFilters.stages;
    ideaFilters.stages = [];
    try { return fn(); } finally { ideaFilters.stages = keep; }
  };
  const mkAsNarrow = (fn) => {
    const keep = isPlanningDesktop;
    isPlanningDesktop = () => false;
    try { return fn(); } finally { isPlanningDesktop = keep; }
  };
  const count0 = activeIdeaFilterCount;
  activeIdeaFilterCount = () => mkNoStage(count0);
  isAnyIdeaFilterActive = () => activeIdeaFilterCount() > 0 || ideaFilters.stages.length > 0;
  const apply0 = applyIdeaFilters;
  applyIdeaFilters = (ideas) => {
    const placed = currentTab === "itinerary" && ideas.length === 1 && ideas[0].scheduled && ideas[0].scheduled.date;
    return placed ? mkNoStage(() => apply0(ideas)) : apply0(ideas);
  };
  const mkClear = () => { ideaFilters = { ...defaultIdeaFilters(), stages: ideaFilters.stages }; renderTabContent(getActiveTrip()); };
  handleClearIdeaFilters = mkClear;
  const chips0 = filterChipsHtml;
  filterChipsHtml = () => mkNoStage(chips0);
  const filterPop0 = ideaFilterPopoverHtml;
  ideaFilterPopoverHtml = (ideas) => mkAsNarrow(() => filterPop0(ideas));

  const mkStageBar = (trip, where, pool) => {
    const ideas = mkNoStage(() => apply0(pool || getIdeas(trip.id)));
    const on = KANBAN_COLUMN_ORDER.filter((k) => ideaFilters.stages.includes(k));
    const n = (k) => ideas.filter((i) => columnKeyForIdea(i) === k).length;
    const dot = (k) => `<span class="kanban-column-dot" style="background:${KANBAN_COLUMN_DOTS[k]}"></span>`;
    const label = !on.length ? "All stages" : on.length > 1 && where === "row" ? `${on.length} stages` : on.map((k) => KANBAN_COLUMN_LABELS[k]).join(" + ");
    const total = on.length ? on.reduce((a, k) => a + n(k), 0) : ideas.length;
    const row = (k, text, sel, c) => `<button type="button" role="option" aria-selected="${sel}" onclick="mkPickStage('${k}')">${k === "all" ? "" : dot(k)}${text}<b>${c}</b>${sel ? boardIconSvg("i-check") : "<i></i>"}</button>`;
    return `
      <div class="mk-stagebar in-${where}"><button type="button" class="mk-stagebtn" id="mk-stagebtn" onclick="mkStageMenu()" aria-haspopup="listbox" aria-expanded="${mkMenuOpen}">${on.map(dot).join("")}${label}<b>${total}</b>${boardIconSvg("i-chevron")}</button>
        <div class="mk-stagemenu" id="mk-stagemenu" role="listbox" aria-multiselectable="true" ${mkMenuOpen ? "" : "hidden"}>${row("all", "All stages", !on.length, ideas.length)}${KANBAN_COLUMN_ORDER.map((k) => row(k, KANBAN_COLUMN_LABELS[k], on.includes(k), n(k))).join("")}</div></div>`;
  };
  // All stands alone; stages combine; picking all three is All again.
  window.mkPickStage = (key) => {
    let on = ideaFilters.stages;
    on = key === "all" ? [] : on.includes(key) ? on.filter((k) => k !== key) : [...on, key];
    ideaFilters.stages = on.length === 3 ? [] : on;
    if (mkOnMap() && window.setoutMap) window.setoutMap.refitNextDraw();
    renderTabContent(getActiveTrip());
  };
  window.mkStageMenu = (open) => {
    const menu = document.getElementById("mk-stagemenu"), btn = document.getElementById("mk-stagebtn");
    if (!menu) { mkMenuOpen = false; return; }
    menu.hidden = open === undefined ? !menu.hidden : !open;
    mkMenuOpen = !menu.hidden;
    btn.setAttribute("aria-expanded", mkMenuOpen);
  };
  // Capture, because Google's map keeps its own taps to itself.
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest(".mk-stagebar")) mkStageMenu(false); }, true);

  // The phone board: one list, with a heading for each stage showing.
  phoneStagesHtml = (trip, ideas) => {
    const show = KANBAN_COLUMN_ORDER.filter((k) => !ideaFilters.stages.length || ideaFilters.stages.includes(k));
    return `${mkStageBar(trip, "board")}<div class="mk-list">${show.map((k) => {
      const cards = sortColumnIdeas(k, ideas.filter((i) => columnKeyForIdea(i) === k));
      return `<section><h2 class="mk-sec"><span class="kanban-column-dot" style="background:${KANBAN_COLUMN_DOTS[k]}"></span>${KANBAN_COLUMN_LABELS[k]}<b>${cards.length}</b></h2>
        ${cards.map((i) => kanbanCardHtml(trip, i, k)).join("") || `<p class="mk-none">${activeIdeaFilterCount() ? "No cards match the filters." : PHONE_EMPTY_TEXT[k]}</p>`}</section>`;
    }).join("")}</div>`;
  };
  const mapView0 = mapViewHtml;
  mapViewHtml = (ideas) => {
    if (MK_V !== "a" || !mkNarrow()) return mapView0(ideas);
    return (mkPhone() ? mkStageBar(getActiveTrip(), "map") : "") + mkAsNarrow(() => mapView0(ideas));
  };
  // On a tablet it sits in the row, in the same place for all three views.
  const toolbar0 = planningToolbarHtml;
  planningToolbarHtml = (trip) => {
    const add = planningView() !== "map" || !mkNarrow() ? "" : `<div class="add-wrap">
        <button type="button" class="pill-btn" onclick="event.stopPropagation(); handleAddIdeaButton()" aria-expanded="${isMapQuickAddOpen}">${boardIconSvg("i-plus")}Add idea</button>
        ${isMapQuickAddOpen ? `<div class="add-popover" role="dialog" aria-label="Add an idea">${quickAddFormHtml("qa-map-input")}<p class="muted small">Press Enter to add it to Ideas. The pin drops once the map finds the place.</p></div>` : ""}
      </div>`;
    return toolbar0(trip).replace('<div class="filter-wrap">', `${add}${mkStageBar(trip, "row")}<div class="filter-wrap">`)
      + (isMapQuickAddOpen ? `<div class="filter-overlay" onclick="closeQuickAdd()"></div>` : "");
  };
  // Scrolling down the cards hides the stage line; scrolling back up a
  // little brings it back, without going all the way to the top.
  let mkLastY = 0;
  window.addEventListener("scroll", () => {
    const y = window.scrollY, dy = y - mkLastY;
    if (Math.abs(dy) < 6) return;
    mkLastY = y;
    const header = document.querySelector(".app-header");
    document.body.classList.toggle("mk-tuck", dy > 0 && !!header && y > header.offsetHeight);
    if (dy > 0) mkStageMenu(false);
  }, { passive: true });

  const mkAddTodayButton = () => `<button type="button" class="head-icon-btn is-add" onclick="openTodaySheet('add')" aria-label="Add to this day">${boardIconSvg("i-plus")}</button>`;
  // The + in the tab bar adds whatever the page you're on holds.
  window.mkTabAdd = () => {
    const trip = getActiveTrip();
    if (currentTab === "ideas") return handleAddIdeaButton();
    if (currentTab === "itinerary") return showTodayView(trip) ? openTodaySheet("add") : openPhoneBlocks(null);
    const input = document.querySelector("#tab-content form input:not([type=checkbox])");
    if (input) { input.scrollIntoView({ block: "center" }); input.focus({ preventScroll: true }); }
  };
  const today0 = todayViewHtml;
  todayViewHtml = (trip, cal) => {
    const box = document.createElement("div");
    box.innerHTML = today0(trip, cal);
    if (MK_V !== "a") return box.innerHTML;
    box.querySelector(".od-fab").remove();
    if (MK_ADD === "list") {
      const lines = box.querySelectorAll(".od-line");
      lines[lines.length - 1].insertAdjacentHTML("afterend", `<button type="button" class="pd-slot mk-addline" onclick="openTodaySheet('add')">+ Add to ${todayDay === localTodayKey() ? "today" : "this day"}</button>`);
    }
    return box.innerHTML;
  };
  const mkFilterSheet = (trip) => {
    if (!mkFiltersOpen) return "";
    const all = getIdeas(trip.id), shown = applyIdeaFilters(all).length;
    const chip = (on, click, label, dot) => `<button type="button" class="mk-chip${on ? " on" : ""}" aria-pressed="${on}" onclick="${click}">${dot ? `<span class="kanban-column-dot" style="background:${dot}"></span>` : ""}${escapeHtml(label)}</button>`;
    // Tapping the chip that's on turns it back off, so there's no "All" chip.
    const one = (key, value, label) => chip(ideaFilters[key] === value, `handleIdeaFilterChange('${key}', '${ideaFilters[key] === value ? "all" : value}')`, label);
    const types = [...new Set(all.map((i) => i.activityType))];
    const regions = [...new Set(all.map((i) => i.region).filter(Boolean))].sort();
    const group = (title, chips) => `<div class="mk-fg"><h4>${title}</h4><div class="mk-chips">${chips}</div></div>`;
    const html = `
      <div class="pd-sheet-back${mkSheetFresh ? "" : " mk-still"}" data-swipe-scrim onclick="swipeCloseFrom(this)"></div>
      <div class="pd-sheet mk-filters${mkSheetFresh ? "" : " mk-still"}" role="dialog" aria-label="Filters" data-swipe-close="mkCloseFilters">
        <div class="pd-grab" aria-hidden="true"></div>
        <h3>Filters</h3>
        ${group("Region", regions.map((r) => one("region", r, r)).join(""))}
        ${group("Category", types.map((t) => one("activityType", t, activityTypeLabel(t))).join(""))}
        ${group("Reservation", [["needs_reservation", "Needs reservation"], ["reserved", "Reserved"], ["not_needed", "Not needed"]].map(([v, l]) => one("reservation", v, l)).join(""))}
        <div class="mk-ffoot"><button type="button" class="mk-clear" onclick="handleClearIdeaFilters()" ${activeIdeaFilterCount() ? "" : "disabled"}>Clear all</button>
        <button type="button" class="mk-done" onclick="slideClosed(this.closest('.pd-sheet'))">Show ${shown} ${shown === 1 ? "card" : "cards"}</button></div>
      </div>`;
    mkSheetFresh = false;
    return html;
  };

  /* ---- Version A: one row with the view switch ---- */
  const mkRow = (trip) => {
    if (MK_V !== "a" || !mkPhone()) return "";
    const view = planningView();
    const today = view === "cal" && showTodayView(trip);
    return `
      <div class="mk-row" id="mk-row">
        <div class="mk-switch" role="tablist" aria-label="Planning view">${PLANNING_VIEWS.map(([k, label]) => `<button type="button" role="tab" class="${k === view ? "on" : ""}" aria-selected="${k === view}" onclick="mkSwitch('${k}')">${label}</button>`).join("")}</div>
        <div class="mk-acts">${MK_ADD === "tab" ? "" : view !== "cal" ? mkAddButton() : today && MK_ADD === "row" ? mkAddTodayButton() : ""}${today ? "" : mkFilterButton()}</div>
      </div>`;
  };
  // Changing view keeps the switch where your thumb is: if the trip
  // header had scrolled away, it stays away.
  window.mkSwitch = (view) => {
    const h = document.querySelector(".app-header").offsetHeight;
    const y = window.scrollY;
    setPlanningView(view);
    window.scrollTo(0, Math.min(y, h));
  };

  const ideasTab0 = ideasTabHtml;
  ideasTabHtml = (trip) => (mkPhone() ? mkRow(trip) + ideasTab0(trip) + mkFilterSheet(trip) : ideasTab0(trip));
  const itinTab0 = itineraryTabHtml;
  itineraryTabHtml = (trip) => (mkPhone() ? mkRow(trip) + itinTab0(trip) + mkFilterSheet(trip) : itinTab0(trip));
  if (MK_V === "a") { const pill0 = ideasViewPillHtml; ideasViewPillHtml = () => (mkPhone() ? "" : pill0()); }

  // Version B keeps Filters and + in the header, on the Calendar too.
  renderIdeasHeadActs = (trip) => {
    const slot = document.getElementById("ideas-head-acts");
    if (!slot) return;
    const on = MK_V === "b" && mkPhone() && isPlanningTab(currentTab) && !(currentTab === "itinerary" && showTodayView(trip));
    slot.innerHTML = on ? mkFilterButton() + (currentTab === "ideas" ? mkAddButton() : "") : "";
    const row = document.querySelector(".app-header .header-meta-row");
    if (row) slot.style.top = `${row.offsetTop + row.offsetHeight / 2 - 20}px`;
  };

  /* ---- Round 5: a one-line header, and no menu ----
     Everything in the menu is on Home already, or in Sync and account.
     "icons": Edit, Share and sync as icons, top right.
     "sheet": tapping the trip's name opens them; sync only shows up in
     the header when something hasn't synced. */
  let mkTripOpen = false;
  const mkCloud = (state) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 7.2 9.1 4.7 4.7 0 0 0 7 18.5z"/>${state === "synced" ? `<path d="m9.4 13.6 2 2 3.6-3.8"/>` : state === "offline" ? `<path d="M4 4l16 17"/>` : `<path d="M12 11.4v2.4l1.6 1"/>`}</svg>`;
  const mkDates = (t) => {
    const a = parseLocalDate(t.startDate), b = parseLocalDate(t.endDate), m = (d) => d.toLocaleDateString("en-US", { month: "short" });
    return `${m(a)} ${a.getDate()} – ${m(a) === m(b) ? "" : m(b) + " "}${b.getDate()}, ${b.getFullYear()}`;
  };
  window.mkTripSheet = (open) => { mkTripOpen = open; renderTripScreen(getActiveTrip()); };
  window.mkCloseTrip = () => mkTripSheet(false);
  window.mkTripGo = (fn) => { mkTripOpen = false; fn(); };
  const mkHeader = (trip) => {
    const others = (trip.memberEmails || []).length - 1;
    const back = `<button type="button" class="mk-back" onclick="goHome()" aria-label="All trips"><i></i></button>`;
    const name = `<span class="mk-name">${escapeHtml(trip.name)}</span>`;
    const sync = SYNC_STATUS_LABELS[syncStatus];
    const header = document.querySelector(".app-header");
    header.classList.add("mk-hd");
    header.innerHTML = MK_HD === "icons" ? `${back}
      <div class="mk-title"><h1>${name}</h1><small>${mkDates(trip)}</small></div>
      <button type="button" class="mk-ic" onclick="openEditTripPanel()" aria-label="Edit trip">${pencilIconSvg()}</button>
      <button type="button" class="mk-ic" onclick="openSharePanel()" aria-label="${others ? `Shared with ${others}` : "Share"}">${peopleIconSvg()}${others ? `<b>${others}</b>` : ""}</button>
      <button type="button" class="mk-ic ${syncStatus}" onclick="openAccountPanel()" aria-label="${sync.replace("&hellip;", "")}. Sync and account">${mkCloud(syncStatus)}</button>`
    : `${back}
      <h1 class="mk-title"><button type="button" onclick="mkTripSheet(true)" aria-haspopup="dialog">${name}${boardIconSvg("i-chevron")}</button></h1>
      ${syncStatus === "synced" ? "" : `<button type="button" class="mk-syncpill" onclick="openAccountPanel()">${mkCloud(syncStatus)}${sync}</button>`}`;
    document.documentElement.style.setProperty("--header-h", `${header.offsetHeight}px`);
    if (mkTripOpen) header.insertAdjacentHTML("afterend", `
      <div class="pd-sheet-back" data-swipe-scrim onclick="swipeCloseFrom(this)"></div>
      <div class="pd-sheet mk-tripsheet" role="dialog" aria-label="Trip details" data-swipe-close="mkCloseTrip">
        <div class="pd-grab" aria-hidden="true"></div>
        <h3>${escapeHtml(trip.name)}</h3><p class="pd-hint">${escapeHtml(trip.destination)} · ${mkDates(trip)}</p>
        <button type="button" onclick="mkTripGo(openEditTripPanel)">${pencilIconSvg()}<span>Edit trip<small>Name, places and dates</small></span></button>
        <button type="button" onclick="mkTripGo(openSharePanel)">${peopleIconSvg()}<span>${others ? "Shared with " + others : "Share this trip"}<small>${others ? "See who's on it, or add someone" : "Plan it with someone"}</small></span></button>
        <button type="button" onclick="mkTripGo(openAccountPanel)">${mkCloud(syncStatus)}<span>${sync}<small>Sync details and sign out</small></span></button>
      </div>`);
  };
  // The map runs edge to edge, down to the tab bar.
  const sizeMap0 = sizePhoneMap;
  sizePhoneMap = () => {
    if (MK_V !== "a") return sizeMap0();
    const map = document.querySelector(".mv-map"), bar = document.querySelector(".tab-bar");
    if (map) map.style.height = `${Math.max(320, window.innerHeight - (map.getBoundingClientRect().top + window.scrollY) - bar.offsetHeight)}px`;
  };

  const tripScreen0 = renderTripScreen;
  renderTripScreen = (trip) => {
    tripScreen0(trip);
    if (MK_V !== "a") return;
    if (mkNarrow()) { mkHeader(trip); if (mkOnMap()) sizePhoneMap(); }
    const [ideas, cal] = document.querySelectorAll(".tab-bar .tab-btn");
    ideas.textContent = "Planning"; mkBlocksDrawn = false;
    ideas.classList.toggle("active", isPlanningTab(currentTab));
    ideas.setAttribute("onclick", "openPlanning()");
    cal.remove();
    if (MK_ADD === "tab") document.querySelectorAll(".tab-bar .tab-btn")[1].insertAdjacentHTML("afterend", `<button type="button" class="mk-tabadd" onclick="mkTabAdd()" aria-label="Add">${boardIconSvg("i-plus")}</button>`);
  };

  // Cards the filter hides on the board fade on the calendar instead, so
  // the day keeps its shape. An empty stage says the filter did it.
  const tabContent0 = renderTabContent;
  renderTabContent = (trip) => {
    tabContent0(trip);
    if (MK_V === "a" && !mkPhone() && mkNarrow() && mkOnMap()) sizePhoneMap();
    if (!mkPhone() || !isAnyIdeaFilterActive()) return;
    const empty = document.querySelector(".mv-empty");
    if (empty) empty.textContent = "No cards match the filters.";
    const ok = new Set(mkNoStage(() => apply0(getIdeas(trip.id))).map((i) => i.id));
    document.querySelectorAll("#tab-content .pd-view [onclick*=openCalendarCard]").forEach((el) => {
      const id = /'([^']+)'\)$/.exec(el.getAttribute("onclick"));
      if (id && !ok.has(id[1])) el.classList.add("mk-dim");
    });
    document.querySelectorAll(".phone-stage-empty").forEach((el) => { el.textContent = "No cards match the filters."; });
  };

  /* ---- Round 7: take a card off the calendar from the card itself ----
     Stays, flights and timed transport follow their booked dates, so
     they have no x: their dates move them. */
  window.mkUnplace = (event, id) => {
    if (event) event.stopPropagation();
    const trip = getActiveTrip(), idea = getIdeas(trip.id).find((i) => i.id === id), was = { ...idea.scheduled };
    const day = parseLocalDate(was.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    unscheduleIdea(trip.id, id);
    if (openIdeaId === id) closeIdeaPanel();
    renderTabContent(trip);
    showToast(`Removed from ${day}. It's back in Building blocks.`, { label: "Undo", run: () => { scheduleIdea(trip.id, id, was); renderTabContent(getActiveTrip()); } });
  };
  const mkCanRemove = (idea) => idea.scheduled && idea.scheduled.date && idea.activityType !== "lodging" && !isLockedOnCalendar(idea);
  const placedCard0 = calendarPlacedCardHtml;
  calendarPlacedCardHtml = (idea, trip, span, last, first, interactive) => {
    const html = placedCard0(idea, trip, span, last, first, interactive);
    if (!mkCanRemove(idea) || last === false || interactive === false) return html;
    return html.replace(/<\/div>\s*$/, `<button type="button" class="mk-x" aria-label="Remove ${escapeHtml(idea.title)} from the calendar" title="Remove from calendar" onpointerdown="event.stopPropagation()" onclick="mkUnplace(event, '${idea.id}')">${boardIconSvg("i-x")}</button></div>`);
  };
  const phoneCard0 = phoneCardHtml;
  phoneCardHtml = (idea, sub, cls, placing, slot) => {
    const html = phoneCard0(idea, sub, cls, placing, slot);
    if (placing || !mkCanRemove(idea)) return html;
    return `<div class="mk-cardwrap">${html}<button type="button" class="mk-px" aria-label="Remove ${escapeHtml(idea.title)} from this day" onclick="mkUnplace(event, '${idea.id}')">${boardIconSvg("i-x")}</button></div>`;
  };
  const place1 = calendarPanelPlacementHtml;
  calendarPanelPlacementHtml = (trip, idea) => place1(trip, idea)
    .replace("Back to Building blocks", "Remove from calendar")
    .replace("handleCalendarPanelUnplace()", `mkUnplace(event, '${idea.id}')`);

  /* ---- Building blocks: every stage, grouped by region, like the computer ---- */
  const unplaced = (trip) => applyIdeaFilters(getIdeas(trip.id).filter((i) => !(i.scheduled && i.scheduled.date)));
  const day0 = phoneDayHtml;
  phoneDayHtml = (trip, cal) => day0(trip, { ...cal, itineraryIdeas: [...cal.itineraryIdeas, ...getIdeas(trip.id).filter((i) => columnKeyForIdea(i) !== "itinerary")] });
  let mkBlocksDrawn = false;
  const closeBlocks0 = closePhoneBlocks;
  closePhoneBlocks = () => { mkBlocksDrawn = false; closeBlocks0(); };
  phoneBlocksSheetHtml = (trip, day, cal) => {
    const slot = phoneSheet.slot;
    const label = slot === "allday" ? "All day" : (CALENDAR_SLOTS.find((s) => s.key === slot) || {}).label;
    const when = `${parseLocalDate(day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · ${label}`;
    const pool = getIdeas(trip.id).filter((i) => !(i.scheduled && i.scheduled.date) && (!slot || !AUTO_SCHEDULE_TYPES.includes(i.activityType)));
    const still = mkBlocksDrawn && phoneSheet ? " mk-still" : "";
    mkBlocksDrawn = true;
    const cards = unplaced(trip).filter((i) => !slot || !AUTO_SCHEDULE_TYPES.includes(i.activityType));
    const here = cal.dayLocations[day];
    const route = [...new Set(Object.keys(cal.dayLocations).sort().map((d) => cal.dayLocations[d]))];
    const regions = [...new Set([here, ...route, ...cards.map((c) => c.region)])].filter((r) => cards.some((c) => c.region === r));
    const row = (i) => `
      <div class="pd-row"><button type="button" class="pd-card" onclick="handlePhoneSheetCard('${i.id}')">${categoryTileHtml(i.activityType)}
        <span class="pd-text"><span class="t">${escapeHtml(i.title)}</span><span class="s"><span class="kanban-column-dot" style="background:${KANBAN_COLUMN_DOTS[columnKeyForIdea(i)]}"></span> ${KANBAN_COLUMN_LABELS[columnKeyForIdea(i)]}</span></span></button>
        ${slot ? "" : `<button type="button" class="pd-details" onclick="handlePhoneDetails(event, '${i.id}')">Details</button>`}</div>`;
    return `
      <div class="pd-sheet-back${still}" data-swipe-scrim onclick="swipeCloseFrom(this)"></div>
      <div class="pd-sheet mk-blocks${still}" role="dialog" aria-label="Building blocks" data-swipe-close="closePhoneBlocks">
        <div class="pd-grab" aria-hidden="true"></div>
        <h3>${slot ? `Add to ${escapeHtml(when)}` : "Building blocks"}</h3>
        <p class="pd-hint">${slot ? "Tap a card to put it here." : "Tap a card, then tap where it goes."} A card from Ideas or Considering moves to Decided.</p>
        ${mkStageBar(trip, "sheet", pool)}
        ${regions.map((r) => `<div class="pd-group">${escapeHtml(r)}${r === here ? " · where you are this day" : ""}</div>${cards.filter((c) => c.region === r).map(row).join("")}`).join("") || `<p class="pd-hint">${isAnyIdeaFilterActive() ? "No cards here match what you've picked." : "Every card has a day."}</p>`}
      </div>`;
  };
  // Placing a card from Ideas or Considering moves it to Decided; Undo
  // puts it back in its old stage as well as off the day.
  let mkMoved = null;
  const toast0 = showToast;
  showToast = (msg, action) => {
    if (mkMoved && action) {
      const m = mkMoved;
      return toast0(`${msg.replace(/\.$/, "")}, and moved to Decided.`, { label: action.label, run: () => { updateIdea("mk", m.id, m.stage); action.run(); } });
    }
    toast0(msg, action);
  };
  const place0 = phonePlace;
  phonePlace = (trip, idea, slot) => {
    const from = columnKeyForIdea(idea);
    if (from !== "itinerary") {
      mkMoved = { id: idea.id, stage: { selected: from !== "ideas", finalized: false } };
      updateIdea(trip.id, idea.id, { selected: true, finalized: true });
      idea = getIdeas(trip.id).find((i) => i.id === idea.id);
    }
    place0(trip, idea, slot);
    const after = getIdeas(trip.id).find((i) => i.id === idea.id);
    if (mkMoved && !(after.scheduled && after.scheduled.date)) { updateIdea(trip.id, idea.id, mkMoved.stage); renderTabContent(trip); }
    mkMoved = null;
  };
}

// During the trip, open straight on the calendar's Today view.
function mkStartView() {
  currentTab = MK.get("when") === "trip" ? "itinerary" : "ideas";
  ideasView = MK.get("view") === "map" ? "map" : "board";
  if (MK.get("view") === "cal") currentTab = "itinerary";
  if (currentTab === "itinerary") mkSettings.planningViews = { mk: "cal" };
}

mkBoot();
if (MK.get("blocks")) openPhoneBlocks("afternoon");
