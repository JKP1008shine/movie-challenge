"""Copies each player's Letterboxd diary entries (from 1 Dec 2026 on) into data/letterboxd.json,
and each player's Letterboxd watchlist into data/watchlists.json (for the chill-phase page).

Run every hour by the "Sync Letterboxd" GitHub Action. Reads each player's public
diary feed (https://letterboxd.com/USERNAME/rss/). Entries are only ever added or
annotated, never silently rewritten: the first version seen is kept, and later
changes to the watched date or film are recorded so the site can flag them.
"""
import html, json, os, re, sys, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

START, END = "2026-12-01", "2099-12-31"  # the December challenge, then the chill phase: keep everything from 1 Dec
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
    # The feed only holds the latest ~20 items, lists included, so older diary entries drop off it.
    # "oldest" is the oldest DIARY entry still in the feed: only entries newer than that can be
    # judged deleted. (Lists are skipped: their dates can be years old.)
    present, oldest = set(), None
    for item in root.iter("item"):
        g = text(item, "guid")
        if g: present.add(g)
        if not text(item, "lb:watchedDate"):
            continue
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

    # An entry that's gone from the feed, while older diary entries are still in it, was deleted on
    # Letterboxd. One older than everything left in the feed just dropped off the end: not deleted
    # (and an entry wrongly marked deleted before is restored).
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
# Wikidata's countries of origin, the one whose official language the film is in.
# Results go to data/countries.json; unknown films are retried daily.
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
    """GET JSON from Wikidata/Wikipedia. On "too many requests", wait a bit and try once more."""
    import time, urllib.error
    for n in range(tries):
        try:
            req = urllib.request.Request(url, headers=dict(UA, Accept=accept))
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429 and n + 1 < tries:
                print("Rate-limited; waiting…")
                time.sleep(20)
                continue
            raise


WD_API = "https://www.wikidata.org/w/api.php?format=json&"


def claim_values(ent, prop):
    """Values of a Wikidata statement (item ids or strings), skipping deprecated ones."""
    out = []
    for c in (ent.get("claims") or {}).get(prop, []):
        if c.get("rank") == "deprecated":
            continue
        v = ((c.get("mainsnak") or {}).get("datavalue") or {}).get("value")
        if isinstance(v, dict) and "id" in v:
            out.append(v["id"])
        elif isinstance(v, str):
            out.append(v)
    return out


def get_entities(qids, props):
    """wbgetentities in chunks of 50."""
    import urllib.parse
    ents = {}
    qids = list(dict.fromkeys(qids))
    for i in range(0, len(qids), 50):
        part = qids[i:i + 50]
        ents.update(wd_get(WD_API + "action=wbgetentities&props=" + urllib.parse.quote(props) +
                           "&sitefilter=enwiki&languages=en&languagefallback=0&ids=" + "%7C".join(part)).get("entities", {}))
    return ents


def lookup_countries():
    # Uses only Wikidata's regular API and Wikipedia (not the Wikidata query service, which
    # often refuses requests from GitHub's shared servers).
    import urllib.parse, time
    known = json.load(open(COUNTRIES, encoding="utf-8")) if os.path.exists(COUNTRIES) else {}
    today = now[:10]
    ids = sorted({e.get("tmdbId") for e in entries.values() if e.get("tmdbId")})
    # new films, everything after a format change, and films that came back empty (retried daily)
    todo = [i for i in ids if i.isdigit() and (i not in known or known[i].get("v") != 6
            or ((not known[i].get("qid") or known[i].get("wikiErr")) and known[i].get("checked") != today))]
    if not todo:
        return
    # 1) Each film's Wikidata id, found by its TMDB id
    qids = {}
    for tid in todo:
        time.sleep(0.2)
        try:
            hits = wd_get(WD_API + "action=query&list=search&srnamespace=0&srlimit=1&srsearch=" +
                          urllib.parse.quote("haswbstatement:P4947=" + tid)).get("query", {}).get("search", [])
            if hits:
                qids[tid] = hits[0]["title"]
        except Exception as e:
            print(f"Couldn't find TMDB {tid} on Wikidata: {e}")
    for tid in todo:
        known[tid] = {"countries": [], "primary": "", "wiki": "", "titles": [], "qid": qids.get(tid, ""),
                      "checked": today, "v": 6}
    if not qids:
        print("No films found on Wikidata this time.")
    else:
        # 2) The films: titles (labels + aliases in every language), English Wikipedia article,
        #    countries of origin (P495) and original language (P364). Fetched without the
        #    languages filter so every title comes back.
        films = {}
        q = list(qids.values())
        try:
            for i in range(0, len(q), 50):
                films.update(wd_get(WD_API + "action=wbgetentities&props=labels%7Caliases%7Csitelinks%7Cclaims"
                                    "&sitefilter=enwiki&ids=" + "%7C".join(q[i:i + 50])).get("entities", {}))
        except Exception as e:
            print(f"Couldn't get films from Wikidata: {e}")
        # 3) The countries: ISO code (P298), English name, official languages (P37)
        cq = [c for ent in films.values() for c in claim_values(ent, "P495")]
        try:
            countries = get_entities(cq, "labels|claims") if cq else {}
        except Exception as e:
            print(f"Couldn't get countries from Wikidata: {e}")
            countries = {}
        for tid, qid in qids.items():
            ent = films.get(qid)
            if not ent:
                continue
            names = [v.get("value", "") for v in (ent.get("labels") or {}).values()]
            for al in (ent.get("aliases") or {}).values():
                names += [v.get("value", "") for v in al]
            titles = []
            for t in names:
                t = t.strip()
                # keep titles in Latin letters (others can't match what we type), no duplicates
                if t and re.search(r"[A-Za-z]", t) and t.lower() not in [x.lower() for x in titles] and len(titles) < 40:
                    titles.append(t)
            known[tid]["titles"] = titles
            art = ((ent.get("sitelinks") or {}).get("enwiki") or {}).get("title", "")
            if art:
                known[tid]["article"] = art
            langs = set(claim_values(ent, "P364"))
            lst = []
            for cqid in claim_values(ent, "P495"):
                cent = countries.get(cqid, {})
                code = (claim_values(cent, "P298") or [""])[0]
                name = ((cent.get("labels") or {}).get("en") or {}).get("value", "")
                if cqid in HISTORIC:
                    code, name = HISTORIC[cqid][0], name or HISTORIC[cqid][1]
                if not code or any(x["code"] == code for x in lst):
                    continue
                score = 2 * len(langs & set(claim_values(cent, "P37")))
                lst.append({"code": code, "name": name, "score": score})
            lst.sort(key=lambda x: (-x["score"], x["name"]))
            known[tid]["countries"] = [{"code": x["code"], "name": x["name"]} for x in lst]
            known[tid]["primary"] = lst[0]["code"] if lst else ""
        # 4) The Country line of each film's Wikipedia infobox
        for tid in todo:
            art = known[tid].get("article")
            if not art:
                continue
            time.sleep(0.3)
            try:
                known[tid]["wiki"] = wikipedia_country(art)
            except Exception as e:
                print(f"Couldn't read Wikipedia for {art}: {e}")
                known[tid]["wikiErr"] = str(e)[:200]
    with open(COUNTRIES, "w", encoding="utf-8") as f:
        json.dump(known, f, ensure_ascii=False, indent=1, sort_keys=True)
    print(f"Films: {len(known)}; on Wikidata: {sum(1 for v in known.values() if v.get('qid'))}; "
          f"with a Wikipedia Country line: {sum(1 for v in known.values() if v.get('wiki'))}; "
          f"with other titles: {sum(1 for v in known.values() if v.get('titles'))}.")

