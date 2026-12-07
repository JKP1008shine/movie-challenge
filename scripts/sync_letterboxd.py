"""Copies each player's December Letterboxd diary entries into data/letterboxd.json.

Run every hour by the "Sync Letterboxd" GitHub Action. Reads each player's public
diary feed (https://letterboxd.com/USERNAME/rss/). Entries are only ever added or
annotated, never silently rewritten: the first version seen is kept, and later
changes to the watched date or film are recorded so the site can flag them.
"""
import html, json, os, re, sys, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

START, END = "2026-12-01", "2026-12-31"
OUT = "data/letterboxd.json"

cfg = open("config.js", encoding="utf-8").read()
users = re.findall(r'letterboxd:\s*"([^"]+)"', cfg)
if not users:
    print("No Letterboxd usernames in config.js"); sys.exit(0)

data = {"entries": {}}
if os.path.exists(OUT):
    data = json.load(open(OUT, encoding="utf-8"))
entries = data.setdefault("entries", {})
now = datetime.now(timezone.utc).isoformat(timespec="seconds")

def text(el, tag):
    """Child text by local tag name, whatever namespace address the feed uses."""
    name = tag.split(":")[-1]
    for child in el:
        if child.tag == name or child.tag.endswith("}" + name):
            return (child.text or "").strip()
    return ""

def review_text(desc):
    desc = re.sub(r"<img[^>]*>", " ", desc or "")
    desc = re.sub(r"<br\s*/?>|</p>", "\n", desc)
    desc = re.sub(r"<[^>]+>", " ", desc)
    desc = html.unescape(desc)
    return re.sub(r"[ \t]+", " ", desc).strip()[:2000]

ok = 0
for user in users:
    url = f"https://letterboxd.com/{user}/rss/"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "movie-challenge-sync/1.0 (+github.com)"})
        with urllib.request.urlopen(req, timeout=30) as r:
            root = ET.fromstring(r.read())
    except Exception as e:  # keep what we have if Letterboxd can't be reached
        print(f"Couldn't read {url}: {e}")
        continue
    ok += 1
    present, oldest = set(), None
    for item in root.iter("item"):
        g = text(item, "guid")
        if g: present.add(g)
        try:
            t = parsedate_to_datetime(text(item, "pubDate")).astimezone(timezone.utc).isoformat(timespec="seconds")
            oldest = t if oldest is None or t < oldest else oldest
        except Exception:
            pass
    for item in root.iter("item"):
        watched = text(item, "lb:watchedDate")
        if not watched or not (START <= watched <= END):
            continue
        guid = text(item, "guid")
        pub = text(item, "pubDate")
        try:
            logged = parsedate_to_datetime(pub).astimezone(timezone.utc).isoformat(timespec="seconds")
        except Exception:
            logged = ""
        rec = {
            "user": user,
            "title": text(item, "lb:filmTitle"),
            "year": text(item, "lb:filmYear"),
            "watchedDate": watched,
            "rewatch": text(item, "lb:rewatch").lower() == "yes",
            "tmdbId": text(item, "tmdb:movieId"),
            "link": text(item, "link"),
            "loggedAt": logged,
            "review": review_text(text(item, "description")),
        }
        old = entries.get(guid)
        if old is None:
            rec["firstSeen"] = now
            entries[guid] = rec
            continue
        # Keep the first version; record changes so the site can flag them.
        for key in ("watchedDate", "title", "rewatch"):
            if rec[key] != old.get(key):
                old.setdefault("changes", []).append({"at": now, "field": key, "from": old.get(key), "to": rec[key]})
                old[key] = rec[key]
        old["review"] = rec["review"]  # Instagram link may be added after logging
        old["tmdbId"] = rec["tmdbId"]  # follows the film if the entry is switched to another film
        old["lastSeen"] = now

    # An entry that's gone from the feed, while older entries are still in it, was deleted on Letterboxd.
    for guid, e in entries.items():
        if e.get("user") != user: continue
        gone = guid not in present and oldest is not None and (e.get("loggedAt") or "") >= oldest
        if gone != bool(e.get("removed")):
            e["removed"] = gone
            e.setdefault("changes", []).append({"at": now, "field": "removed", "from": not gone, "to": gone})

