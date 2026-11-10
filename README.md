# Lumina

Multi-supplier intelligence for travel platforms. Lumina takes several noisy supplier feeds and turns them into one clean catalogue of hotels and sightseeing: duplicates merged, room types mapped, prices compared and listings ranked.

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
| Review queue | Shows only the pairs the model is unsure about. Decisions become must-link / cannot-link constraints. |

## Data

There is no stored dataset. Every run generates supplier feeds from a seed: five suppliers with different naming styles, typos, abbreviations, wrong coordinates, missing fields and duplicates. The generator's true answers are used only to score accuracy; the matchers never read them (there is a test for this).

These are generated feeds, not real supplier data. Accuracy on real feeds will be lower, especially for room parsing.

## Accounts

Sign-up, sign-in, sign-out, change password and delete account. Passwords are hashed with scrypt, sessions use an HttpOnly cookie, and failed logins are throttled. Each account's settings and review decisions are saved in a local SQLite file at `server/data/lumina.db`.

Not included: password reset by email and email verification.

## Tests

```bash
npm test            # engine + API tests (Node's built-in test runner)
npm run test:e2e    # real-browser test; needs the app running and Chrome or Edge installed
```

## Layout

```
src/engine/     matching, room parsing, tours, ranking, data generator
src/pages/      landing, auth, and the workspace pages
server/         accounts + workspace API (Node, built-in SQLite)
tests/          engine, API and browser tests
```
