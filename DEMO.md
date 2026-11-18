# Lumina: demo script and pitch

Five minutes. Every number here comes from `npm run eval` on the 2026-11-18 live snapshot unless it is marked **simulated**.

## The problem (30 s)

In the live data, Conrad Bangkok arrives from three sources under two different Wikidata IDs, right next to "Conrad Bangkok Residences", which is a different property. Multiply that across a catalogue and every search page shows the same hotel several times. Each supplier names rooms its own way ("DLX KG SV BB" vs "Deluxe Room, 1 King Bed, Sea View, Breakfast"). Tours look the same until you read "Lunch not included". A traveller sees duplicates, and prices that can't be compared.

## What Lumina does with real data (2 min)

| Step | Result on live open data (OSM, Wikidata, Wikivoyage: Dubai, Paris, London, Singapore, Bangkok) |
| --- | --- |
| Hotel de-duplication | 6,406 listings → 4,957 hotels. **1,449 duplicate listings removed (22.6%)**. 1,230 hotels confirmed by 2+ sources. |
| Accuracy | Hand-checked **F1 0.966** (precision 0.979, recall 0.952). Raw Wikidata says 0.876, because Wikidata itself lists 99 of those hotels twice. |
| No training data needed | Learns how much name, distance, address, phone and website count from the feeds themselves, in **0.5 s**. |
| Human review | Only **413 of 656,487** candidate pairs (0.06%) go to a person. 100 decisions lift raw F1 from 0.876 to 0.917. |
| Attractions | 3,905 listings → 3,390 places, **F1 0.903** (precision 0.968). |
| Rooms | **34/34** on a fresh set of supplier room names never used for tuning (plus 110/110 on earlier sets). |
| Activities | Inclusions, "not included", duration and cancellation read from free text: **14/16** fully right on a fresh set (94/96 fields). |
| Scale | **200,649 listings in 9.8 s** on a laptop (generated feeds). |

## What it means for TBO (1 min)

- **Shorter, cleaner search pages:** one card per hotel instead of up to four.
- **Honest price comparison:** like-for-like only (same room, board and refund terms). **Simulated:** in 42.8% of rooms the cheapest offer is non-refundable while a refundable one exists, so "cheapest" alone misleads.
- **Price gaps found automatically.** **Simulated:** suppliers differ by 24.8% on average for the same hotel.
- **More bookings confirmed.** **Simulated:** routing each booking to a reliable supplier lifts confirmation from 85.1% (cheapest-only) to 92.8%.
- **Onboarding a new supplier takes minutes:** no labelled data, and the mapping exports as CSV/JSON with stable IDs.

## Live demo path (2 min)

1. **Landing page:** the live numbers count up. Open the destination filter, pick Dubai.
2. **Hotels:** search "Conrad", pick Conrad Bangkok. One golden record from three sources, each field showing which source it came from, while Conrad Bangkok Residences next door stays separate. Open the waterfall to see why the model merged them. Click **Export mapping → Hotels CSV**.
3. **Review:** press **Y**, **N**, **Y**. Groups change instantly. Reload the page: the decisions are still there.
4. **Rooms** (switch Data to Simulation): one master room, offers lined up per supplier, "cheapest refundable" vs "cheapest non-refundable", cost if cancelled 3 days before.
5. **Tours:** packages kept apart when inclusions differ ("Lunch" vs "No meal").
6. **Ranking:** open "Why this position" on the top hotel. Train the ranker: NDCG@10 goes 0.69 (supplier order) → 0.78–0.89 (cheapest first) → 0.99 (learned). **Simulated.**

## What we need from TBO to go live

1. **Staging API keys:** the TBO adapter is written from TBO's API reference and tested against stub responses. With keys, prices become real.
2. **A sample of booking logs:** the ranker learns from bookings and is only simulated today.

## Honest limits

- Prices, routing and ranking run on simulated supplier offers until keys are connected. The app labels them as simulated.
- The 147 checked hotel pairs (`tests/fixtures/hotel-adjudication.mjs`) were first labelled with an AI assistant, each verdict with a written reason, and not by an independent party. "Unsure" pairs count against us. **Before the demo: re-check all 147 yourself, then change this line to say so.**
- Bangkok is the weakest city (hand-checked F1 0.874), mostly renamed hotels.

## Backup plan

- No internet: the live catalogue is stored locally (`server/data/lumina.db`), so the demo runs offline.
- Something breaks: `npm run eval` prints every number above in about a minute.
