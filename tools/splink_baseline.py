"""Splink baseline for hotel de-duplication, scored by Lumina's own evaluation.

Splink (UK Ministry of Justice, open source) is the most used Fellegi-Sunter library. This gives it the same
listings and the same fields Lumina uses, with a standard setup from Splink's documentation: Jaro-Winkler on
names and addresses, distance bands, exact phone, website and stars; u from random pairs, m from EM, no labels.
It is not tuned on our truth data, and neither is Lumina.

Usage (from the project root):
    node tools/eval.mjs --live-only --export-hotels tools/out/hotels.csv
    tools/.venv/Scripts/python tools/splink_baseline.py tools/out/hotels.csv tools/out/splink-clusters.json
    node tools/eval.mjs --live-only --clusters tools/out/splink-clusters.json
"""
import json
import re
import sys
import time
import unicodedata

import pandas as pd
import splink.comparison_library as cl
from splink import DuckDBAPI, Linker, SettingsCreator, block_on

THRESHOLD = 0.8  # same cut as Lumina's default


def clean(s):
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", s)).strip() or None


def page(u):
    """Host and path, without query, language prefix or trailing slash: one hotel's own page."""
    m = re.match(r"^https?://(?:www\.|m\.)?([^/?#]+)([^?#]*)", str(u or "").lower())
    if not m:
        return None
    path = re.sub(r"^/[a-z]{2}(?:[-_][a-z]{2})?(?=/|$)", "", m.group(2)).rstrip("/")
    return m.group(1) + path


def main(src, out):
    df = pd.read_csv(src, dtype={"phone": str, "unique_id": str})
    df["name"] = df["name"].map(clean)
    df["address"] = df["address"].map(clean)
    # The same two clean-ups Lumina applies, so neither matcher is fed evidence that chains different hotels:
    # a phone given by 4+ differently named listings is a central reservations line, and a bare home page shared
    # by several listings is a chain's or a booking site's, not the hotel's own page.
    names_per_phone = df.dropna(subset=["phone"]).groupby("phone")["name"].nunique()
    df.loc[df["phone"].isin(names_per_phone[names_per_phone >= 4].index), "phone"] = None
    df["url"] = df["url"].map(page)
    bare = df["url"].dropna()
    bare = bare[~bare.str.contains("/")]
    shared = bare.value_counts()
    df.loc[df["url"].isin(shared[shared > 2].index), "url"] = None
    df["name_start"] = df["name"].map(lambda s: (s or "")[:4] or None)
    df["lat_cell"] = (df["lat"] / 0.012).round().astype(int)
    df["lng_cell"] = (df["lng"] / 0.012).round().astype(int)
    df = df.where(pd.notnull(df), None)

    settings = SettingsCreator(
        link_type="dedupe_only",
        unique_id_column_name="unique_id",
        comparisons=[
            cl.JaroWinklerAtThresholds("name", [0.95, 0.88, 0.75]),
            cl.DistanceInKMAtThresholds("lat", "lng", [0.075, 0.25, 0.8, 3]),
            cl.JaroWinklerAtThresholds("address", [0.9, 0.75]),
            cl.ExactMatch("phone"),
            cl.ExactMatch("url"),
            cl.ExactMatch("stars"),
        ],
        # Same candidate generation as Lumina: nearby on the map, same name start in the city, same phone or site.
        blocking_rules_to_generate_predictions=[
            block_on("lat_cell", "lng_cell"),
            block_on("city", "name_start"),
            block_on("phone"),
            block_on("url"),
        ],
        retain_intermediate_calculation_columns=False,
    )
    t0 = time.time()
    linker = Linker(df, settings, db_api=DuckDBAPI())
    linker.training.estimate_probability_two_random_records_match([block_on("phone"), block_on("city", "name")], recall=0.7)
    linker.training.estimate_u_using_random_sampling(max_pairs=2e6, seed=1)
    linker.training.estimate_parameters_using_expectation_maximisation(block_on("lat_cell", "lng_cell"))
    linker.training.estimate_parameters_using_expectation_maximisation(block_on("city", "name_start"))
    pred = linker.inference.predict(threshold_match_probability=0.05)
    clusters = linker.clustering.cluster_pairwise_predictions_at_threshold(pred, THRESHOLD).as_pandas_dataframe()
    secs = time.time() - t0
    assign = {str(r.unique_id): str(r.cluster_id) for r in clusters.itertuples()}
    with open(out, "w", encoding="utf-8") as f:
        json.dump(assign, f)
    print(f"splink: {len(df)} listings -> {clusters['cluster_id'].nunique()} hotels in {secs:.1f} s (threshold {THRESHOLD}); wrote {out}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
