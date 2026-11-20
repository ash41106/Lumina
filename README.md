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

`npm run dev` starts two things together: the web app (port 5173) and the accounts API (port 8787). If a port is already taken by another app, the next free one is used and the terminal prints the address to open.

## What it does

| Area | How |
| --- | --- |
| Hotel deduplication | Probabilistic record matching (Fellegi–Sunter) whose weights are learned without labels (EM). Candidate pairs come from a location grid plus name-token blocking. Groups merge by average linkage, so one weak link cannot join two different hotels. |
| Room mapping | Parses any supplier room name into class, bed, view and board basis, then compares offers per standard room. |
| Sightseeing | Matches the same attraction across sources on every name they give it, then keeps packages apart when transfer, meal, ticket type, guide, duration or a named option differ. Cancellation terms stay on each supplier's offer, so the same visit sold refundable by one and non-refundable by another is one package with two offers. OCTO suppliers send these as structured fields; free text is read clause by clause, ignoring what a clause says is not included. Compares prices with the value of inclusions removed. |
| Ranking | Picks the best offer per hotel (price, cancellation, payment terms, supplier reliability) and ranks hotels with adjustable weights. Can learn the weights from simulated bookings (pairwise, RankNet-style). Models trained with LightGBM LambdaMART on the public Expedia booking log are scored in the browser by a JavaScript port that matches LightGBM to 1e-9. |
| Content and photos | Each merged hotel's record takes the best field from each source. Photos are de-duplicated by picture, not by link (SHA-1 and a perceptual hash), tiny ones are dropped, and the cover is the photo most sources agree on. Exports carry Overture GERS IDs and OpenTravel bed and meal-plan codes. |
| Attraction ranking (live) | Orders a city's attractions by real signals only (Wikipedia coverage, how many independent sources list it, the travel guide's own picks, photo, opening hours or price) and shows why each one sits where it does. Checked against Wikipedia page views, which the ranker never reads. |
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
| OpenStreetMap (Overpass) | Hotels and attractions: names and other names, coordinates, addresses, phones, stars, amenities | nothing |
| Wikidata (SPARQL) | Hotels and attractions: names, former and alternative names, coordinates, photos, websites, Wikipedia coverage | nothing |
| Wikivoyage (MediaWiki API) | Hotels and attractions: descriptions, addresses, phones, guide prices, the guide's own picks | nothing |
| Overture Maps Places | Hotels and attractions with GERS IDs, confidence, names in several languages, phones, websites (GeoParquet read with DuckDB) | nothing (DuckDB is an optional dependency) |
| Foursquare Open Source Places | Hotels and attractions, closed places removed (November 2024 snapshot) | nothing |
| LiteAPI (Nuitee) | Hotel content plus rooms, board, cancellation deadlines, payment type, fees paid at the hotel, a public reference price | `LITEAPI_KEY`: free, self-serve sandbox key |
| Any OCTO supplier | Tours and attractions: one listing per product option with structured inclusions, exclusions, duration, admission, pickup and cancellation cutoff | `OCTO_ENDPOINT`, `OCTO_API_KEY`: free test credentials from Ventrata |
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

