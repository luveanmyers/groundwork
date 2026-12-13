# SetOut: key decisions

A curated summary of the decisions that shape SetOut, why they were made, and what was traded away. The full, running record (every decision, with Luvean's reasoning in her own words) lives in a private Linear workspace and is the source of truth. This page is refreshed from it at milestones.

*Last refreshed: 2026-12-13.*

---

### 1. Built to be used, not to demo

**Decision:** SetOut is ranked by real planning and on-trip value for an actual trip (Scotland, July 2027). A portfolio demo is a side benefit.
**Why:** a demo-first app optimizes for the first 30 seconds. A trip-first app has to survive weak signal, two editors, and a phone at a ferry terminal.
**Tradeoff:** demo polish (sample data, screenshots) waits behind features that matter on the trip.

### 2. Two goals that override everything else

**Decision:** before the trip, reduce the mental load of planning. During the trip, reduce phone time. Not "make phone time pleasant": fewer, shorter sessions.
**Why:** these came from real trips. The two on-trip pain points were hunting for confirmation details and checking what's next.
**What it ruled out:** per-item "mark as done" checkboxes, even though they'd help you remember what's done. They mean picking up the phone. Helpful nudges (an "urgent" badge, a gap on the calendar) stay *ambient*, noticed while scanning, never a popup that demands a decision.

### 3. Vanilla JavaScript, no framework, no build step

**Decision:** plain HTML, CSS and JavaScript files, served as-is.
**Why:** nothing to compile, no dependency upgrades, and every file in the repo is exactly what runs. Originally chosen so the codebase stayed readable to someone learning; kept because it has never been the bottleneck.
**Tradeoff:** more hand-written rendering code. Code comments explain *why* for that reason.

### 4. Firestore for shared, offline trips

**Decision:** trips live in Firebase Firestore, with a full offline copy on every device. Google sign-in, sharing by email.
**Why:** the trip is planned and used by two people who both edit, often offline. A shared export file fails the moment both edit: whichever copy is imported last erases the other's changes. Firestore merges offline edits on reconnect out of the box.
**Rejected:** Supabase, which has no built-in offline sync, so the riskiest part of the feature would have been hand-built.
**Tradeoff:** the data lives with Google, and leaving later means migrating it.

### 5. Public config, private data

**Decision:** Firebase's web config is committed to this public repo. Security rules ([`firestore.rules`](../firestore.rules)) are the only thing protecting trips: your *verified* email must be on a trip's member list.
**Why:** the web config identifies the project, it isn't a secret. There's no server of our own, so the rules are the whole security model, and every change to them is reviewed like code. Requiring a verified email stops anyone from creating an account with a travel partner's address and inheriting their trips.

### 6. Instant open, one-launch-late updates

**Decision:** the service worker answers from its saved copy immediately and refreshes it in the background ("stale-while-revalidate").
**Why:** the earlier cache-first setup only shipped new code when a version number was bumped by hand. That was missed for two months, silently leaving installed copies on old code.
**Rejected:** network-first, which waits on the network before opening, and is slow on the weak signal common while walking around a city.
**Tradeoff (accepted):** a deploy reaches an installed phone one launch late.

### 7. Derive state instead of storing it

**Decision:** a card's board column is worked out from its reservation and selection fields. Calendar warnings (a night with no bed, two stays with no transport between them) are computed fresh on every render.
**Why:** a stored copy of something derivable can disagree with its source.
**Next application:** the itinerary will switch from planning to on-trip mode based on the trip's dates (decided, built with the in-country view), because a manual "I'm on the trip now" switch is one more thing to remember while traveling.

### 8. Changes to saved data are planned, migrated and logged

**Decision:** every change to the shape of saved data ships with a numbered migration so older cards keep working. Anything costly to reverse later (saved field names, storage keys, value strings) is flagged *before* it's built and logged in a "hard to change later" register.
**Why:** colors and copy are free to change forever. A field name on hundreds of saved cards, shared between two people's devices, is not.

### 9. The calendar grid uses explicit coordinates

**Decision:** every cell and placed card in the itinerary calendar gets an exact CSS grid row and column, computed from its date, slot and length.
**Why:** placed items needed to span several slots or days. Mixing explicitly placed and auto-placed children in one CSS grid silently shifts every auto-placed cell sideways, which surfaced as a real bug in testing.

### 10. Free place lookups, with honest precision

**Decision:** ideas are placed on the map with OpenStreetMap's Nominatim. Searches fall back from the address, to the title plus region, to the region's center, and each result records which one matched.
**Why:** no API key, which matters in a public repo. Fallbacks matter because ideas early in planning rarely have an address. Recording the precision lets the map show a rough pin differently from an exact one instead of pretending.
**Tradeoff:** Nominatim's free service allows one request per second across *all* users. Fine for two people, not for a public product. The lookup lives in one file so the provider can be swapped.

### 11. Design and QA by a person, code by AI, behind a gate

**Decision:** Luvean designs and tests; an AI coding assistant writes the code. Nothing merges without her explicit "ship it" on that exact branch. New interactions are reviewed as mockups built with the real stylesheet before any production code, and every branch gets its own preview link.
**Why:** it keeps product and design judgment with a person while moving at the speed of generated code, and the gate keeps generated code from reaching the app people actually travel with untested.
