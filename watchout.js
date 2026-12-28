/* WatchOut: a shared monthly target, no points. Reads the same synced Letterboxd data as the
   December challenge (data/letterboxd.json), plus watchlists (data/watchlists.json) and countries
   (data/countries.json). Settings live in config.js under "chill". */
(function () {
  "use strict";
  var CFG = window.CHALLENGE || {}, CH = CFG.chill || {};
  var START = CH.start || "2026-12-29", TARGET = Math.max(1, +CH.monthlyTarget || 20);
  var PLAYERS = (CFG.players || []).map(function (p, i) { return { key: p.key, name: p.name, lb: String(p.letterboxd || "").toLowerCase(), cls: i ? "p2" : "p1" }; });
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var app = document.getElementById("app");

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) { var v = attrs[k]; if (v == null || v === false) continue;
      if (k === "text") n.textContent = v; else if (k === "cls") n.className = v; else n.setAttribute(k, String(v)); }
    (kids || []).forEach(function (c) { if (c == null) return; n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parse(s) { var a = s.split("-"); return new Date(+a[0], +a[1] - 1, +a[2]); }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return ymd(d); }
  function daysBetween(a, b) { return Math.round((parse(b) - parse(a)) / 864e5); }
  function fmt(s) { var d = parse(s); return d.getDate() + " " + MONTHS[d.getMonth()]; }
  function getJSON(u) { return fetch(u, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
  function slugOf(link) { var m = String(link || "").match(/\/film\/([^\/]+)\//); return m ? m[1] : ""; }

  // A month's target: the full monthly target, or a share of it for the first, partial month
  // Target changes filed with the form: [{from: "2027-02", target: 15, by: "Sankalp", at: iso}]
  var TARGETS = [];
  function targetFor(y, m) {
    var key = y + "-" + pad(m + 1), best = null;
    TARGETS.forEach(function (t) { if (t.from <= key && (!best || t.at > best.at)) best = t; });
    return best;
  }
  function monthInfo(y, m, today) {
    var first = y + "-" + pad(m + 1) + "-01", dim = new Date(y, m + 1, 0).getDate(), last = y + "-" + pad(m + 1) + "-" + pad(dim);
    var from = first < START ? START : first;
    var span = daysBetween(from, last) + 1;
    var set = targetFor(y, m), full = set ? set.target : TARGET;
    var target = from === first ? full : Math.max(1, Math.round(full * span / dim));
    var upto = today < last ? today : last;
    var elapsed = today < from ? 0 : daysBetween(from, upto) + 1;
    return { y: y, m: m, from: from, last: last, span: span, target: target, full: full, set: set, elapsed: elapsed, label: MONTHS[m] + " " + y };
  }


  /* ---------- the map: a dot per country, per person (same look as the challenge map) ---------- */
  var MICRO = { HKG: ["Hong Kong", 114.17, 22.32], SGP: ["Singapore", 103.82, 1.35], MAC: ["Macau", 113.54, 22.19], BHR: ["Bahrain", 50.56, 26.07],
    MCO: ["Monaco", 7.42, 43.74], LIE: ["Liechtenstein", 9.55, 47.16], AND: ["Andorra", 1.52, 42.51], SMR: ["San Marino", 12.46, 43.94],
    VAT: ["Vatican City", 12.45, 41.9], MDV: ["Maldives", 73.22, 3.2], MUS: ["Mauritius", 57.55, -20.35], BRB: ["Barbados", -59.54, 13.19] };
  var ALIAS = { "usa": "USA", "us": "USA", "u s": "USA", "u s a": "USA", "america": "USA", "united states of america": "USA",
    "uk": "GBR", "u k": "GBR", "britain": "GBR", "great britain": "GBR", "england": "GBR", "scotland": "GBR", "wales": "GBR", "northern ireland": "GBR",
    "korea": "KOR", "south korea": "KOR", "republic of korea": "KOR", "north korea": "PRK", "czech republic": "CZE", "czechoslovakia": "CZE",
    "ussr": "RUS", "soviet union": "RUS", "west germany": "DEU", "east germany": "DEU", "holland": "NLD", "the netherlands": "NLD", "uae": "ARE",
    "drc": "COD", "congo": "COG", "ivory coast": "CIV", "persia": "IRN", "burma": "MMR", "yugoslavia": "SRB", "turkiye": "TUR", "viet nam": "VNM",
    "bosnia": "BIH", "macao": "MAC", "hongkong": "HKG", "palestine": "PSE", "people s republic of china": "CHN", "prc": "CHN", "republic of china": "TWN",
    "russian federation": "RUS", "macedonia": "MKD", "swaziland": "SWZ", "eswatini": "SWZ", "east timor": "TLS", "timor leste": "TLS" };
  function normC(t) { return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  var CIDX = null;
  function cindex(world) {
    if (CIDX) return CIDX;
    var idx = {}, names = {};
    (world ? world.countries : []).forEach(function (c) { idx[normC(c.n)] = c.id; names[c.id] = c.n; });
    Object.keys(MICRO).forEach(function (k) { idx[normC(MICRO[k][0])] = k; names[k] = MICRO[k][0]; });
    Object.keys(ALIAS).forEach(function (k) { idx[k] = ALIAS[k]; });
    return (CIDX = { idx: idx, names: names });
  }
  // One country per film: the Country line of its Wikipedia page, else Wikidata's main country
  function filmCountry(f, ctry, world) {
    var w = ctry[f.tmdb]; if (!w) return null;
    var ci = cindex(world);
    if (w.wiki) { var k = normC(w.wiki), c = ci.idx[k] || ci.idx[k.replace(/^republic of /, "")]; if (c) return { code: c, name: ci.names[c] || w.wiki }; }
    var code = w.primary || (w.countries && w.countries[0] && w.countries[0].code);
    if (!code) return null;
    var hit = (w.countries || []).filter(function (x) { return x.code === code; })[0];
    return { code: code, name: ci.names[code] || (hit && hit.name) || code };
  }
  function drawMap(box, films, ctry, world, who) {
    box.textContent = "";
    var by = {}, unknown = [];
    films.forEach(function (f) {
      if (who !== "both" && f.p.key !== who) return;
      var c = filmCountry(f, ctry, world);
      if (!c) { unknown.push(f); return; }
      var o = by[c.code] || (by[c.code] = { code: c.code, name: c.name, films: {}, n: 0 });
      (o.films[f.p.key] = o.films[f.p.key] || []).push(f); o.n++;
    });
    var W = world.w, H = world.h, sc = W / 360, pos = {};
    world.countries.forEach(function (c) { if (c.c) pos[c.id] = c.c; });
    Object.keys(MICRO).forEach(function (k) { pos[k] = [(MICRO[k][1] + 180) * sc, (84 - MICRO[k][2]) * sc]; });
    var codes = Object.keys(by).sort(function (x, y) { return by[y].n - by[x].n; });
    var maxN = codes.length ? by[codes[0]].n : 1;
    function rad(n) { return 7 + 15 * Math.sqrt(n / Math.max(maxN, 1)); }
    var pl = who === "both" ? null : PLAYERS.filter(function (p) { return p.key === who; })[0];
    var col = pl ? "var(--" + pl.cls + ")" : "var(--chill)";
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="World map of the countries your films come from, with counts">' +
      '<defs><radialGradient id="glow"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>';
    world.countries.forEach(function (c) { svg += '<path class="' + (by[c.id] ? "seen" : "") + '" d="' + c.d + '"></path>'; });
    codes.slice().reverse().forEach(function (code) {   // biggest last, so small dots stay visible under it
      var o = by[code], at = pos[code]; if (!at) return;
      var r = rad(o.n), fill = col;
      if (who === "both") {   // shared countries get a two-colour ring
        var a = (o.films[PLAYERS[0].key] || []).length, b2 = PLAYERS[1] ? (o.films[PLAYERS[1].key] || []).length : 0;
        if (a && b2) svg += '<circle cx="' + at[0].toFixed(1) + '" cy="' + at[1].toFixed(1) + '" r="' + (r + 2.5).toFixed(1) + '" class="ring" style="stroke:var(--p1)" stroke-dasharray="' + (Math.PI * (r + 2.5) * 2 * a / (a + b2)).toFixed(1) + ' 999"></circle>' +
          '<circle cx="' + at[0].toFixed(1) + '" cy="' + at[1].toFixed(1) + '" r="' + (r + 2.5).toFixed(1) + '" class="ring" style="stroke:var(--p2)" stroke-dasharray="0 ' + (Math.PI * (r + 2.5) * 2 * a / (a + b2)).toFixed(1) + ' 999"></circle>';
        else fill = a ? "var(--p1)" : "var(--p2)";
      }
      svg += '<g class="pin" data-id="' + code + '"><circle cx="' + at[0].toFixed(1) + '" cy="' + at[1].toFixed(1) + '" r="' + r.toFixed(1) + '" style="fill:' + fill + '"></circle>' +
        '<circle cx="' + (at[0] - r * 0.3).toFixed(1) + '" cy="' + (at[1] - r * 0.3).toFixed(1) + '" r="' + (r * 0.7).toFixed(1) + '" fill="url(#glow)" pointer-events="none"></circle>' +
        '<text x="' + at[0].toFixed(1) + '" y="' + (at[1] + Math.min(r * 0.42, 6)).toFixed(1) + '" style="font-size:' + Math.max(10, Math.min(16, r * 0.95)).toFixed(0) + 'px">' + o.n + "</text></g>";
    });
    svg += "</svg>";
    var wrap = el("div", { cls: "map-wrap" }); wrap.innerHTML = svg;
    wrap.querySelectorAll("g.pin").forEach(function (n) {
      var o = by[n.getAttribute("data-id")], tt = document.createElementNS("http://www.w3.org/2000/svg", "title");
      tt.textContent = o.name + ": " + o.n + " film" + (o.n > 1 ? "s" : "");
      n.appendChild(tt);
    });
    var detail = el("div", { cls: "map-detail" });
    function show(code) {
      var o = by[code]; detail.textContent = ""; if (!o) return;
      detail.appendChild(el("div", { style: "font-weight:700;margin-bottom:4px", text: o.name + " · " + o.n + " film" + (o.n > 1 ? "s" : "") }));
      PLAYERS.forEach(function (p) {
        var fs = o.films[p.key] || []; if (!fs.length) return;
        detail.appendChild(el("div", { style: "font-size:14px" }, [el("span", { cls: "dot", style: "background:var(--" + p.cls + ")" }),
          el("strong", { text: p.name + ": " }), fs.map(function (f) { return f.title + (f.year ? " (" + f.year + ")" : ""); }).join(", ")]));
      });
    }
    wrap.addEventListener("click", function (e) { var n = e.target.closest("g.pin"); if (n) show(n.getAttribute("data-id")); });
    box.appendChild(wrap);
    // summary + the top countries, ranked
    var total = codes.reduce(function (t, c) { return t + by[c].n; }, 0);
    box.appendChild(el("div", { cls: "map-sum" }, [
      el("div", null, [el("b", { text: String(codes.length) }), el("span", { text: "countries" })]),
      el("div", null, [el("b", { text: String(total) }), el("span", { text: "films on the map" })]),
      who === "both" && PLAYERS.length > 1 ? el("div", null, [el("b", { text: String(codes.filter(function (c) { return PLAYERS.every(function (p) { return (by[c].films[p.key] || []).length; }); }).length) }), el("span", { text: "shared countries" })]) : null]));
    var chips = el("div", { cls: "chips" });
    codes.forEach(function (c) {
      var b3 = el("button", { type: "button", cls: "chip", text: by[c].name + " " }); b3.appendChild(el("b", { text: String(by[c].n) }));
      b3.addEventListener("click", function () { show(c); });
      chips.appendChild(b3);
    });
    box.appendChild(chips);
    box.appendChild(detail);
    if (who === "both") box.appendChild(el("div", { cls: "muted", style: "font-size:12px;margin-top:8px" }, [
      el("span", { cls: "dot", style: "background:var(--chill)" }), "Both of you watched films from there (the ring shows the split) · ",
      el("span", { cls: "dot", style: "background:var(--p1)" }), PLAYERS[0].name + " only · ",
      el("span", { cls: "dot", style: "background:var(--p2)" }), (PLAYERS[1] ? PLAYERS[1].name : "") + " only · the number is the films from that country. Tap a dot or a country name."]));
    if (unknown.length) box.appendChild(el("p", { cls: "muted", style: "font-size:12px;margin:6px 0 0", text: "Country not known yet for: " + unknown.map(function (f) { return f.title; }).join(", ") + "." }));
  }

  var REPO = CFG.repo || "", FORMS = "https://github.com/" + REPO + "/issues/new?template=";
  function getIssues() {
    if (!REPO) return Promise.resolve([]);
    return fetch("https://api.github.com/repos/" + REPO + "/issues?state=open&per_page=100", { headers: { Accept: "application/vnd.github+json" } })
      .then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
  }
  Promise.all([getJSON("data/letterboxd.json"), getJSON("data/watchlists.json"), getJSON("data/countries.json"), getJSON("assets/world.json"), getJSON("data/lists.json"), getIssues(), getJSON("data/watched.json")]).then(function (res) {
    var lb = res[0] || { entries: {} }, wls = res[1] || {}, ctry = res[2] || {}, world = res[3], lists = res[4] || {};
    var ghName = {}; (CFG.players || []).forEach(function (p) { ghName[String(p.github || "").toLowerCase()] = p.name; });
    (Array.isArray(res[5]) ? res[5] : []).forEach(function (is) {
      var b = String(is.body || ""), m = b.match(/###\s*Monthly target \(films together\)\s*\n+\s*(\d+)/i);
      var who = ghName[String((is.user || {}).login || "").toLowerCase()];
      if (!m || !who || !is.created_at) return;
      var at = new Date(is.created_at), ist = new Date(at.getTime() + 5.5 * 3600e3), y = ist.getUTCFullYear(), mo = ist.getUTCMonth();
      if (/###\s*Starting\s*\n+\s*Next month/i.test(b)) { mo++; if (mo > 11) { mo = 0; y++; } }
      TARGETS.push({ from: y + "-" + pad(mo + 1), target: Math.max(1, Math.min(500, +m[1])), by: who, at: is.created_at, url: is.html_url });
    });
    var byUser = {}; PLAYERS.forEach(function (p) { byUser[p.lb] = p; });
    var today = ymd(new Date());
    var allFilms = Object.keys(lb.entries || {}).map(function (g) { return lb.entries[g]; }).filter(function (e) {
      return !e.removed && e.watchedDate <= today && byUser[String(e.user || "").toLowerCase()];
    }).map(function (e) { return { title: e.title, year: e.year, date: e.watchedDate, rewatch: !!e.rewatch, p: byUser[String(e.user).toLowerCase()], tmdb: String(e.tmdbId || ""), slug: slugOf(e.link) }; })
      .sort(function (a, b) { return b.date.localeCompare(a.date); });
    // Films ticked as watched on Letterboxd without a diary entry: they count from the day the sync
    // first saw them (the back catalogue from before the first read doesn't count, but does go
    // towards lists and watchlists).
    var watchedAll = {}, wd = res[6] || {};
    PLAYERS.forEach(function (p) {
      var rec = wd[p.lb] || {}, inDiary = {};
      watchedAll[p.key] = { count: rec.count || 0, slugs: rec.films || {} };
      allFilms.forEach(function (f) { if (f.p === p && f.slug) inDiary[f.slug] = true; });
      Object.keys(rec.films || {}).forEach(function (sl) {
        var it = rec.films[sl]; if (it.baseline || inDiary[sl] || !it.firstSeen) return;
        var d = ymd(new Date(it.firstSeen)); if (d > today) return;
        var nm = String(it.name || sl), ym = nm.match(/^(.*?)\s*\((\d{4})\)\s*$/);
        allFilms.push({ title: ym ? ym[1] : nm, year: ym ? ym[2] : "", date: d, rewatch: false, p: p, tmdb: String(it.tmdb || ""), slug: sl, marked: true });
      });
    });
    allFilms.sort(function (a, b) { return b.date.localeCompare(a.date); });
    var films = allFilms.filter(function (f) { return f.date >= START; });

    app.textContent = "";
    var t = parse(today), cur = monthInfo(t.getFullYear(), t.getMonth(), today);
    var inMonth = films.filter(function (f) { return f.date >= cur.from && f.date <= cur.last; });
    var done = inMonth.length, expected = cur.target * cur.elapsed / cur.span, diff = done - expected;
    var daysLeft = cur.span - cur.elapsed, left = Math.max(0, cur.target - done);

    // 1. This month's shared target
    var hero = el("div", { cls: "card" });
    hero.appendChild(el("div", { cls: "muted", style: "font-size:12px;letter-spacing:.12em;text-transform:uppercase;font-weight:600", text: cur.label + " · shared target" }));
    hero.appendChild(el("div", { style: "display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-top:4px" }, [
      el("span", { cls: "big", text: String(done) }), el("span", { style: "font-size:20px", text: "of " + cur.target + " films together" })]));
    var bar = el("div", { cls: "bar", title: "The black line is where you'd be today at an even pace" });
    PLAYERS.forEach(function (p) {
      var n = inMonth.filter(function (f) { return f.p === p; }).length;
      bar.appendChild(el("i", { style: "width:" + Math.min(100, n / cur.target * 100) + "%;background:var(--" + p.cls + ")" }));
    });
    bar.appendChild(el("span", { cls: "pace", style: "left:" + Math.min(100, expected / cur.target * 100) + "%" }));
    hero.appendChild(bar);
    var status;
    if (done >= cur.target) status = el("span", { cls: "pill ok", text: "🎉 Target reached" + (done > cur.target ? ", " + (done - cur.target) + " over" : "") });
    else if (diff >= 0.5) status = el("span", { cls: "pill ok", text: "Ahead of pace by " + Math.round(diff) + " film" + (Math.round(diff) === 1 ? "" : "s") });
    else if (diff <= -0.5) status = el("span", { cls: "pill warn", text: "Behind pace by " + Math.round(-diff) + " film" + (Math.round(-diff) === 1 ? "" : "s") });
    else status = el("span", { cls: "pill ok", text: "Right on pace" });
    hero.appendChild(el("div", { style: "display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:6px" }, [status,
      el("span", { cls: "muted", style: "font-size:14px", text: left > 0
        ? left + " to go · " + daysLeft + " day" + (daysLeft === 1 ? "" : "s") + " left" + (daysLeft > 0 ? " · about " + (Math.ceil(left / Math.max(1, daysLeft / 7) * 10) / 10) + " a week between you" : "")
        : daysLeft + " day" + (daysLeft === 1 ? "" : "s") + " left in " + MONTHS[cur.m] }) ]));
    hero.appendChild(el("div", { style: "display:flex;gap:18px;flex-wrap:wrap;margin-top:12px;font-size:14px" }, PLAYERS.map(function (p) {
      return el("span", null, [el("span", { cls: "dot", style: "background:var(--" + p.cls + ")" }), p.name + ": " + inMonth.filter(function (f) { return f.p === p; }).length]);
    }).concat([el("span", { cls: "muted", text: "▏ even pace today: " + (Math.round(expected * 10) / 10) })])));
    hero.appendChild(el("div", { cls: "muted", style: "font-size:13px;margin-top:10px" }, [
      cur.set ? "Target " + cur.full + " a month, set by " + cur.set.by + " on " + fmt(ymd(new Date(cur.set.at))) + ". " : "Target " + cur.full + " a month. ",
      (function () { var a = el("a", { href: FORMS + "watchout-target.yml", target: "_blank", rel: "noopener", text: "Change the target" }); return a; })(),
      " (either of you; the latest one counts)" + "."]));
    var nextSet = TARGETS.filter(function (x) { return x.from > (cur.y + "-" + pad(cur.m + 1)); }).sort(function (a, b) { return b.at.localeCompare(a.at); })[0];
    if (nextSet) hero.appendChild(el("div", { cls: "muted", style: "font-size:13px", text: "From " + MONTHS[+nextSet.from.slice(5) - 1] + ": " + nextSet.target + " a month (set by " + nextSet.by + ")." }));
    app.appendChild(hero);

    // 2. Last 8 weeks, Monday to Sunday
    app.appendChild(el("h2", { text: "Week by week" }));
    var wk = el("div", { cls: "card" }), cols = el("div", { cls: "weeks" });
    var dow = (t.getDay() + 6) % 7, monday = addDays(today, -dow), weeks = [];
    for (var i = 7; i >= 0; i--) { var s = addDays(monday, -7 * i); if (addDays(s, 6) >= START) weeks.push(s); }
    var perWeek = cur.full * 12 / 52, maxN = 1;
    var counts = weeks.map(function (s) { var e = addDays(s, 6); var c = {}; PLAYERS.forEach(function (p) { c[p.key] = films.filter(function (f) { return f.p === p && f.date >= s && f.date <= e; }).length; }); var n = 0; for (var k in c) n += c[k]; maxN = Math.max(maxN, n); return { s: s, c: c, n: n }; });
    maxN = Math.max(maxN, Math.ceil(perWeek));
    counts.forEach(function (w) {
      var stack = el("div", { cls: "stack", style: "height:" + Math.max(2, w.n / maxN * 100) + "%", title: fmt(w.s) + ": " + w.n + " films" });
      PLAYERS.forEach(function (p) { if (w.c[p.key]) stack.appendChild(el("div", { style: "flex:" + w.c[p.key] + ";background:var(--" + p.cls + ")" })); });
      cols.appendChild(el("div", { cls: "w" }, [el("div", { style: "font-weight:600;color:var(--ink)", text: String(w.n) }), stack, el("div", { style: "margin-top:4px", text: fmt(w.s) })]));
    });
    wk.appendChild(cols);
    wk.appendChild(el("p", { cls: "muted", style: "margin:8px 0 0;font-size:13px", text: "Your monthly target works out to about " + (Math.round(perWeek * 10) / 10) + " films a week between you." }));
    app.appendChild(wk);

    // 3. Month by month
    var months = [], y = parse(START).getFullYear(), m = parse(START).getMonth();
    while (y < t.getFullYear() || (y === t.getFullYear() && m <= t.getMonth())) { months.push(monthInfo(y, m, today)); m++; if (m > 11) { m = 0; y++; } }
    if (months.length > 1) {
      app.appendChild(el("h2", { text: "Month by month" }));
      app.appendChild(el("div", { cls: "card" }, months.slice().reverse().map(function (mi) {
        var n = films.filter(function (f) { return f.date >= mi.from && f.date <= mi.last; }).length, past = today > mi.last;
        return el("div", { cls: "row" }, [el("span", { text: mi.label }), el("span", null, [n + " of " + mi.target + " ",
          past ? el("span", { cls: "pill " + (n >= mi.target ? "ok" : "warn"), text: n >= mi.target ? "hit" : "missed" }) : el("span", { cls: "muted", text: "in progress" })])]);
      })));
    }

    // 4. Each of you: films, countries, watchlist
    app.appendChild(el("h2", { text: "Since WatchOut began" }));
    var allCountries = {};
    function countryOf(f) { var c = filmCountry(f, ctry, world); return c ? c.name : ""; }
    var grid = el("div", { cls: "grid2" });
    PLAYERS.forEach(function (p) {
      var mine = films.filter(function (f) { return f.p === p; }), cs = {};
      mine.forEach(function (f) { var c = countryOf(f); if (c) { cs[c] = true; allCountries[c] = true; } });
      var card = el("div", { cls: "card", style: "border-color:var(--" + p.cls + ");border-width:2px" });
      card.appendChild(el("h3", { cls: "disp " + p.cls, style: "font-size:24px;margin:0 0 8px", text: p.name }));
      card.appendChild(el("div", { cls: "row" }, [el("span", { cls: "muted", text: "Films" }), el("strong", { text: String(mine.length) +
        (mine.some(function (f) { return f.marked; }) ? " (" + mine.filter(function (f) { return f.marked; }).length + " ticked as watched)" : "") })]));
      if (watchedAll[p.key].count) card.appendChild(el("div", { cls: "row" }, [el("span", { cls: "muted", text: "Watched on Letterboxd, all time" }), el("strong", { text: String(watchedAll[p.key].count) })]));
      card.appendChild(el("div", { cls: "row" }, [el("span", { cls: "muted", text: "Countries" }), el("strong", { style: "text-align:right", text: Object.keys(cs).length ? Object.keys(cs).length + " · " + Object.keys(cs).sort().join(", ") : "–" })]));
      var wl = wls[p.lb];
      if (wl && (wl.count != null || (wl.current || []).length)) {
        var watchedSlugs = {}; allFilms.forEach(function (f) { if (f.p === p && f.slug) watchedSlugs[f.slug] = f; });
        var fromList = Object.keys(wl.ever || {}).filter(function (s) { return watchedSlugs[s] && watchedSlugs[s].date >= (wl.ever[s].firstSeen || "").slice(0, 10); });
        var onIt = wl.count != null ? wl.count : (wl.current || []).length;
        card.appendChild(el("div", { cls: "row" }, [el("span", { cls: "muted", text: "Watched from watchlist" }), el("strong", { text: String(fromList.length) })]));
        card.appendChild(el("div", { cls: "row" }, [el("span", { cls: "muted", text: "Still on watchlist" }), el("strong", { text: String(onIt) })]));
        var tot = fromList.length + onIt;
        if (tot) {
          var b2 = el("div", { cls: "bar", style: "height:10px" }); b2.appendChild(el("i", { style: "width:" + (fromList.length / tot * 100) + "%;background:var(--" + p.cls + ")" }));
          card.appendChild(b2);
          card.appendChild(el("div", { cls: "muted", style: "font-size:13px", text: Math.round(fromList.length / tot * 100) + "% of the watchlist cleared" + (fromList.length ? ": " + fromList.slice(0, 5).map(function (s) { return watchedSlugs[s].title; }).join(", ") + (fromList.length > 5 ? "…" : "") : "") }));
        }
      } else {
        card.appendChild(el("div", { cls: "row" }, [el("span", { cls: "muted", text: "Watchlist" }), el("span", { cls: "muted", text: wl && wl.err ? "couldn't be read yet" : "appears after the next sync" })]));
      }
      grid.appendChild(card);
    });
    app.appendChild(el("div", { cls: "stats card", style: "margin-bottom:16px" }, [
      el("div", null, [el("b", { text: String(films.length) }), el("span", { text: "films since " + fmt(START) })]),
      el("div", null, [el("b", { text: String(films.filter(function (f) { return f.rewatch; }).length) }), el("span", { text: "rewatches" })]),
      el("div", null, [el("b", { cls: "allc", text: "…" }), el("span", { text: "countries between you" })])]));
    app.appendChild(grid);
    app.querySelector(".allc").textContent = String(Object.keys(allCountries).length);

    // 5. The map: everything you've watched, together or one of you
    if (world) {
      app.appendChild(el("h2", { text: "Map" }));
      var mcard = el("div", { cls: "card" }), mbox = el("div");
      var who = "both", span = "all";
      var row1 = el("div", { cls: "seg" }), row2 = el("div", { cls: "seg" });
      function paint() {
        row1.textContent = ""; row2.textContent = "";
        [["both", "Together"]].concat(PLAYERS.map(function (p) { return [p.key, p.name]; })).forEach(function (o) {
          var b = el("button", { type: "button", cls: "tbtn" + (who === o[0] ? " on" : ""), text: o[1] });
          b.addEventListener("click", function () { who = o[0]; paint(); }); row1.appendChild(b);
        });
        [["all", "All time"], ["watchout", "Since WatchOut began"]].forEach(function (o) {
          var b = el("button", { type: "button", cls: "tbtn sm" + (span === o[0] ? " on" : ""), text: o[1] });
          b.addEventListener("click", function () { span = o[0]; paint(); }); row2.appendChild(b);
        });
        var seen = {}, list = (span === "all" ? allFilms : films).filter(function (f) { var k = f.p.key + "|" + f.title.toLowerCase(); if (seen[k]) return false; seen[k] = true; return true; });
        drawMap(mbox, list, ctry, world, who);
      }
      mcard.appendChild(el("div", { style: "display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px" }, [row1, row2]));
      mcard.appendChild(mbox); app.appendChild(mcard);
      paint();
    }

    // 6. Letterboxd lists you're working through together
    app.appendChild(el("h2", { text: "Lists" }));
    var lcard = el("div", { cls: "card" });
    var seenSlugs = {}; PLAYERS.forEach(function (p) { seenSlugs[p.key] = {}; });
    allFilms.forEach(function (f) { if (f.slug) seenSlugs[f.p.key][f.slug] = true; });
    PLAYERS.forEach(function (p) { Object.keys(watchedAll[p.key].slugs).forEach(function (sl) { seenSlugs[p.key][sl] = true; }); });
    var urls = Object.keys(lists);
    if (!urls.length) lcard.appendChild(el("p", { cls: "muted", style: "margin:0", text: "No lists tracked yet." }));
    urls.forEach(function (u) {
      var L = lists[u], slugs = Object.keys(L.films || {}), n = slugs.length;
      var box = el("div", { style: "padding:10px 0;border-bottom:1px solid var(--line)" });
      box.appendChild(el("div", { style: "display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap" }, [
        el("a", { href: u, target: "_blank", rel: "noopener", style: "font-weight:700", text: L.name || L.title || u }),
        el("span", { cls: "muted", style: "font-size:13px", text: n ? n + " films" : (L.err ? "couldn't be read yet" : "reading…") })]));
      if (n) {
        var either = slugs.filter(function (sl) { return PLAYERS.some(function (p) { return seenSlugs[p.key][sl]; }); });
        PLAYERS.forEach(function (p) {
          var k = slugs.filter(function (sl) { return seenSlugs[p.key][sl]; }).length;
          var b2 = el("div", { cls: "bar", style: "height:10px;margin:6px 0 2px" }); b2.appendChild(el("i", { style: "width:" + (k / n * 100) + "%;background:var(--" + p.cls + ")" }));
          box.appendChild(el("div", { style: "display:grid;grid-template-columns:90px 1fr 70px;gap:10px;align-items:center;font-size:13px" }, [
            el("span", { cls: p.cls, style: "font-weight:600", text: p.name }), b2, el("span", { style: "text-align:right", text: k + " of " + n })]));
        });
        var next = slugs.filter(function (sl) { return either.indexOf(sl) < 0; }).slice(0, 5).map(function (sl) { return L.films[sl] || sl; });
        box.appendChild(el("div", { cls: "muted", style: "font-size:12px;margin-top:4px", text: either.length + " watched by at least one of you" + (next.length ? " · still to watch: " + next.join(", ") + (n - either.length > 5 ? "…" : "") : " · all done! 🎉") }));
      }
      lcard.appendChild(box);
    });
    lcard.appendChild(el("p", { style: "margin:10px 0 0;font-size:13px" }, [el("a", { href: FORMS + "track-list.yml", target: "_blank", rel: "noopener", text: "Track a Letterboxd list" }),
      el("span", { cls: "muted", text: " (yours, a shared one, or anyone's public list; the same form stops tracking one). Counts use everything you have watched on Letterboxd." })]));
    app.appendChild(lcard);

    // 7. Recently watched
    app.appendChild(el("h2", { text: "Latest 15 films" }));
    var lgrid = el("div", { cls: "grid2" });
    PLAYERS.forEach(function (p) {
      var rec = el("ul", { cls: "recent" });
      allFilms.filter(function (f) { return f.p === p; }).slice(0, 15).forEach(function (f) {
        rec.appendChild(el("li", null, [el("span", { cls: "muted", style: "min-width:56px", text: fmt(f.date) }),
          el("span", { text: f.title + (f.year ? " (" + f.year + ")" : "") + (f.rewatch ? " · rewatch" : "") + (f.marked ? " · ticked as watched" : "") })]));
      });
      if (!rec.childNodes.length) rec.appendChild(el("li", { cls: "muted", text: "Nothing logged yet." }));
      lgrid.appendChild(el("div", { cls: "card", style: "border-color:var(--" + p.cls + ");border-width:2px" }, [
        el("h3", { cls: "disp " + p.cls, style: "font-size:22px;margin:0 0 6px", text: p.name }), rec]));
    });
    app.appendChild(lgrid);

    app.appendChild(el("footer", null, ["Films come from your Letterboxd diaries, synced every hour" + (lb.syncedAt ? " (last: " + new Date(lb.syncedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) + ")" : "") + ". No points, no fines: just the shared target. ",
      el("a", { href: "index.html", text: "Back to the December challenge" }), "."]));
  });
})();
