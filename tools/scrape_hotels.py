"""Collect real hotel listings from Wikivoyage with Scrapling.

Wikivoyage is an open travel guide (text licensed CC BY-SA). Its "Sleep" listings carry a hotel's
name, address, coordinates and phone. Lumina uses them as the real-world base for its supplier feeds.

This scraper is deliberately polite: an honest User-Agent (no browser impersonation), one request
at a time, a pause between requests, and a small page budget per city.

Usage (from the project root):
    python -m venv tools/.venv
    tools/.venv/Scripts/python -m pip install "scrapling[fetchers]"     # Windows
    tools/.venv/Scripts/python tools/scrape_hotels.py
Output: public/data/real-hotels.json
"""
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from scrapling.fetchers import Fetcher

BASE = "https://en.wikivoyage.org/wiki/"
HEADERS = {"User-Agent": "LuminaHackathonBot/1.0 (student hackathon project; low volume)"}
PAUSE_SECONDS = 1.0
MAX_PAGES_PER_CITY = 12
MAX_HOTELS_PER_CITY = 90
OUT = Path(__file__).resolve().parent.parent / "public" / "data" / "real-hotels.json"

# Lumina city -> Wikivoyage article. Big cities keep listings on district sub-pages ("Paris/1st arrondissement"),
# which are discovered from the main article. Regions list their towns explicitly.
CITIES = {
    "Dubai": {"article": "Dubai"},
    "Paris": {"article": "Paris"},
    "Singapore": {"article": "Singapore"},
    "Bangkok": {"article": "Bangkok"},
    "London": {"article": "London"},
    "Bali": {"pages": ["Kuta", "Seminyak", "Ubud", "Sanur", "Legian", "Nusa_Dua", "Jimbaran", "Canggu"]},
    "Istanbul": {"article": "Istanbul"},
    "Tokyo": {"article": "Tokyo"},
    "New York": {"article": "Manhattan"},
    "Goa": {"pages": ["Calangute", "Panaji", "Candolim", "Baga", "Colva", "Anjuna", "Palolem", "Margao", "Vagator", "Arambol", "Benaulim", "Mapusa"]},
}


def fetch(page_name):
    time.sleep(PAUSE_SECONDS)
    try:
        page = Fetcher.get(BASE + page_name, headers=HEADERS, stealthy_headers=False, timeout=30)
    except Exception as err:  # network hiccup: skip this page, keep going
        print(f"    ! {page_name}: {err}")
        return None
    if page.status != 200:
        print(f"    ! {page_name}: HTTP {page.status}")
        return None
    return page


def text_of(node, selector):
    found = node.css(selector)
    return re.sub(r"\s+", " ", found[0].get_all_text(strip=True)).strip() if found else ""


def listings(page):
    """Yield every 'sleep' listing on a page that has coordinates."""
    for card in page.css("bdi.vcard"):
        html = card.html_content
        if '"group":"sleep"' not in html and "number-sleep" not in html:
            continue
        name = text_of(card, ".listing-name")
        lat, lng = text_of(card, ".geo .latitude"), text_of(card, ".geo .longitude")
        if not name or not lat or not lng:
            continue
        try:
            lat, lng = float(lat), float(lng)
        except ValueError:
            continue
        link = card.css(".listing-name a.external")
        yield {
            "name": name,
            "address": text_of(card, ".listing-address") or None,
            "lat": round(lat, 6),
            "lng": round(lng, 6),
            "phone": text_of(card, ".listing-phone") or None,
            "url": link[0].attrib.get("href") if link else None,
            "description": text_of(card, ".listing-content")[:400] or None,
        }


def district_pages(main_page, article):
    seen = []
    for a in main_page.css("a"):
        href = (a.attrib.get("href") or "").split("#")[0].split("?")[0]
        for lead in (BASE, "/wiki/", "./"):  # Scrapling may hand back absolute or relative links
            if href.startswith(lead):
                href = href[len(lead):]
                break
        else:
            continue
        if href.startswith(article + "/") and ":" not in href and href not in seen:
            seen.append(href)
    return seen


def scrape_city(city, spec):
    pages, sources, hotels, seen_names = [], [], [], set()
    if "article" in spec:
        main = fetch(spec["article"])
        if main is not None:
            pages.append((spec["article"], main))
            for name in district_pages(main, spec["article"])[: MAX_PAGES_PER_CITY - 1]:
                pages.append((name, None))
    else:
        pages = [(name, None) for name in spec["pages"][:MAX_PAGES_PER_CITY]]

    for name, page in pages:
        if len(hotels) >= MAX_HOTELS_PER_CITY:
            break
        page = page or fetch(name)
        if page is None:
            continue
        found = 0
        for h in listings(page):
            key = re.sub(r"[^a-z0-9]", "", h["name"].lower())
            if key in seen_names or len(key) < 4:
                continue
            seen_names.add(key)
            hotels.append({**h, "page": name})
            found += 1
            if len(hotels) >= MAX_HOTELS_PER_CITY:
                break
        if found:
            sources.append(BASE + name)
        print(f"    {name}: {found} hotels")
    return hotels, sources


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    result = {
        "source": "Wikivoyage",
        "sourceUrl": "https://en.wikivoyage.org",
        "license": "CC BY-SA 4.0",
        "attribution": "Hotel names, addresses, coordinates and phone numbers from Wikivoyage contributors.",
        "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "tool": "Scrapling",
        "cities": {},
        "pages": {},
    }
    for city, spec in CITIES.items():
        print(f"{city}")
        hotels, sources = scrape_city(city, spec)
        result["cities"][city] = hotels
        result["pages"][city] = sources
        print(f"  -> {len(hotels)} hotels from {len(sources)} pages")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    total = sum(len(v) for v in result["cities"].values())
    print(f"\nSaved {total} hotels to {OUT}")


if __name__ == "__main__":
    main()
