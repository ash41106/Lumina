"""Learning to rank on real hotel searches: LightGBM LambdaMART on the Expedia ICDM 2013 data.

    tools/.venv/Scripts/python tools/ltr/train_expedia.py <train.csv> [--out public/models/expedia] [--fraction 0.3]
        [--trees 400] [--label "Expedia ICDM 2013"] [--parity 200]

Splits by search (80% train, 20% test, seeded), trains on train, and reports NDCG@38 (the competition metric)
and NDCG@10 on test for: Expedia's own live order, cheapest first, best reviewed first, most stars first, random,
and the learned model; also on the searches Expedia showed in random order (no position bias).

Writes to --out: metrics.json (everything above), model.json (LightGBM dump_model, read by src/engine/gbdt.js),
and with --parity N, parity.json (N test rows with Python's scores, so the JavaScript scorer can be checked).
"""
import argparse
import json
import os
import time

import lightgbm as lgb
import numpy as np

from expedia_common import FEATURES, features, load, ndcg


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("csv")
    ap.add_argument("--out", default="tools/out/expedia")
    ap.add_argument("--fraction", type=float, default=1.0, help="share of searches to use (whole searches)")
    ap.add_argument("--trees", type=int, default=400)
    ap.add_argument("--leaves", type=int, default=31)
    ap.add_argument("--label", default="Expedia ICDM 2013 (Kaggle)")
    ap.add_argument("--parity", type=int, default=0)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    t0 = time.time()
    df = features(load(a.csv, a.fraction))
    rng = np.random.default_rng(1)
    ids = df["srch_id"].unique()
    test_ids = set(rng.choice(ids, size=len(ids) // 5, replace=False))
    is_test = df["srch_id"].isin(test_ids)
    train, test = df[~is_test].sort_values("srch_id"), df[is_test].copy()

    model = lgb.LGBMRanker(objective="lambdarank", n_estimators=a.trees, learning_rate=0.05, num_leaves=a.leaves,
                           min_child_samples=100, subsample=0.8, subsample_freq=1, colsample_bytree=0.8,
                           lambdarank_truncation_level=38, random_state=1, verbose=-1)
    model.fit(train[FEATURES], train["label"], group=train.groupby("srch_id", sort=True).size().to_numpy())
    test["learned"] = model.predict(test[FEATURES])
    test["rand"] = rng.random(len(test))

    def report(part):
        return {
            "searches": int(part["srch_id"].nunique()),
            "ndcg38": {
                "expedia_order": ndcg(part, "position", ascending=True),
                "cheapest_first": ndcg(part, "price_usd", ascending=True),
                "best_reviewed_first": ndcg(part, "review"),
                "most_stars_first": ndcg(part, "stars"),
                "random": ndcg(part, "rand"),
                "learned": ndcg(part, "learned"),
            },
            "ndcg10": {"expedia_order": ndcg(part, "position", 10, True), "cheapest_first": ndcg(part, "price_usd", 10, True), "learned": ndcg(part, "learned", 10)},
        }

    imp = model.booster_.feature_importance(importance_type="gain")
    metrics = {
        "data": a.label,
        "rows": int(len(df)), "searches": int(df["srch_id"].nunique()),
        "bookings": int(df["booking_bool"].sum()), "clicks": int(df["click_bool"].sum()),
        "trees": a.trees, "features": FEATURES,
        "importance": {f: round(float(v / imp.sum()), 4) for f, v in sorted(zip(FEATURES, imp), key=lambda x: -x[1])},
        "test_all": report(test),
        "test_random_order": report(test[test["random_bool"] == 1]),
        "seconds": round(time.time() - t0, 1),
    }
    with open(os.path.join(a.out, "metrics.json"), "w") as f:
        json.dump(metrics, f, indent=1)
    with open(os.path.join(a.out, "model.json"), "w") as f:
        json.dump(model.booster_.dump_model(), f)
    if a.parity:
        rows = test.head(a.parity)
        X = rows[FEATURES].astype(float).to_numpy()
        with open(os.path.join(a.out, "parity.json"), "w") as f:
            json.dump({"data": a.label, "features": FEATURES, "model": model.booster_.dump_model(),
                       "rows": [[None if np.isnan(v) else float(v) for v in r] for r in X],
                       "scores": [float(s) for s in model.predict(rows[FEATURES])]}, f)

    n = metrics["test_all"]["ndcg38"]
    print(f"[{a.label}] {metrics['searches']} searches, {metrics['bookings']} bookings, {metrics['seconds']} s")
    print("  NDCG@38 on held-out searches: " + "  ".join(f"{k} {v:.4f}" for k, v in n.items()))
    r = metrics["test_random_order"]["ndcg38"]
    print(f"  ...on searches shown in random order: expedia_order {r['expedia_order']:.4f}  learned {r['learned']:.4f}")
    print(f"  wrote {a.out}/metrics.json and model.json")


if __name__ == "__main__":
    main()
