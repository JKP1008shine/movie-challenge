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
# Each film gets ONE main country. First choice: the "Country" line of the film's English
# Wikipedia infobox ("wiki"; for several, the first one). Fallback ("primary"): among
# Wikidata's countries of origin, the one whose official language the film is in, then
# the director's. Results go to data/countries.json; unknown films are retried daily.
COUNTRIES = "data/countries.json"
# Countries that no longer exist -> today's country, so they land on the map
UA = {"User-Agent": "movie-challenge-sync/1.0 (github.com/JKP1008shine/movie-challenge)"}

def infobox_country(wikitext):
    """First country on the infobox's "country" line, as plain text ("" if none)."""
    m = re.search(r"^\s*\|\s*country\s*=(.*?)(?=^\s*\||^\s*\}\})", wikitext or "", re.M | re.S | re.I)
    if not m:
        return ""
    v = m.group(1)
    v = re.sub(r"<!--.*?-->", "", v, flags=re.S)
    v = re.sub(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>", "", v, flags=re.S | re.I)
    v = re.sub(r"\{\{\s*(?:efn|refn|sfn|citation needed|cn)\b[^{}]*\}\}", "", v, flags=re.I)
    v = re.sub(r"\[\[([^\]|]*)\|[^\]]*\]\]", r"\1", v)   # [[India|Indian]] -> India
    v = re.sub(r"\[\[([^\]]*)\]\]", r"\1", v)            # [[India]] -> India
    v = re.sub(r"\{\{\s*(?:plain ?list|ubl|unbulleted list|hlist|flat ?list|flag|flagcountry|flagicon|film|nowrap)\s*\|?", "", v, flags=re.I)
    v = v.replace("}}", "").replace("{{", "")
    for part in re.split(r"<br\s*/?>|\n|\*|\||,|;|/| and ", v, flags=re.I):
        part = re.sub(r"\(.*?\)|'{2,}|<[^>]+>", "", part).strip(" .:")
        if part and "=" not in part:
            return part
    return ""

def wikipedia_country(title):
    import urllib.parse
    url = ("https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main"
           "&rvsection=0&format=json&formatversion=2&redirects=1&titles=" + urllib.parse.quote(title))
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        pages = json.load(r).get("query", {}).get("pages", [])
    for pg in pages:
        for rev in pg.get("revisions", []):
            return infobox_country(rev.get("slots", {}).get("main", {}).get("content", ""))
    return ""

HISTORIC = {"Q15180": ("RUS", "Soviet Union"), "Q713750": ("DEU", "West Germany"), "Q16957": ("DEU", "East Germany"),
            "Q33946": ("CZE", "Czechoslovakia"), "Q83286": ("SRB", "Yugoslavia"), "Q36704": ("SRB", "Yugoslavia"),
            "Q8680": ("GBR", "United Kingdom")}

def wd_get(url, accept="application/json", tries=2):
    """GET JSON from Wikidata/Wikipedia. On "too many requests", wait a minute and try once more."""
    import time, urllib.error
    for n in range(tries):
        try:
            req = urllib.request.Request(url, headers=dict(UA, Accept=accept))
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429 and n + 1 < tries:
                print("Rate-limited; waiting a minute…")
                time.sleep(65)
                continue
            raise


def lookup_countries():
    import urllib.parse, time
    known = json.load(open(COUNTRIES, encoding="utf-8")) if os.path.exists(COUNTRIES) else {}
    today = now[:10]
    ids = sorted({e.get("tmdbId") for e in entries.values() if e.get("tmdbId")})
    # look up new films, everything after a format change, and films that came back empty (retried daily)
    todo = [i for i in ids if i.isdigit() and (i not in known or known[i].get("v") != 5
            or (not known[i].get("countries") and not known[i].get("titles") and known[i].get("checked") != today))]
    if not todo:
        return
    for start in range(0, len(todo), 50):
        batch = todo[start:start + 50]
        # 1) ONE query to the Wikidata query service (it allows very few requests during busy spells):
        #    the film's Wikidata id and its countries of origin, scored for picking a main one.
        q = """SELECT ?tmdb ?film ?c ?iso ?label (COUNT(DISTINCT ?lang) AS ?langs) (COUNT(DISTINCT ?dir) AS ?dirs) WHERE {
  VALUES ?tmdb { %s }
  ?film wdt:P4947 ?tmdb .
  OPTIONAL {
    ?film wdt:P495 ?c .
    OPTIONAL { ?c wdt:P298 ?iso . }
    OPTIONAL { ?c rdfs:label ?label . FILTER(LANG(?label) = "en") }
    OPTIONAL { ?film wdt:P364 ?lang . ?c wdt:P37 ?lang . }
    OPTIONAL { ?film wdt:P57 ?dir . ?dir wdt:P27 ?c . }
  }
} GROUP BY ?tmdb ?film ?c ?iso ?label""" % " ".join('"%s"' % i for i in batch)
        try:
            rows = wd_get("https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(q),
                          "application/sparql-results+json")["results"]["bindings"]
        except Exception as e:
            print(f"Couldn't reach Wikidata: {e}")
            return
        found, qids = {}, {}
        for row in rows:
            tid = row["tmdb"]["value"]
            qids[tid] = row["film"]["value"].rsplit("/", 1)[-1]
            if "c" not in row:
                continue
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
                          "primary": lst[0]["code"] if lst else "", "wiki": "", "titles": [],
                          "qid": qids.get(tid, ""), "checked": today, "v": 5}

        # 2) Wikidata's regular API (not rate-limited like the query service): every title the film
        #    goes by (labels and aliases in all languages) and its English Wikipedia article.
        by_qid = {q: t for t, q in qids.items()}
        if by_qid:
            try:
                ents = wd_get("https://www.wikidata.org/w/api.php?action=wbgetentities&format=json"
                              "&props=labels%7Caliases%7Csitelinks&sitefilter=enwiki&ids=" + "%7C".join(by_qid)).get("entities", {})
            except Exception as e:
                print(f"Couldn't get titles: {e}")
                ents = {}
                for tid in batch:
                    known[tid]["wikiErr"] = ("titles: " + str(e))[:200]
            for qid, ent in ents.items():
                tid = by_qid.get(qid)
                if not tid:
                    continue
                names = [v.get("value", "") for v in (ent.get("labels") or {}).values()]
                for al in (ent.get("aliases") or {}).values():
                    names += [v.get("value", "") for v in al]
                titles = []
                for t in names:
                    t = t.strip()
                    # keep titles written in Latin letters (others can't match what we type), no duplicates
                    if t and re.search(r"[A-Za-z]", t) and t.lower() not in [x.lower() for x in titles] and len(titles) < 40:
                        titles.append(t)
                known[tid]["titles"] = titles
                art = ((ent.get("sitelinks") or {}).get("enwiki") or {}).get("title", "")
                if art:
                    known[tid]["article"] = art

        # 3) The Country line of each film's Wikipedia infobox
        for tid in batch:
            art = known[tid].get("article")
            if not art:
                continue
            time.sleep(0.3)
            try:
                known[tid]["wiki"] = wikipedia_country(art)
                known[tid].pop("wikiErr", None)
            except Exception as e:
                print(f"Couldn't read Wikipedia for {art}: {e}")
                known[tid]["wikiErr"] = str(e)[:200]
        if start + 50 < len(todo):
            time.sleep(65)  # the query service allows about one request a minute when busy
    with open(COUNTRIES, "w", encoding="utf-8") as f:
        json.dump(known, f, ensure_ascii=False, indent=1, sort_keys=True)
    print(f"Films: {len(known)}; with a country: {sum(1 for v in known.values() if v['countries'] or v.get('wiki'))}; "
          f"with a Wikipedia Country line: {sum(1 for v in known.values() if v.get('wiki'))}; "
          f"with other titles: {sum(1 for v in known.values() if v.get('titles'))}.")

try:
    lookup_countries()
except Exception as e:  # the map is optional; never break the diary sync
    print(f"Country lookup skipped: {e}")
