# Lumina: demo script and pitch

Five minutes. Every number here comes from `npm run eval` and `npm run bench -- live` on the 2026-11-19 live snapshot unless it is marked **simulated**.

## The problem (30 s)

In the live data, one Mumbai hotel arrives as "OYO 7892 Hotel Minerva Residency" and "Collection O 81647 Hotel Minerva Residency", and Wikidata gives them two IDs. Conrad Dubai arrives from four sources, one of them with its website on a different Hilton subdomain. OYO's call-centre number appears on 17 different Goa homes. Each supplier names rooms its own way ("DLX KG SV BB" vs "Deluxe Room, 1 King Bed, Sea View, Breakfast"). Tours look the same until you read "Hotel pickup: not included". A traveller sees duplicates, and prices that can't be compared.

## What Lumina does with real data (2 min)

| Step | Result on live open data (OpenStreetMap, Wikidata, Wikivoyage, Overture Maps, Foursquare: Dubai, Paris, London, Singapore, Bangkok, Goa, Jaipur, Delhi, Mumbai) |
| --- | --- |
| Hotel de-duplication | 23,750 listings → 16,326 hotels. **7,424 duplicate listings removed (31%)**. 4,234 hotels confirmed by 2+ sources. **5.8 s** for the whole run. |
| Accuracy where it matters | One hotel listed by different sources: hand-checked **F1 0.979** (precision 0.988, recall 0.970). Raw Wikidata IDs say 0.938, because Wikidata lists many hotels twice. |
| India | Across sources: Jaipur 1.000, Mumbai 0.952, Goa 0.952, Delhi 0.919 (raw). OYO's re-listings of one property are merged; its call-centre number is recognised and ignored. |
| No training data needed | Learns how much name, distance, address, phone and website count from the feeds themselves, in **2.7 s**. |
| Human review | Only **4,795 of 3.93 million** candidate pairs (0.12%) go to a person. |
| Attractions | 16,307 listings → 13,480 places, hand-checked **F1 0.904** (precision 0.989; raw 0.891), demolished sites left out, matched on every name a source gives ("Discovery Palace" = "Palais de la Découverte"). |
| Rooms | **34/34** on a fresh set of supplier room names never used for tuning (plus 110/110 on earlier sets). |
| Activities | Inclusions, "not included", duration and cancellation read from free text: **14/16** fully right on a fresh set (94/96 fields). OCTO suppliers send them structured. |
| Scale | **200,649 listings in 9.8 s** on a laptop (generated feeds). |

## What it means for TBO (1 min)

- **Shorter, cleaner search pages:** one card per hotel instead of up to seven.
- **Honest price comparison:** like-for-like only (same room, board and refund terms), and fees paid at the hotel are added before comparing. Where the supplier gives a public reference price, each offer shows how far below Booking.com it is. **Simulated** until a supplier key is connected: in 42.8% of rooms the cheapest offer is non-refundable while a refundable one exists, so "cheapest" alone misleads.
- **Sightseeing that keeps the differences:** the same Eiffel Tower visit sold refundable by one supplier and non-refundable by another is one package with two offers; the summit option with dinner is a separate package.
- **More bookings confirmed.** **Simulated:** routing each booking to a reliable supplier lifts confirmation from 85.1% (cheapest-only) to 92.8%.
- **Onboarding a new supplier takes minutes:** no labelled data; the mapping exports as CSV/JSON with stable IDs, Overture GERS IDs and OpenTravel codes.

## Live demo path (2 min)

1. **Landing page:** the live numbers count up. Open the destination filter, pick Jaipur or Dubai.
2. **Hotels:** search "Conrad", pick Conrad Dubai. One golden record from four sources, each field showing which source it came from, the pin taken from the middle of the group. Open the waterfall to see why the model merged them. Click **Export mapping → Hotels CSV**.
3. **Review:** press **Y**, **N**, **Y**. Groups change instantly. Reload the page: the decisions are still there.
4. **Rooms:** one master room, offers lined up per supplier, "cheapest refundable" vs "cheapest non-refundable", cost if cancelled 3 days before, fees paid at the hotel, distance from the public price. (Simulation, or live once `LITEAPI_KEY` is set.)
5. **Tours:** live attractions ranked by real signals, each with "why this position". Packages kept apart when inclusions differ.
6. **Ranking:** open "Why this position" on the top hotel. Train the ranker: NDCG@10 goes 0.69 (supplier order) → 0.78–0.89 (cheapest first) → 0.99 (learned). **Simulated.**

## Turning simulated into real (minutes, free)

1. **LiteAPI sandbox key** (dashboard.liteapi.travel): `LITEAPI_KEY` in `.env`, check it with `npm run doctor -- --probe Dubai` (nothing is stored), then `npm run ingest -- Dubai`. Real rooms, board, cancellation, payment type and reference prices.
2. **OCTO test credentials** (dashboard.ventrata.com/octo/signup): `OCTO_ENDPOINT` and `OCTO_API_KEY`. Real tour options with structured inclusions and cancellation cutoffs.
3. **Record once, demo offline:** run the ingest with `LUMINA_RECORD=tools/out/tape`, then start the demo with `LUMINA_REPLAY=tools/out/tape`. No keys or network needed on stage.
4. **Expedia booking log** (kaggle.com/c/expedia-personalized-sort, `train.csv`): `python tools/ltr/train_expedia.py train.csv` gives a ranker trained on real bookings, and `price_effect.py` measures how much being cheaper than competitors moves bookings.

## What we need from TBO to go live

1. **Staging API keys:** the TBO adapter is written from TBO's API reference and tested against documented responses. With keys, TBO's own prices and policies flow in.
2. **A sample of booking logs:** the in-app ranker learns from bookings and is simulated today; the Expedia pipeline shows the method on a real log.

## Honest limits

- Prices, routing and in-app ranking run on simulated supplier offers until a key is connected. The app labels them as simulated.
- The 204 checked hotel pairs (`tests/fixtures/hotel-adjudication.mjs`) and 36 attraction pairs (`tests/fixtures/attraction-adjudication.mjs`) were labelled with an AI assistant, each verdict with a written reason, and not by an independent party. "Unsure" pairs count against us. **Before the demo: re-check them yourself, then change this line to say so.**
- Weakest cities across sources: Bangkok 0.800 and Singapore 0.870 (raw), mostly renamed hotels and Wikidata listing the same hotel twice.
- Attraction recall is 0.832: translations no source links ("Museum of Mankind" and "Musée de l'Homme") are still missed.

## Backup plan

- No internet: the live catalogue is stored locally (`server/data/lumina.db`), so the demo runs offline.
- Something breaks: `npm run eval` prints every number above in a few minutes.
