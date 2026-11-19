# Lumina: plan to win VoyageHack

Written 2026-11-18. It replaces the "Path to 96+" section of PLAN-100.txt, which stays as history.

## The idea in one line

Lumina already has the strongest engine and the most honest evaluation in the room. What it lacks is **real proof of business impact**. Every step in this plan swaps something simulated for something real, or adds evidence a judge cannot argue with.

## What the research says (open source and industry, Nov 2026)

| Finding | What it means for us |
|---|---|
| **There is no open-source hotel or room-mapping project.** The space belongs to paid vendors: Vervotech (from $399/month, claims 99.9–99.999%), Gimmonix Mapping.Works (claims 99.99%), GIATA, Nuitee Cupid. None publishes a test set. | Lumina can be pitched as **the first open, measurable hotel and room mapper**. Our numbers come with a command that reproduces them; theirs don't. Say this on stage. |
| GIATA's room mapping is a dictionary plus ML, updated when new room names appear. Gimmonix parses 30+ attributes per room. | Our room parser already works this way. To match industry practice: add a "words the parser didn't know" queue that grows the dictionary, and report attribute coverage. |
| **Splink / dedupe / Zingg** all use Fellegi–Sunter, active learning or both. No library wins on every dataset. Zingg is AGPL. | Our FS + EM engine is the right core. Don't replace it; benchmark against Splink to show we match or beat it. |
| **LLM matchers:** AnyMatch (a small LM, zero-shot) reaches GPT-4-level F1 at about 1/1000 of the cost. A 110M-parameter Ditto model still beats GPT-3.5. | Use a language model only on the uncertain band (413 pairs, 0.06%). It's cheap and explainable, and it is a "we use AI where it pays" story, not "we wrapped ChatGPT". |
| **Foursquare Location Matching (Kaggle):** about 1.1M real POIs with labels, 1,290 teams. Winners used geo + TF-IDF candidates, then GBDT and XLM-RoBERTa. | An independent, labelled, real-world benchmark. Scoring on it ends the "who labelled your data?" question. |
| **Overture Maps Places:** 60M+ places, CDLA/Apache licences, stable GERS IDs and bridge files. **OpenTravel Alliance joined Overture in 2026** to align travel schemas with GERS IDs. | Add Overture as a source, and **put the GERS ID on every golden record**. That ties Lumina to the travel industry's coming standard. |
| **Foursquare OS Places:** 100M+ POIs, Apache 2.0, monthly updates. | Another independent source. 5–6 genuinely different organisations is a realistic multi-supplier mess. |
| **Expedia ICDM 2013:** about 10M real hotel impressions from 400k searches, with clicks, bookings and **competitor price fields**. 5th place reached NDCG@38 0.531 with LambdaMART ensembles. | Train and test the ranker on **real bookings**, and measure **how much being cheaper than competitors raises booking rate**. That turns our impact claim from simulated into evidence-based. |
| **Trivago RecSys 2019:** 910k real hotel search sessions with clickouts and prices. | A second real ranking test, for clicks. Optional. |
| **Amadeus Self-Service API was shut down on 17 July 2026.** | Our Amadeus adapter targets a dead API. Remove it from the pitch now, or a judge will catch it. |
| **Hotelbeds APItude:** a free evaluation key in a few clicks, covering **hotels and activities**. Reportedly about 50 requests/day on test. | This is our fastest route to real prices, for sightseeing too. Record every response and replay it. |
| **TBO hotel API:** test credentials come from TBO API support (apisupport@tboholidays.com, test host api.tbotechnology.in) after agency vetting. | Ask the VoyageHack organisers today. They are TBO. |
| Images: pHash alone catches only near-identical files. The common pipeline is **pHash, then CLIP/DINO cosine ≥ ~0.93**. | Two-stage image dedup, with CLIP also tagging photos (pool, room, bathroom, facade) to order the gallery. |
| Booking.com, "150 successful ML models": better offline metrics often don't lift conversion; +30% latency cost about 0.5% conversion; prove value with randomised experiments. | Add an "online experiment plan" slide and a latency budget. Judges from industry respect this. |

## Where we are vs where we go

