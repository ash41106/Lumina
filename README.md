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
| Amadeus | Rooms, rates, cancellation, payment type | `AMADEUS_CLIENT_ID`, `AMADEUS_CLIENT_SECRET`, `AMADEUS_HOST`. Amadeus closed its free Self-Service keys on 17 July 2026, so this needs Amadeus Enterprise access. |

Copy `.env.example` to `.env`, fill in the keys you have and restart. Suppliers without keys stay off and the Data Sources page says which keys they need.

How live mode stays honest:

- **Accuracy without an answer key.** Many OpenStreetMap and Wikivoyage listings carry a Wikidata id. The matcher never reads it; afterwards it is used to score precision and recall on those listings.
- **No invented prices.** With no pricing supplier connected, the room, ranking, routing, radar and what-if pages say what is missing instead of showing numbers.
- **Comparable prices.** Every pricing supplier is asked for the same stay (one room, two adults, 30 days out by default) and prices are converted to US dollars at the day's exchange rate.
- **Measured reliability.** After each fetch, a sample of each supplier's quotes is asked again (pre-book or rate check). The share that still holds at the same price is that supplier's reliability.
- **Failures are contained.** Requests are rate-limited, retried with backoff and logged. If a source is down, its last good copy is kept.

Limits to know about: the three pricing adapters follow the suppliers' public API references and are tested against stubbed responses, but have not been run with real credentials yet. Routing on live data is a projection, because Lumina does not place real bookings. Learning ranking weights needs real booking logs and is offered only in the simulation.

### Measured accuracy

`npm run eval` reproduces every number below. It reads a copy of the live catalogue in memory and never writes to it. Figures are from the 2026-11-18 snapshot (5 cities, 6,406 hotel listings, 3,905 attraction listings).

| What | How it is checked | Result |
| --- | --- | --- |
| Hotel matching | Wikidata IDs the matcher never reads | precision 0.823, recall 0.937, F1 0.876 |
| Hotel matching, hand-checked | the 147 pairs where we and Wikidata disagree, checked one by one (`tests/fixtures/hotel-adjudication.mjs`) | precision 0.979, recall 0.952, F1 0.966 |
| Attraction matching | Wikidata IDs | precision 0.968, recall 0.847, F1 0.903 |
| Room names | 110 hand-written names, not from our generator (70 tuning + 40 held out) | 110/110 |
| Room names, fresh | 34 more, written after tuning and scored once | **34/34** |
| Activity texts (inclusions, "not included", duration, cancellation) | 40 hand-written listings (24 tuning + 16 held out) | 40/40 |
| Activity texts, fresh | 16 more, written after tuning and scored once | **14/16** (94/96 fields) |
| Human review | simulated reviewer answering the most uncertain pairs | F1 0.876 → 0.900 after 50 decisions → 0.917 after 100 |
| Ranking (**simulated** bookings) | NDCG@10 on held-out sessions, 3 seeds | supplier order 0.69–0.71, cheapest first 0.73–0.89, learned 0.985–0.993 |

Notes:
- Raw Wikidata understates accuracy. Of the 112 merges Wikidata calls wrong, 99 are one hotel with two Wikidata items (for example "Conrad Bangkok" twice, 35 m apart). In the hand check, pairs we could not decide are scored as if Wikidata were right.
- Weakest city: Bangkok, hand-checked F1 0.874. Most remaining misses are renamed hotels ("Swissôtel Nai Lert Park" became "Mövenpick BDMS"). 17 of the 31 real misses land in the review queue, so a person sees them.
- The first held-out room and activity sets were looked at once, to fix two misses, so they are not fully unseen any more. That is why the fresh sets exist. Their two activity misses ("One-hour" written as a word, "Skip the ticket queue") are left unfixed on purpose, so the score stays honest.
- Images: the same Commons photo arrives under different link forms. Lumina keeps one per file, and drops links that are not pictures (a Commons category page).
- Feeding review decisions back into the learned weights was tried. It gave the same F1 as applying the decisions directly, so it was not kept.
- Learning the hotel weights takes about 0.5 s for 6,406 listings, and 413 of 656,487 candidate pairs go to human review.

### Simulation

Five generated supplier feeds with different naming styles, typos, wrong coordinates, missing fields, duplicates and a few deliberately wrong prices. It exists to stress-test the engine against a known answer key and to demo the pricing pages without supplier keys. The matchers never read the answer key (there is a test for this).

## Scale

`npm run bench` times the engine on growing catalogues (generated feeds, so accuracy can be reported too). On a laptop:

| Listings | Hotels | Pair comparisons skipped | Time | F1 |
| --- | --- | --- | --- | --- |
| 4,831 | 1,502 | 96.97% | 0.3 s | 0.9983 |
| 19,533 | 6,033 | 99.23% | 0.9 s | 0.9972 |
| 48,837 | 15,098 | 99.69% | 2.5 s | 0.9969 |
| 97,931 | 30,192 | 99.85% | 4.8 s | 0.9969 |
| 200,649 | 61,880 | 99.92% | 9.8 s | 0.9969 |

Measured 2026-11-18 (`npm run bench` and `npm run bench -- 100000 200000`). Time grows linearly with size; memory is about 1 GB at 200k listings.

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
npm test            # engine, API, live-feed, pricing-supplier and hand-labelled corpus tests (no network needed)
npm run eval        # every accuracy number in this README, on the live catalogue and the hand-labelled sets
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
