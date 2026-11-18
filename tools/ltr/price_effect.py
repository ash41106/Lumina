"""How much does being cheaper than competitors raise the chance a hotel is booked? Measured on real searches.

    tools/.venv/Scripts/python tools/ltr/price_effect.py <train.csv> [--out public/models/expedia] [--fraction 0.3]
        [--label "Expedia ICDM 2013"]

The Expedia data records, for each hotel shown, whether Expedia's price was lower (+1), equal (0) or higher (-1)
than up to eight competitors. Each impression is put in one group: cheaper than at least one competitor and dearer
than none ("cheaper"), the reverse ("dearer"), both ("mixed"), or equal to every competitor with data ("equal").

To keep the list position from muddying the answer, the main estimate uses only the searches Expedia showed in
RANDOM order (random_bool = 1), where position is independent of price. A logistic regression adds stars, review
score, location score, relative price, brand and promotion as controls, with standard errors clustered by search.
Result: booking rate per group, odds ratios with 95% intervals, and the average lift in booking probability.
"""
import argparse
import json
import os

import numpy as np
import pandas as pd
import statsmodels.formula.api as smf

from expedia_common import features, load


def group(row_cheaper, row_dearer):
    return np.where((row_cheaper > 0) & (row_dearer == 0), "cheaper",
                    np.where((row_dearer > 0) & (row_cheaper == 0), "dearer",
                             np.where((row_cheaper > 0) & (row_dearer > 0), "mixed", "equal")))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("csv")
    ap.add_argument("--out", default="tools/out/expedia")
    ap.add_argument("--fraction", type=float, default=1.0)
    ap.add_argument("--label", default="Expedia ICDM 2013 (Kaggle)")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    df = features(load(a.csv, a.fraction))
    df = df[df["comp_known"] > 0].copy()
    df["grp"] = pd.Categorical(group(df["comp_cheaper"], df["comp_dearer"]), categories=["equal", "cheaper", "dearer", "mixed"])
    for c in ["stars", "review", "location", "price_rel"]:
        df[c] = df[c].fillna(df[c].median())
    rnd = df[df["random_bool"] == 1].copy()

    def rates(part):
        t = part.groupby("grp", observed=False)["booking_bool"].agg(["mean", "size"])
        return {g: {"booking_rate": round(float(r["mean"]), 5), "impressions": int(r["size"])} for g, r in t.iterrows()}

    fit = smf.logit("booking_bool ~ C(grp) + stars + review + location + price_rel + brand + promotion", data=rnd).fit(
        disp=0, cov_type="cluster", cov_kwds={"groups": rnd["srch_id"]})
    ci = fit.conf_int()
    odds = {}
    for g in ["cheaper", "dearer", "mixed"]:
        k = f"C(grp)[T.{g}]"
        odds[g] = {"odds_ratio": round(float(np.exp(fit.params[k])), 3),
                   "ci95": [round(float(np.exp(ci.loc[k, 0])), 3), round(float(np.exp(ci.loc[k, 1])), 3)],
                   "p": float(fit.pvalues[k])}
    # Average lift: every impression scored as "cheaper" vs as "equal", other features as they are.
    as_cheaper = fit.predict(rnd.assign(grp=pd.Categorical(["cheaper"] * len(rnd), categories=df["grp"].cat.categories)))
    as_equal = fit.predict(rnd.assign(grp=pd.Categorical(["equal"] * len(rnd), categories=df["grp"].cat.categories)))
    result = {
        "data": a.label,
        "method": "logit on searches shown in random order, controls: stars, review, location, relative price, brand, promotion; SE clustered by search",
        "impressions_with_competitor_data": int(len(df)), "random_order_impressions": int(len(rnd)),
        "booking_rate_random_order": rates(rnd), "booking_rate_all": rates(df),
        "odds_vs_equal": odds,
        "avg_booking_prob": {"as_cheaper": round(float(as_cheaper.mean()), 5), "as_equal": round(float(as_equal.mean()), 5),
                             "relative_lift": round(float(as_cheaper.mean() / as_equal.mean() - 1), 4)},
    }
    with open(os.path.join(a.out, "price-effect.json"), "w") as f:
        json.dump(result, f, indent=1)
    o = odds["cheaper"]
    print(f"[{a.label}] {len(rnd)} impressions in random-order searches")
    print(f"  cheaper than a competitor vs equal: odds ratio {o['odds_ratio']} (95% CI {o['ci95'][0]}-{o['ci95'][1]})")
    print(f"  dearer than a competitor vs equal: odds ratio {odds['dearer']['odds_ratio']} (95% CI {odds['dearer']['ci95'][0]}-{odds['dearer']['ci95'][1]})")
    print(f"  average booking probability: {result['avg_booking_prob']['as_equal']:.4f} -> {result['avg_booking_prob']['as_cheaper']:.4f} "
          f"({result['avg_booking_prob']['relative_lift'] * 100:+.1f}%)")
    print(f"  wrote {a.out}/price-effect.json")


if __name__ == "__main__":
    main()
