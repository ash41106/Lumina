"""A small FAKE file in the exact column layout of the Expedia ICDM 2013 training data, with known effects planted.

It exists only to check that train_expedia.py and price_effect.py run end to end and recover effects we put in,
before the real data is downloaded. Nothing here is real and no number from it is ever reported.

    tools/.venv/Scripts/python tools/ltr/make_fake_expedia.py tools/out/fake-expedia.csv
Like the real file, some review scores, location scores and price histories are missing.
Planted: being cheaper than a competitor raises booking log-odds by +0.6, dearer lowers it by -0.6;
review score, stars and location help; when the list is not randomised (random_bool = 0), higher positions help.
"""
import sys

import numpy as np
import pandas as pd

TRUE_CHEAPER, TRUE_DEARER = 0.6, -0.6


def main(out, searches=4000, seed=7):
    rng = np.random.default_rng(seed)
    rows = []
    prop_quality = {}
    for s in range(1, searches + 1):
        n = int(rng.integers(15, 35))
        dest = int(rng.integers(1, 60))
        rand = int(rng.random() < 0.3)
        props = rng.choice(5000, size=n, replace=False)
        stay = int(rng.integers(1, 6))
        feats = []
        for p in props:
            q = prop_quality.setdefault(int(p), rng.normal())
            stars = int(np.clip(round(3 + q + rng.normal(0, 0.7)), 1, 5))
            review = float(np.clip(round((3.6 + 0.5 * q + rng.normal(0, 0.4)) * 2) / 2, 0, 5))
            loc2 = float(np.clip(rng.beta(2, 8) + 0.05 * q, 0, 1))
            price = float(np.exp(4.4 + 0.25 * stars + rng.normal(0, 0.35)))
            comp = [int(rng.choice([-1, 0, 1, 9], p=[0.15, 0.25, 0.15, 0.45])) for _ in range(8)]
            feats.append((p, stars, review, loc2, price, comp))
        # Expedia's own order (when not random) favours quality a little; random lists are shuffled.
        order = rng.permutation(n) if rand else np.argsort([-(f[1] + f[2] + 3 * f[3]) + rng.normal(0, 1.5) for f in feats])
        prices = np.array([f[4] for f in feats])
        logits = []
        for pos, k in enumerate(order, start=1):
            p, stars, review, loc2, price, comp = feats[k]
            cheaper = any(c == 1 for c in comp)
            dearer = any(c == -1 for c in comp)
            z = (-4.2 + 0.35 * review + 0.15 * stars + 2.0 * loc2 - 0.9 * (price / prices.mean() - 1)
                 + (TRUE_CHEAPER if cheaper else 0) + (TRUE_DEARER if dearer else 0)
                 - (0 if rand else 0.06 * pos))
            logits.append(z)
            row = {
                "srch_id": s, "date_time": "2013-01-01 00:00:00", "site_id": 5, "visitor_location_country_id": 219,
                "visitor_hist_starrating": None, "visitor_hist_adr_usd": None, "prop_country_id": 219, "prop_id": int(p),
                "prop_starrating": stars, "prop_review_score": None if rng.random() < 0.08 else review, "prop_brand_bool": int(rng.random() < 0.6),
                "prop_location_score1": round(float(rng.uniform(0, 7)), 2), "prop_location_score2": None if rng.random() < 0.2 else round(loc2, 4),
                "prop_log_historical_price": 0 if rng.random() < 0.15 else round(float(np.log(price) + rng.normal(0, 0.1)), 2), "position": pos,
                "price_usd": round(price, 2), "promotion_flag": int(rng.random() < 0.2), "srch_destination_id": dest,
                "srch_length_of_stay": stay, "srch_booking_window": int(rng.integers(0, 120)), "srch_adults_count": 2,
                "srch_children_count": 0, "srch_room_count": 1, "srch_saturday_night_bool": int(rng.random() < 0.5),
                "srch_query_affinity_score": None, "orig_destination_distance": None, "random_bool": rand,
            }
            for c in range(1, 9):
                v = comp[c - 1]
                row[f"comp{c}_rate"] = None if v == 9 else v
                row[f"comp{c}_inv"] = None if v == 9 else 0
                row[f"comp{c}_rate_percent_diff"] = None if v == 9 else int(rng.integers(1, 30))
            rows.append(row)
        # At most one booking per search, clicks around it.
        probs = 1 / (1 + np.exp(-np.array(logits)))
        booked = -1
        if rng.random() < 0.7:
            booked = int(rng.choice(len(probs), p=probs / probs.sum()))
        base = len(rows) - n
        for k in range(n):
            r = rows[base + k]
            r["booking_bool"] = int(k == booked)
            r["click_bool"] = int(k == booked or rng.random() < probs[k] * 0.8)
            r["gross_bookings_usd"] = round(r["price_usd"] * stay, 2) if k == booked else None
    pd.DataFrame(rows).to_csv(out, index=False)
    print(f"wrote {len(rows)} FAKE rows ({searches} searches) to {out}")


if __name__ == "__main__":
    main(sys.argv[1])
