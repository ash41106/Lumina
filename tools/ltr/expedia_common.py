"""Shared loading and features for the Expedia ICDM 2013 data ("Personalize Expedia Hotel Searches", Kaggle).

Get the data: kaggle.com/c/expedia-personalized-sort (sign in and accept the competition rules), download
train.csv. The rules allow research use; Lumina uses it only to measure ranking and price effects.

Columns used (from the competition's data description): srch_id, prop_id, position, random_bool, price_usd,
prop_starrating, prop_review_score, prop_location_score1/2, prop_brand_bool, promotion_flag,
prop_log_historical_price, comp1..8_rate (+1 Expedia cheaper than competitor, 0 same, -1 dearer),
comp1..8_inv (+1 competitor has no availability), click_bool, booking_bool.
"""
import numpy as np
import pandas as pd

COMP = range(1, 9)
COLS = (["srch_id", "prop_id", "position", "random_bool", "price_usd", "prop_starrating", "prop_review_score",
         "prop_location_score1", "prop_location_score2", "prop_brand_bool", "promotion_flag", "prop_log_historical_price",
         "click_bool", "booking_bool"]
        + [f"comp{c}_rate" for c in COMP] + [f"comp{c}_inv" for c in COMP])

# The model's inputs, in order. Every one of them is something a multi-supplier catalogue like Lumina's also knows
# about a hotel: its price against the other results, quality signals, and how it is priced against competitors.
FEATURES = ["price_rel", "price_rank", "stars", "review", "location", "location_alt", "brand", "promotion",
            "price_vs_history", "comp_cheaper", "comp_dearer", "comp_known", "comp_unavailable"]


def load(path, fraction=1.0, seed=1):
    """Read the file in chunks, keeping a random share of whole searches (all rows of a search, or none)."""
    keep_mod = max(1, int(round(1 / fraction))) if fraction < 1 else 1
    parts = []
    for chunk in pd.read_csv(path, usecols=lambda c: c in COLS, chunksize=1_000_000, low_memory=False):
        if keep_mod > 1:
            chunk = chunk[(chunk["srch_id"] * 2654435761 + seed) % keep_mod == 0]
        parts.append(chunk)
    df = pd.concat(parts, ignore_index=True)
    for c in COLS:
        if c not in df.columns:
            df[c] = np.nan
    return df


def features(df):
    """Add the model inputs and the label (5 booked, 1 clicked, 0 neither, as in the competition)."""
    g = df.groupby("srch_id")
    price = df["price_usd"].where(df["price_usd"] > 0)
    logp = np.log(price)
    df["price_rel"] = logp - g["price_usd"].transform(lambda s: np.log(s.where(s > 0)).mean())
    df["price_rank"] = g["price_usd"].rank(pct=True)
    df["stars"] = df["prop_starrating"].where(df["prop_starrating"] > 0)
    df["review"] = df["prop_review_score"].where(df["prop_review_score"] > 0)
    df["location"] = df["prop_location_score2"]
    df["location_alt"] = df["prop_location_score1"]
    df["brand"] = df["prop_brand_bool"]
    df["promotion"] = df["promotion_flag"]
    hist = df["prop_log_historical_price"].where(df["prop_log_historical_price"] > 0)
    df["price_vs_history"] = logp - hist
    rates = df[[f"comp{c}_rate" for c in COMP]]
    inv = df[[f"comp{c}_inv" for c in COMP]]
    df["comp_cheaper"] = (rates == 1).sum(axis=1)
    df["comp_dearer"] = (rates == -1).sum(axis=1)
    df["comp_known"] = rates.notna().sum(axis=1)
    df["comp_unavailable"] = (inv == 1).sum(axis=1)
    df["label"] = np.where(df["booking_bool"] == 1, 5, np.where(df["click_bool"] == 1, 1, 0))
    return df


def ndcg(df, score_col, k=38, ascending=False):
    """Mean NDCG@k over searches, gain 2^label - 1 (the competition's metric). Searches with no click are skipped."""
    out = []
    for _, s in df.groupby("srch_id", sort=False):
        if s["label"].max() == 0:
            continue
        order = s.sort_values(score_col, ascending=ascending, kind="mergesort")["label"].to_numpy()[:k]
        ideal = np.sort(s["label"].to_numpy())[::-1][:k]
        disc = 1 / np.log2(np.arange(2, k + 2))
        dcg = ((2.0 ** order - 1) * disc[: len(order)]).sum()
        idcg = ((2.0 ** ideal - 1) * disc[: len(ideal)]).sum()
        out.append(dcg / idcg)
    return float(np.mean(out)) if out else float("nan")