| # | Line | Now | Target | Moved by |
|---|---|---|---|---|
| 1 | Hotel de-dup on real data | 9 | 10 | W4, W6, W7 |
| 2 | Room mapping | 9 | 10 | W2, W9 |
| 3 | Sightseeing | 8 | 10 | W2, W6 |
| 4 | Content and images | 7 | 10 | W5, W8 |
| 5 | Comparison (price, cancellation, payment, reliability) | 5 | 9–10 | W2, W3 |
| 6 | Ranking | 8 | 10 | W3 |
| 7 | Review loop | 9 | 10 | W7 |
| 8 | Supplier integration | 4 | 9 | W2, W9 |
| 9 | Scale and deployment | 9 | 10 | W10 |
| 10 | Security | 9 | 9 | none |
| 11 | Proof | 10 | 10 | W4 keeps it there |
| 12 | Demo and impact story | 8 | 10 | W0, W11, W12 |
| | **Total /120** | **95** | **~117** | |

## The work, in order

Effort is for one person working with Claude. Each item has a **Done when** that anyone can check.

### W0. Fix the traps (day 0, about 2 h). Must do.

1. Landing page "Match accuracy 99.8%" is the simulation F1 ([src/pages/Landing.jsx:238](src/pages/Landing.jsx#L238)). Show the live hand-checked F1, or label it "simulated".
2. The Hotel Resolution list opens on "Weave Suites Midtown": 10 OSM outlines of one building, one source, 0 images. Sort by **number of distinct sources**, then listings.
3. Amadeus: mark it retired in README, DEMO.md, [.env.example](.env.example) and the Data Sources page. Keep the adapter as an example of the adapter pattern.
4. The 147 hand-checked pairs ([tests/fixtures/hotel-adjudication.mjs](tests/fixtures/hotel-adjudication.mjs)) were drafted by Claude. Re-check them yourself and change DEMO.md to say exactly how they were labelled.

**Done when** the landing page, README and DEMO.md agree on every number, and nothing names a dead API as live.

### W1. Ask for keys (day 0, 30 min, then waiting). Must do.

- Email the organisers and apisupport@tboholidays.com for **TBO staging credentials**. Say what you'll use them for (rate search plus pre-book recheck for 2 cities).
- Register for a **Hotelbeds APItude evaluation key** (hotels and activities). It's self-serve.

### W2. Real prices, recorded and replayed (days 1–3). Biggest single gain.

- Hotelbeds: Content API, then match its hotels against our open data. **This is a real cross-supplier match test.** Then run Availability for 2 cities (Dubai plus one Indian city) with many hotel codes per call, and CheckRate on a sample to measure reliability. Do the same for Activities in the same cities.
- TBO: the same flow once keys arrive.
- **Record every raw response** to `server/feeds/recorded/` and add a replay mode. That keeps us under the request limit, makes tests use real payloads, and makes the demo work offline.
- Harvest real room names and activity texts from those responses as the **fresh holdout** (100 room names, 40 activities). Score once and record the result.

**Done when** the Rooms, Radar, Routing and What-if pages show *real* prices for at least one city, labelled with source and fetch date; reliability comes from real rechecks; and the README has a real-room holdout number.

### W3. Ranking and price impact on real bookings (days 2–4).

- Train LightGBM LambdaMART on Expedia ICDM 2013 (offline Python, `tools/ltr/`). Report NDCG@38 on a held-out split next to the 5th-place result (0.531).
- Build the **impact estimate**: using the `comp*_rate` fields, measure booking rate when the hotel is cheaper, equal or dearer than competitors (with stars, review score and position held fixed). This gives a real-data elasticity: "being cheapest raises booking odds by X".
- Port the model to the app: `dump_model()` to JSON, plus a 30-line JS tree scorer. Feature names line up with Lumina's (price, stars, review score, refundable, location).
- Check the Kaggle data rules. Use for a hackathon demo is normally fine; say "research data" on the slide.

**Done when** Ranking Studio says "trained on 10M real Expedia impressions, NDCG@38 = …", and DEMO.md's impact numbers use the measured elasticity instead of simulation.

### W4. An independent benchmark (days 3–4).

- Run the POI matcher on the **Foursquare Location Matching** data, with the same evaluation the competition used (mean Jaccard/IoU). Report it next to the public leaderboard. Check the data rules first.
- Run **Splink** on our live hotel catalogue with the same blocking, and report F1 side by side.
- A second person blind-labels 200 random hotel pairs. Report Cohen's kappa and F1 on their labels.

**Done when** the README has three independent accuracy figures: Wikidata IDs, Foursquare, and a second human labeller.

### W5. More real sources, with India in focus (days 3–5).

- Add **Overture Places** and **Foursquare OS Places** adapters (filter to the lodging and attraction categories). First check how much the two overlap at source, so we don't count one record twice as two "suppliers".
- Add a GERS ID to each golden record (from Overture). Exports carry it.
- Ingest **Goa, Jaipur, Delhi, Mumbai** next to Dubai, Bangkok and Singapore. TBO is an Indian company and the judges will notice.

**Done when** there are 5+ independent sources and 7+ cities, every golden record that has an Overture match carries a GERS ID, and eval reports per-city numbers.

### W6. Multilingual names (days 5–6).

- Add `multilingual-e5-small` (ONNX, 384-d, ~50 MB, runs in Node via `@huggingface/transformers`) as (a) an extra blocking key, by nearest neighbours on the name embedding, and (b) one extra name feature level in FS.
- Add old_name / alt_name / name:en from OSM and Wikidata (P1448 official name; P1365/P1366 replaces/replaced by) as aliases. This fixes the renamed-hotel misses.
- Apply the same to attractions, to raise recall from 0.847 towards 0.90.

**Done when** Bangkok hand-checked F1 is ≥ 0.92, attraction recall is ≥ 0.90 at precision ≥ 0.96, and no city drops by more than 0.01.

### W7. A language model for the uncertain pairs only (day 6).

- Send only the review-band pairs (~413) to an LLM judge (for example Claude Haiku) with both records and the FS evidence. It answers same / different / unsure, with a reason.
- Measure it on the hand-checked pairs: does the LLM beat "send all 413 to a human"? Show the cost per 1,000 hotels and the latency.
- Ship it only if it helps. If it does, the pitch is: "humans review only where the model and the LLM disagree."

**Done when** eval prints LLM-judge precision and recall on the review band, plus cost, and the Review page shows the LLM's reason next to each pair.

### W8. Images (day 7).

- Stage 1: pHash (Hamming ≤ 8). Stage 2: CLIP cosine ≥ 0.93 for near-duplicates (crops, resizes, watermarks).
- Quality: resolution, blur (variance of the Laplacian) and CLIP zero-shot tags (facade, room, bathroom, pool, lobby). The gallery order is cover photo first, then one per tag.
- Test on Hotelbeds content images (open data has too few photos).

**Done when** dedup precision is ≥ 95% on 50 hand-checked hotels, and each golden record shows a "12 photos from 3 suppliers, 4 duplicates removed" line.

### W9. Industry-standard output (day 7).

- Map room class, bed, board and view to **OpenTravel Alliance codes**, and hotels to GERS IDs, in the CSV and JSON exports.
- Add a "new room words" queue: tokens the parser didn't know, ranked by how often they appear. One click adds a word to the dictionary (the GIATA pattern).

**Done when** the export validates against the OTA code lists and the Rooms page shows the unknown-word queue.

### W10. Server-side, incremental (day 8).

- Run the engine in a server worker thread. The browser only displays results.
- Incremental update: a new supplier file is matched against existing entities without re-running everything, and entity IDs stay stable. Test it.
- Benchmark one large real region (all hotels in India from Overture + OSM + FSQ) and report time and memory.

**Done when** adding one city's new listings takes seconds, keeps every existing entity ID, and the India run time is in the README.

### W11. The business story (day 9).

- One impact slide in TBO's terms, built from TBO's public annual report (hotel bookings, GTV) times our measured effects: duplicate share removed (real), price-competitiveness elasticity (real, Expedia), confirmation lift (real rechecks if keys arrive, otherwise labelled simulated). Show it as a range, with every assumption listed.
- An "online experiment plan" slide: A/B on TBO search pages with metrics conversion, cancellations and support tickets; a latency budget (the Booking.com lesson); and the rollout per market.
- Positioning slide: "Vervotech charges $399+/month and publishes no test set. Lumina is open, reproducible, and here are our numbers."

### W12. Demo (day 10).

- **3-minute path:** Landing → Conrad Bangkok golden record (multi-source, real prices) → Review with the LLM reason, press Y/N → Tours (Lunch vs No meal, real Hotelbeds activity) → Ranking trained on real bookings → impact slide.
- Record a backup video. Do two dry runs with a timer. Prepare Q&A answers for: EM, average linkage, NDCG, "who labelled it", "what if TBO has 1M hotels", "why not just use GPT".

## If time is short

| Days you have | Do |
|---|---|
| 2 | W0, W1, W3 (no keys needed), W12 |
| 5 | add W2 (if keys arrive), W4, W5 India cities |
| 10 | everything above |

## Don't

- Don't replace the FS + EM core with an LLM. It is fast, explainable and cheap, and that is the moat.
- Don't add more pages. Make the existing five demo pages excellent.
- Don't scrape Booking, Expedia or Agoda (terms of service). Use APIs and open data only.
- Never show a simulated number without the word "simulated" next to it.

## Sources

- Library comparison (Splink, dedupe, recordlinkage): https://dev.to/benzsevern/goldenmatch-vs-splink-vs-dedupe-vs-recordlinkage-a-practical-comparison-1akf ; enterprise ER evaluation: https://arxiv.org/pdf/2508.03767
- AnyMatch: https://arxiv.org/html/2409.04073v2 ; cross-dataset EM study (EDBT 2025): https://pure.uva.nl/ws/files/331179344/A_Deep_Dive_Into_Cross-Dataset_Entity_Matching_with_Large_and_Small_Language_Models.pdf
- Foursquare Location Matching: https://foursquare.com/resources/blog/developer/finding-the-right-poi-match/
- Overture Places: https://docs.overturemaps.org/guides/places ; GERS: https://docs.overturemaps.org/blog/2025/06/25/getting-started-gers/ ; OpenTravel joins Overture: https://www.linuxfoundation.org/press/opentravel-alliance-joins-overture-maps-foundation-to-power-connected-ai-ready-travel-infrastructure
- Foursquare OS Places: https://docs.foursquare.com/data-products/docs/fsq-places-open-source
- Expedia ICDM 2013 (5th place paper): https://arxiv.org/pdf/1311.7679
- Trivago RecSys 2019: https://recsys.acm.org/recsys19/challenge/
- Amadeus Self-Service shutdown: https://www.phocuswire.com/amadeus-shut-down-self-service-apis-portal-developers
- Hotelbeds developer portal: https://developer.hotelbeds.com/documentation
- TBO API access (third-party guide): https://www.vervotech.com/hub/integrations/tbo-hotel-api/
- Vendors: https://www.altexsoft.com/blog/hotel-mapping-tools-how-giata-gimmonix-databindr-and-other-solutions-work/ , https://gimmonix.com/news/how-does-room-mapping-work , https://vervotech.com/blog/what-is-hotel-mapping-and-why-it-matters/
- Image dedup (pHash then CLIP): https://arxiv.org/pdf/2603.25091 , https://roboflow.com/blog/deduplicate-dataasets-clip-gaudi2
- multilingual-e5-small for Transformers.js: https://huggingface.co/Xenova/multilingual-e5-small
- LightGBM model dump: https://docs.vespa.ai/en/lightgbm.html
- Booking.com, 150 ML models: https://blog.acolyer.org/2019/10/07/150-successful-machine-learning-models/

## Progress log

### 2026-11-18, build session 1

| Item | Status | What exists now |
|---|---|---|
| W0 traps | done | Landing hero shows the server's live-catalogue numbers (F1 vs Wikidata IDs), falls back to the simulated run labelled "simulated". Hotel list sorted by distinct sources. Amadeus marked retired (README, .env.example, Sources page). DEMO.md states how the 147 pairs were labelled. **Still yours: re-check the 147 verdicts.** |
| W1 keys | yours | Email TBO API support and the organisers; register a Hotelbeds evaluation key. |
| W2 real prices | ready for keys | Record/replay of supplier answers (`LUMINA_RECORD` / `LUMINA_REPLAY`, server/feeds/tape.mjs): no secrets on disk, replay needs no keys or network, tested. **New: LiteAPI adapter** (free self-serve sandbox key): rooms, board, cancellation deadlines, payment type, fees paid at the hotel added to the compared price, Booking.com reference price shown per offer. **New: OCTO adapter** (any OCTO tours supplier; free Ventrata test credentials): one listing per option with structured inclusions, exclusions, duration, admission, pickup, cancellation cutoff. Both tested against documented response shapes. **Yours: the two free signups.** |
| W3 real bookings | ready for data | tools/ltr: LambdaMART training + NDCG vs Expedia's own order, price-competitiveness effect (logit on random-order searches, clustered SE). Verified end to end on a FAKE file with planted effects (recovered inside 95% CI). JS scorer src/engine/gbdt.js matches LightGBM to 1e-9 (test). Ranking Studio shows the real numbers once `public/models/expedia/*.json` exist. **Needs Kaggle train.csv.** |
| W4 independent proof | partly | Splink 4 baseline on the same listings, scored by the same rules (tools/splink_baseline.py + eval `--clusters`). Foursquare Location Matching benchmark tool (tools/fsq-benchmark.mjs, mean IoU like the competition) **needs Kaggle train.csv**. Second labeller: yours. |
| W5 more sources, India | done | Overture Maps (GERS IDs, newest release from STAC) and Foursquare OS Places (open Nov 2024 snapshot, or current release with HF token) via DuckDB. Goa, Jaipur, Delhi, Mumbai added. Operators that one source lists 4+ times in a city ("Waytostay") are dropped. |
| W6 names | partly | Aliases: OSM old/alt/official names, Wikivoyage `alt`, Wikidata alt labels + official name + replaced hotel, Overture other-language names. Matcher compares every name pair, blocks on alias words; also the name without an operator suffix (", Firmdale Hotels"). Attractions now match on aliases too (recall 0.805 → 0.817). Embeddings not done. |
| W7 LLM judge | ready for a key | tools/llm-review.mjs: review band only, claude-opus-5-5, low effort, structured output, server-side refusal fallback, dry run by default. Measures itself against the hand-checked pairs. **Run costs money: `npm run llm-review -- --run --limit 50`.** |
| W8 images | done | `npm run images`: size, SHA-1 and perceptual hash per photo; duplicates dropped by picture, tiny ones dropped, cover = most sources then quality. |
| W9 standards | done | Export carries `gers_id`, `ota_bed_code` (BED list), `ota_meal_plan_code` (MPT list), tested. GERS ID shown on the golden record. |
| W10 server/incremental | not done | Golden record now uses the medoid pin and flags "pins disagree by X km". |
| W11/W12 story, demo | see DEMO.md | |
| 2026-11-19 full-catalogue check | done | Eval on 9 cities, 23,780 hotel listings. Found and fixed: Hilton subdomains read as different sites, a misplaced pin vetoing merges, unseen pairs assumed different, OYO's call-centre number chaining 17 homes, Cœur/Coeur. Eval now scores pairs across sources (the PS case) apart from pairs inside one source (Wikidata's own OYO duplicates). Across sources, hand-checked: precision 0.986, recall 0.966, F1 0.976. 33 new hand verdicts, including two real false merges (The Dorchester / 45 Park Lane). |
| Sightseeing ranking (live) | done | Real signals only (Wikipedia coverage, independent sources, guide pick, photo, info), "why this position" per card, checked against Wikipedia page views the ranker never reads (`npm run rank-eval`): NDCG@10 0.947 vs most-listings 0.841, random 0.700. |
| 2026-11-19 second pass | done | Attractions: same-point rule (two sources at one point copied the coordinates; 199 of 200 labelled pairs agree), spelling tolerance capped at two letters (St Mary Aldermanbury ≠ Aldermary), demolished or closed Wikidata items no longer fetched (Old St Paul's, closed hotels), 36 hand verdicts: hand-checked F1 0.904 (P 0.989). Hotels: brand names written as one word ("Newhotel Roblin"), 24 more verdicts (204): across sources hand-checked F1 0.979 (P 0.988, R 0.970), none unjudged. Photo facts now reach the eval. `npm run doctor` shows which suppliers are live and probes a pasted key in memory. |
| 2026-11-19 ranking measured | done | Attraction ranking weights tuned leave-one-city-out on 12 months of page views (1,804 attractions, 8 cities): notability first in every fold, held-out NDCG@10 0.946; shipped 0.85/0.03/0.03/0.03/0.06 scores 0.947 (was 0.901 with hand-set weights). Hotels the same way (191 hotels, 4 cities): held-out 0.958, shipped 0.965 (was 0.920). Live Feed rebuilt to explain itself; it exposed a wrong merge (Aerotech/Aeropath), fixed by capping spelling tolerance and not reading road numbers as house numbers. |
