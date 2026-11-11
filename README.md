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
| Experience ranking | One card per attraction on the listing page, showing the package recommended for the traveller type (price after inclusions, rating, review volume, cancellation, supplier reliability). |
| Price radar | Catches feed errors such as a slipped decimal point by comparing each price with the same room and board from other suppliers. Suspect prices are held back from comparison, ranking and routing. |
| Smart routing | For each booking, orders suppliers by chance of confirming × value of the booking and fails over to the next supplier. Compared in simulation against cheapest-only and most-reliable-only. |
| What-if lab | Switch a supplier off or change its prices and see the effect on sellable hotels, lowest prices, conversion and profit. |
| Ask Lumina | Plain-English search over hotels, rooms and experiences ("5-star hotels in Dubai under $400 with free cancellation"). Rule-based, runs in the browser, shows every filter it applied. |
| Live feed | Replays a city's supplier listings arriving one by one and merging into hotels on a map. |
| Review queue | Shows only the pairs the model is unsure about. Decisions become must-link / cannot-link constraints. |

## Data

The workspace has two data sources, switched from the top bar:

- **Real hotels** (default). 678 real hotels across 10 cities from [Wikivoyage](https://en.wikivoyage.org) (CC BY-SA 4.0), stored in `public/data/real-hotels.json`. Names, addresses, coordinates and phone numbers are real. Star ratings, rooms, prices and the five supplier feeds are simulated around them.
- **Generated.** Everything is generated from a seed, hotels included.

In both modes the five supplier feeds are simulated: different naming styles, typos, abbreviations, wrong coordinates, missing fields and duplicates. The generator's true answers are used only to score accuracy; the matchers never read them (there is a test for this).

About 0.6% of offer prices are deliberately wrong (10× too low or too high) so the price radar has something to find. Booking outcomes in the routing simulation are drawn from each supplier's hidden true reliability; the router only sees the estimate from booking history.

These are not real supplier feeds. Accuracy on real feeds will be lower, especially for room parsing.

To refresh the real-hotel file (optional, needs Python):

```bash
python -m venv tools/.venv
tools/.venv/Scripts/python -m pip install "scrapling[fetchers]"
tools/.venv/Scripts/python tools/scrape_hotels.py
```

The scraper sends one request at a time with a pause between requests and an honest User-Agent.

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
npm test            # engine + API tests (Node's built-in test runner)
npm run test:e2e    # real-browser test; needs the app running and Chrome or Edge installed
```

## Layout

```
src/engine/     matching, room parsing, tours, ranking, data generator
src/pages/      landing, auth, and the workspace pages
server/         accounts + workspace API (Node, built-in SQLite)
tests/          engine, API and browser tests
tools/          real-hotel scraper, command-line user creation
public/data/    real-hotel dataset
```