- **Full cost compared.** Taxes and fees a supplier says are paid at the hotel are added to its price before comparison, and shown on the offer. Where a supplier gives a public reference price (LiteAPI's from Booking.com), each offer shows how far below or above it is.
- **Record and replay.** `LUMINA_RECORD=dir` keeps every supplier answer on disk (keys, signatures, tokens and payment secrets are never written); `LUMINA_REPLAY=dir` answers from it with no keys and no network, so a demo does not depend on a test key's daily limit.

Limits to know about: the pricing adapters (TBO, Hotelbeds, LiteAPI, OCTO, Amadeus) follow the suppliers' public API references and are tested against responses in that documented shape, but have not been run with real credentials yet. LiteAPI and OCTO (Ventrata) give free test keys in minutes; TBO and Hotelbeds need an account. Routing on live data is a projection, because Lumina does not place real bookings. Learning hotel ranking weights needs real booking logs: the in-app version uses simulated bookings, and `tools/ltr` trains on the public Expedia log once you download it (see Research tools).

### Measured accuracy

`npm run eval` reproduces every number below. It reads a copy of the live catalogue in memory and never writes to it. Figures are from the 2026-11-19 snapshot: 9 cities (Dubai, Paris, London, Singapore, Bangkok, Goa, Jaipur, Delhi, Mumbai), 23,750 hotel listings from 5 sources and 16,307 attraction listings (Wikidata re-fetched that day without closed or demolished items).

| What | How it is checked | Result |
| --- | --- | --- |
| **Hotel matching across sources** (one hotel listed by different sources: the problem statement's case) | Wikidata IDs the matcher never reads, on the 902 pairs they define | precision 0.915, recall 0.963, F1 0.938 |
| Hotel matching across sources, hand-checked | every disagreement with Wikidata checked one by one (`tests/fixtures/hotel-adjudication.mjs`, 204 verdicts; none left unchecked) | **precision 0.988, recall 0.970, F1 0.979** |
| Hotel matching, all pairs | the same IDs, including pairs inside one source | precision 0.772, recall 0.963, F1 0.857 (hand-checked 0.924) |
| Baseline: Splink 4 on the same listings | the same IDs and rules (`tools/splink_baseline.py`, standard setup from Splink's documentation, given the same clean-up of shared phones and chain websites, not tuned) | across sources precision 0.794, recall 0.250, F1 0.380, against Lumina's raw 0.939 on the same snapshot (run before the Wikidata refresh) |
| Attraction matching | Wikidata IDs, 4,094 cross-referenced listings | precision 0.964, recall 0.828, F1 0.891 |
| Attraction matching, hand-checked | every merge Wikidata disputes, checked one by one (`tests/fixtures/attraction-adjudication.mjs`, 36 verdicts: 23 are one site under two items, such as Humayun's Tomb and its complex) | **precision 0.989, recall 0.832, F1 0.904** |
| Review load | pairs the model is unsure of | 4,795 of 3.93 million candidate pairs |
| Room names | 110 hand-written names, not from our generator (70 tuning + 40 held out) | 110/110 |
| Room names, fresh | 34 more, written after tuning and scored once | **34/34** |
| Activity texts (inclusions, "not included", duration, cancellation) | 40 hand-written listings (24 tuning + 16 held out) | 40/40 |
| Activity texts, fresh | 16 more, written after tuning and scored once | **14/16** (94/96 fields) |
| Human review | simulated reviewer answering the most uncertain pairs (raw, all pairs) | F1 0.857 → 0.864 after 50 decisions → 0.869 after 100 |
| Ranking (**simulated** bookings) | NDCG@10 on held-out sessions, 3 seeds | supplier order 0.69–0.71, cheapest first 0.73–0.89, learned 0.985–0.993 |
| Attraction ranking (live, real signals) | 12 months of English Wikipedia page views, which the ranker never reads, for the 1,804 attractions with an article in 8 cities (`npm run rank-eval`) | NDCG@10 **0.947** (@20 0.948), against most-listings-first 0.841 and random 0.700. Weights tuned leave-one-city-out: held-out 0.946, up from 0.901 for the earlier hand-set weights |
| Hotel ranking (live, real signals) | the same check for the 191 hotels with an article in 4 cities (`npm run rank-eval -- --hotels`); a small sample | NDCG@10 **0.965** (@20 0.969), against most-listings-first 0.870 and random 0.810. Held-out (leave-one-city-out) 0.958, up from 0.920 for the earlier hand-set weights |

Notes:
- Why "across sources" is the headline: Wikidata itself holds many re-listings of one building as separate items, above all in India (one property as "OYO 7892 Hotel Minerva Residency" and "Collection O 81647 Hotel Minerva Residency", 40 m apart). Merging them is right for a traveller but counts as an error against Wikidata IDs, so 179 of the 260 "wrong" merges are pairs inside one source. Across sources, per city (raw): Paris 0.964, Mumbai 0.952, Goa 0.952, London 0.951, Dubai 0.939, Delhi 0.927, Jaipur 1.000, Singapore 0.874, Bangkok 0.766 (20 pairs).
- Raw Wikidata understates accuracy across sources too: "Conrad Bangkok" twice, "Hotel 81 (Gold)" and "Hotel 81 Gold". In the hand check, pairs that could not be decided (mostly Dubai hotels that look renamed but could not be confirmed) are scored as if Wikidata were right. Real false merges found by the hand check stay in the score: The Dorchester and its sister hotel 45 Park Lane next door, two OYO houses at 24 and 30 Sussex Gardens.
- What the larger catalogue taught the matcher: a phone number given by four or more differently named listings is a central reservations line (OYO's call centre had chained 17 Goa homes into one); a website is compared by registrable domain (conradhotels3.hilton.com is hilton.com); a pin contradicted by a shared phone no longer vetoes a merge; a name is also compared without its operator suffix (", Firmdale Hotels"); pairs blocking never compared are scored with the learned weights instead of being assumed different.
- Remaining misses are mostly exact names 100–250 m apart (an imprecise Wikidata pin), which the independence assumption of Fellegi–Sunter scores too low; they sit in the review queue. Attraction misses are mostly translations no source links ("Museum of Mankind" and "Musée de l'Homme").
- Ranking by Wikipedia coverage alone scores 0.948 on the same check. That is expected: page views and coverage both come from Wikipedia, and coverage is now Lumina's main signal. The other signals (sources, guide pick, photo, hours or price) stay as small tie-breakers because they are all that orders the 11,676 attractions no Wikipedia covers, which page views cannot score. Hotels behave the same (coverage alone 0.959). Once a pricing supplier is connected, hotel order also uses price and cancellation terms (`ranking.js`).
- The first held-out room and activity sets were looked at once, to fix two misses, so they are not fully unseen any more. That is why the fresh sets exist. Their two activity misses ("One-hour" written as a word, "Skip the ticket queue") are left unfixed on purpose, so the score stays honest.
- Images: the same Commons photo arrives under different link forms. Lumina keeps one per file, and drops links that are not pictures (a Commons category page).
- Feeding review decisions back into the learned weights was tried. It gave the same F1 as applying the decisions directly, so it was not kept.
- Learning the hotel weights takes about 3 s for 23,750 listings.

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

## Research tools

| Command | What it does | Needs |
| --- | --- | --- |
| `npm run doctor` | Lists every source as live, replaying recorded answers, or off with the variable to set. `-- --probe Dubai` fetches Dubai from every keyed supplier into a throwaway in-memory database and shows counts, a sample offer and how many re-quotes still hold | network for `--probe` |
| `npm run images` | Downloads each catalogue photo once and stores its size, SHA-1 and perceptual hash, so duplicates and tiny photos can be dropped | network |
| `npm run rank-eval` | Scores the live attraction order against 12 months of English Wikipedia page views (NDCG), next to Wikipedia-coverage-only and random orders | network |
| `python tools/ltr/train_expedia.py train.csv` | LightGBM LambdaMART on the Expedia ICDM 2013 booking log (NDCG@38 against the log's own order) and exports the model for the JavaScript scorer | `train.csv` from kaggle.com/c/expedia-personalized-sort |
| `python tools/ltr/price_effect.py train.csv` | Effect of being cheaper than competitors on booking, measured only on searches Expedia shuffled at random (logit, standard errors clustered by search) | the same file |
| `npm run fsq-bench` | Lumina's matcher on the Foursquare Location Matching benchmark (mean IoU) | `train.csv` from that Kaggle competition |
| `python tools/splink_baseline.py` | The same hotels matched by Splink 4, scored by the same rules (`eval --clusters`) | Python packages in `tools/requirements.txt` |
| `npm run llm-review` | Asks Claude to judge only the pairs in the review band; dry run by default, prints the cost first | `ANTHROPIC_API_KEY` |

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
npm test            # engine, API, live-feed, supplier (TBO, Hotelbeds, LiteAPI, OCTO, Amadeus) and hand-labelled corpus tests (no network)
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
tools/          ingestion, evaluation, benchmark, photo analysis, research tools (ltr/, Splink, LLM review)
public/data/    real-hotel dataset
```