try:
    lookup_countries()
except Exception as e:  # the map is optional; never break the diary sync
    print(f"Country lookup skipped: {e}")


# ---------- Watchlists (chill phase): what's on each Letterboxd watchlist ----------
# Read from the public watchlist pages. "ever" remembers every film seen there, so the page can
# count films watched from the watchlist after Letterboxd removes them from it.
WATCHLISTS = "data/watchlists.json"

def read_watchlist(user):
    films, count, err = {}, None, ""
    for page in range(1, 40):
        url = f"https://letterboxd.com/{user}/watchlist/" + (f"page/{page}/" if page > 1 else "")
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (movie-challenge sync; github.com/JKP1008shine/movie-challenge)"})
            with urllib.request.urlopen(req, timeout=30) as r:
                page_html = r.read().decode("utf-8", "replace")
        except Exception as e:
            err = str(e)[:200]
            break
        if count is None:
            m = re.search(r"wants to see\s*([\d,]+)\s*(?:title|film)", page_html)
            if m:
                count = int(m.group(1).replace(",", ""))
        before = len(films)
        # Posters carry the film's slug and name in data attributes (names differ between Letterboxd versions)
        for m in re.finditer(r"<(?:div|li)\b[^>]*?(?:data-(?:film|item)-slug|data-target-link|data-item-link)=[^>]*>", page_html):
            tag = m.group(0)
            slug = (re.search(r'data-(?:film|item)-slug="([^"]+)"', tag) or re.search(r'data-(?:target|item)-link="/film/([^/"]+)/', tag) or [None, None])[1]
            if not slug:
                continue
            name = (re.search(r'data-(?:film|item)-name="([^"]+)"', tag) or re.search(r'data-(?:item-full-display-name|film-name)="([^"]+)"', tag) or [None, ""])[1]
            if not name:  # older pages: the poster image's alt text
                alt = re.search(r'alt="([^"]+)"', page_html[m.end():m.end() + 400])
                name = alt.group(1) if alt else ""
            films.setdefault(slug, html.unescape(name))
        if len(films) == before or (count is not None and len(films) >= count):
            break
    return films, count, err

def sync_watchlists():
    known = json.load(open(WATCHLISTS, encoding="utf-8")) if os.path.exists(WATCHLISTS) else {}
    for user in users:
        films, count, err = read_watchlist(user)
        rec = known.setdefault(user, {"ever": {}})
        rec["fetchedAt"] = now
        rec["err"] = err
        if not films and err:
            continue  # couldn't read it this time: keep what we had
        rec["count"] = count if count is not None else len(films)
        rec["current"] = sorted(films)
        for slug, name in films.items():
            e = rec["ever"].setdefault(slug, {"name": name, "firstSeen": now})
            e["lastSeen"] = now
            if name and not e.get("name"):
                e["name"] = name
        print(f"Watchlist {user}: {len(films)} films read" + (f" ({err})" if err else ""))
    with open(WATCHLISTS, "w", encoding="utf-8") as f:
        json.dump(known, f, ensure_ascii=False, indent=1, sort_keys=True)

try:
    sync_watchlists()
except Exception as e:  # optional; never break the diary sync
    print(f"Watchlist sync skipped: {e}")