if ok:
    data["syncedAt"] = now
    os.makedirs("data", exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1, sort_keys=True)
print(f"Read {ok} of {len(users)} feeds; {len(entries)} December entries stored.")

# ---------- Countries for the world map (just for fun, no points) ----------
# Looks up each film's country of origin on Wikidata by its TMDB id. Free, no key.
# Each film gets ONE main country ("primary"). For co-productions it's the country whose
# official language the film is in (Salaam Bombay! -> India, for Hindi), then the
# director's country. Results go to data/countries.json; unknown films are retried daily.
COUNTRIES = "data/countries.json"
# Countries that no longer exist -> today's country, so they land on the map
HISTORIC = {"Q15180": ("RUS", "Soviet Union"), "Q713750": ("DEU", "West Germany"), "Q16957": ("DEU", "East Germany"),
            "Q33946": ("CZE", "Czechoslovakia"), "Q83286": ("SRB", "Yugoslavia"), "Q36704": ("SRB", "Yugoslavia"),
            "Q8680": ("GBR", "United Kingdom")}

def lookup_countries():
    import urllib.parse
    known = json.load(open(COUNTRIES, encoding="utf-8")) if os.path.exists(COUNTRIES) else {}
    today = now[:10]
    ids = sorted({e.get("tmdbId") for e in entries.values() if e.get("tmdbId")})
    todo = [i for i in ids if i not in known or known[i].get("v") != 2
            or (not known[i].get("countries") and known[i].get("checked") != today)]
    if not todo:
        return
    for start in range(0, len(todo), 50):
        batch = todo[start:start + 50]
        q = """SELECT ?tmdb ?c ?iso ?label (COUNT(DISTINCT ?lang) AS ?langs) (COUNT(DISTINCT ?dir) AS ?dirs) WHERE {
  VALUES ?tmdb { %s }
  ?film wdt:P4947 ?tmdb ; wdt:P495 ?c .
  OPTIONAL { ?c wdt:P298 ?iso . }
  OPTIONAL { ?c rdfs:label ?label . FILTER(LANG(?label) = "en") }
  OPTIONAL { ?film wdt:P364 ?lang . ?c wdt:P37 ?lang . }
  OPTIONAL { ?film wdt:P57 ?dir . ?dir wdt:P27 ?c . }
} GROUP BY ?tmdb ?c ?iso ?label""" % " ".join('"%s"' % i for i in batch if i.isdigit())
        url = "https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(q)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "movie-challenge-sync/1.0 (github.com/JKP1008shine/movie-challenge)",
                                                       "Accept": "application/sparql-results+json"})
            with urllib.request.urlopen(req, timeout=60) as r:
                rows = json.load(r)["results"]["bindings"]
        except Exception as e:
            print(f"Couldn't reach Wikidata: {e}")
            return
        found = {}
        for row in rows:
            tid = row["tmdb"]["value"]
            qid = row["c"]["value"].rsplit("/", 1)[-1]
            code = row.get("iso", {}).get("value", "")
            name = row.get("label", {}).get("value", "")
            if qid in HISTORIC:
                code, name = HISTORIC[qid][0], name or HISTORIC[qid][1]
            if not code:
                continue
            score = 2 * int(row.get("langs", {}).get("value", "0")) + int(row.get("dirs", {}).get("value", "0"))
            lst = found.setdefault(tid, [])
            same = [x for x in lst if x["code"] == code]
            if same:
                same[0]["score"] = max(same[0]["score"], score)
            else:
                lst.append({"code": code, "name": name, "score": score})
        for tid in batch:
            lst = sorted(found.get(tid, []), key=lambda x: (-x["score"], x["name"]))
            known[tid] = {"countries": [{"code": x["code"], "name": x["name"]} for x in lst],
                          "primary": lst[0]["code"] if lst else "", "checked": today, "v": 2}
    with open(COUNTRIES, "w", encoding="utf-8") as f:
        json.dump(known, f, ensure_ascii=False, indent=1, sort_keys=True)
    print(f"Countries: {sum(1 for v in known.values() if v['countries'])} of {len(known)} films found on Wikidata.")

try:
    lookup_countries()
except Exception as e:  # the map is optional; never break the diary sync
    print(f"Country lookup skipped: {e}")
