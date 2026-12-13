# SetOut

A trip-planning and on-trip logistics app for two people who plan together and travel together. It covers the whole arc of a trip: collecting ideas, narrowing them into a plan, building a day-by-day itinerary, and then using it on the ground, offline, without hunting through email for a confirmation number.

It's built to be used for real. The first full trip it's being built for is Scotland, July 2027.

**Live app:** [luveanmyers.github.io/groundwork](https://luveanmyers.github.io/groundwork/). Sign-in uses a Google account, and trips are private to the people they're shared with, so a visitor sees an empty app. Screenshots are coming after the current design-language pass, and a one-click sample trip for reviewers is planned.

> Why "groundwork"? That was the app's first name. The repo, folder and a few internal keys kept it on purpose: renaming saved-data keys would orphan data already on people's devices.

## What it does

| Stage | What SetOut gives you |
|---|---|
| **Ideas** | A three-column board (The Ideas → The Plan → The Itinerary) for every candidate activity, stay, flight and transfer. Cards carry category, region, address, links, reservation status and an "urgent" flag for things that sell out. A Map view shows where candidates are. |
| **Building the itinerary** | A calendar you drag cards onto: morning, midday, afternoon, evening and all-day slots, a row for where you'll be each day, and lodging bars. Flights and stays place themselves from their dates. Gaps (a night with no bed, two stays with no transport between them) are flagged on the calendar. |
| **On the trip** | Everything works offline, on a phone installed from the Home Screen. Confirmation details live on the card they belong to. *(A dedicated in-country day view is designed next.)* |
| **Together** | A trip is shared by email. Both people edit, offline or on, and every device keeps its own copy and syncs when it's back online. |

## How it's built

| Layer | Choice | Why |
|---|---|---|
| App | Vanilla HTML, CSS and JavaScript. No framework, no build step. | Nothing to compile or upgrade. Every file in the repo is exactly what runs. |
| Install & offline | Progressive web app: a manifest plus a service worker | Installs to a phone's Home Screen and opens with zero signal. |
| Updates | Stale-while-revalidate service worker | Opens instantly from the saved copy and fetches the new one in the background. The tradeoff is deliberate: a deploy shows up one launch late. |
| Data & sync | Firebase Firestore with offline persistence | Two people editing the same trip, offline, merging on reconnect. Firestore does this out of the box; hand-building it would be the riskiest part of the app. |
| Sign-in | Google, verified email required | No passwords to manage. A verified email stops anyone claiming a travel partner's address first. |
| Places | OpenStreetMap's Nominatim | Turns ideas into map positions with no API key, which matters in a public repo. |
| Hosting | GitHub Pages for the real app, Cloudflare Pages for a preview of every branch | Each change gets its own preview link to test before it ships. |

## Architecture worth knowing

- **One door to the data.** `js/storage.js` is the only file the app calls for data. Behind it, `js/sync.js` is the only file that talks to Firestore, `js/auth.js` the only one that talks to sign-in, and `js/geocode.js` the only one that looks up places. Swapping any of those services means changing one file.
- **Saved data never silently breaks.** Idea cards have changed shape several times. Each change ships with a numbered migration in `migrateIdeasInState()`, so a card saved by an older version still works.
- **The config is public; the rules are the lock.** Firebase's web config is in this repo by design: it identifies the project, it doesn't grant access. [`firestore.rules`](firestore.rules) does, and it's reviewed like code: you can only touch a trip if your verified email is on its member list.
- **The calendar grid uses explicit coordinates.** Every cell and every placed card gets an exact row and column, computed from its date, slot and length. (Mixing explicitly placed and auto-placed children in a CSS grid silently shifts everything sideways. We found that out the hard way.)
- **State is derived, not stored, where it can be.** A card's board column comes from its reservation and selection fields, and the calendar's warnings are recomputed on every render. Nothing to fall out of sync. (The same rule will decide when the itinerary switches to on-trip mode: from the trip's dates, not a manual switch.)

The reasoning behind these, and the alternatives turned down, is in [docs/DECISIONS.md](docs/DECISIONS.md).

## How it's made

Luvean Myers designs SetOut and tests every change. An AI coding assistant (Claude, by Anthropic) writes the code, under a fixed process:

1. **Decide first.** Every feature starts with the open questions and tradeoffs laid out, and Luvean's decisions recorded with her reasoning. Anything costly to reverse later (saved field names, storage keys) is flagged *before* it's built.
2. **See it before it's built.** New screens and interactions start as mockups in [`mockup/`](mockup/), using the app's real stylesheet, and every interactive element on a screen is confirmed in one pass.
3. **Test on a preview.** All work happens on a branch. Each push gets its own preview URL.
4. **"Ship it."** Nothing merges to `main` without Luvean's explicit approval of that exact branch.

The working rules are in [`CLAUDE.md`](CLAUDE.md). Planning and the full decision record live in Linear.

## Running it locally

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000` in a private window, so a service worker from an earlier visit can't serve you old files. Local and preview copies use a separate development Firebase project, so testing never touches real trips.
