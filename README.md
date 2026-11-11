# Lumina

Multi-supplier intelligence for travel platforms. Lumina takes several noisy supplier feeds and turns them into one clean catalogue of hotels and sightseeing: duplicates merged, room types mapped, prices compared and listings ranked. It runs on live data from real sources, with a simulation mode for stress tests.

Built for the VoyageHack problem statement *Multi Supplier Optimization*.

## Run it

Requires Node.js 22.13 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5173. On Windows you can double-click `run.bat` instead.

`npm run dev` starts two things together: the web app (port 5173) and the accounts API (port 8787).

## What it does

| Area | How |
| --- | --- |
| Hotel deduplication | Probabilistic record matching (Fellegi–Sunter) whose weights are learned without labels (EM). Candidate pairs come from a location grid plus name-token blocking. Groups merge by average linkage, so one weak link cannot join two different hotels. |
| Room mapping | Parses any supplier room name into class, bed, view and board basis, then compares offers per standard room. |
| Sightseeing | Matches the same attraction across suppliers, then keeps packages apart when transfer, meal, ticket type or guide differ. Compares prices with the value of inclusions removed. |
| Ranking | Picks the best offer per hotel (price, cancellation, payment terms, supplier reliability) and ranks hotels with adjustable weights. Can learn the weights from simulated bookings (pairwise, RankNet-style). |
| Supplier scorecards | Booking reliability with Bayesian credible intervals, price win rate, content quality, location error. |
| Experience ranking | One card per attraction on the listing page, showing the package recommended for the traveller type (price after inclusions, rating, review volume, cancellation, supplier reliability). |
| Price radar | Catches feed errors such as a slipped decimal point by comparing each price with the same room and board from other suppliers. Suspect prices are held back from comparison, ranking and routing. |
| Smart routing | For each booking, orders suppliers by chance of confirming × value of the booking and fails over to the next supplier. Compared in simulation against cheapest-only and most-reliable-only. |
| What-if lab | Switch a supplier off or change its prices and see the effect on sellable hotels, lowest prices, conversion and profit. |
| Ask Lumina | Plain-English search over hotels, rooms and experiences ("5-star hotels in Dubai under $400 with free cancellation"). Rule-based, runs in the browser, shows every filter it applied. |
| Live feed | Replays a city's supplier listings arriving one by one and merging into hotels on a map. |
| Review queue | Shows only the pairs the model is unsure about. Decisions become must-link / cannot-link constraints. |

## Data

The workspace has two modes, switched from the top bar.

### Live data (default once a city has been fetched)

Nothing is generated. Type any city on the **Data Sources** page (or run `npm run ingest -- "Lisbon"`) and the server geocodes it, fetches every connected source, and stores the result in SQLite.

| Source | Supplies | Needs |
| --- | --- | --- |
| OpenStreetMap (Overpass) | Hotels and attractions: names, coordinates, addresses, phones, stars, amenities | nothing |
| Wikidata (SPARQL) | Hotels and attractions: names, coordinates, photos, websites | nothing |
| Wikivoyage (MediaWiki API) | Hotels and attractions: descriptions, addresses, phones, guide prices | nothing |
| TBO Holidays | Rooms, rates, cancellation policies, hotel content | `TBO_USERNAME`, `TBO_PASSWORD` |
| Hotelbeds | Rooms, rates, cancellation, payment type; priced activities | `HOTELBEDS_API_KEY`, `HOTELBEDS_SECRET` |
| Amadeus | Rooms, rates, cancellation, payment type | `AMADEUS_CLIENT_ID`, `AMADEUS_CLIENT_SECRET` |

Copy `.env.example` to `.env`, fill in the keys you have and restart. Suppliers without keys stay off and the Data Sources page says which keys they need.

How live mode stays honest:

- **Accuracy without an answer key.** Many OpenStreetMap and Wikivoyage listings carry a Wikidata id. The matcher never reads it; afterwards it is used to score precision and recall on those listings.
- **No invented prices.** With no pricing supplier connected, the room, ranking, routing, radar and what-if pages say what is missing instead of showing numbers.
- **Comparable prices.** Every pricing supplier is asked for the same stay (one room, two adults, 30 days out by default) and prices are converted to US dollars at the day's exchange rate.
- **Measured reliability.** After each fetch, a sample of each supplier's quotes is asked again (pre-book or rate check). The share that still holds at the same price is that supplier's reliability.
- **Failures are contained.** Requests are rate-limited, retried with backoff and logged. If a source is down, its last good copy is kept.

Limits to know about: the three pricing adapters follow the suppliers' public API references and are tested against stubbed responses, but have not been run with real credentials yet. Routing on live data is a projection, because Lumina does not place real bookings. Learning ranking weights needs real booking logs and is offered only in the simulation.

### Simulation

Five generated supplier feeds with different naming styles, typos, wrong coordinates, missing fields, duplicates and a few deliberately wrong prices. It exists to stress-test the engine against a known answer key and to demo the pricing pages without supplier keys. The matchers never read the answer key (there is a test for this).

## Scale

`npm run bench` times the engine on growing catalogues (generated feeds, so accuracy can be reported too). On a laptop:

| Listings | Hotels | Pair comparisons skipped | Time | F1 |
| --- | --- | --- | --- | --- |
| 4,831 | 1,497 | 96.96% | 1.0 s | 0.9993 |
| 19,533 | 5,991 | 99.23% | 4.2 s | 0.9994 |
| 48,837 | 14,976 | 99.69% | 11.9 s | 0.9995 |

`npm run bench -- live` does the same on the live catalogue stored on your machine, and `GET /api/feeds/summary` runs the engine on the server and returns the result.

## Deploy

```bash
npm start                      # builds the app, then one Node process serves the app and the API on port 8787
```

Or with Docker (data is kept in the `/data` volume):

```bash
docker build -t lumina .
docker run -p 8787:8787 -v lumina-data:/data --env-file .env lumina
```

## Interface

- Editorial travel-site look: photo hero, large type, photo cards and a destination filter on the landing page, all driven by the live engine run.
- Light theme by default, with a dark theme toggle remembered per browser.
- City photos are from Wikimedia Commons; authors and licences are listed in `public/img/CREDITS.md`. Photos show the city, not the individual hotel.
- Command palette: press `Ctrl+K` (or `⌘K`) to jump to a page, rerun the pipeline, switch data source or theme.

## Accounts

Sign-up, sign-in, sign-out, change password and delete account. Passwords are hashed with scrypt, sessions use an HttpOnly cookie, and failed logins are throttled. Each account's settings and review decisions are saved in a local SQLite file at `server/data/lumina.db`.

Not included: password reset by email and email verification.

With the app running, `node tools/create-user.mjs <email> <password> "Full Name"` creates a login from the command line.

## Tests

```bash
npm test            # engine, API, live-feed and pricing-supplier tests (no network needed)
npm run test:e2e    # real-browser test; needs the app running and Chrome or Edge installed
```

## Layout

```
src/engine/     matching, room parsing, tours, ranking, data generator
src/pages/      landing, auth, and the workspace pages
server/         accounts + workspace API (Node, built-in SQLite)
server/feeds/   live ingestion: one adapter per source, rate limiting, currency conversion, quote rechecks
tests/          engine, API and browser tests
tools/          city ingestion, benchmark, command-line user creation
public/data/    real-hotel dataset
```
