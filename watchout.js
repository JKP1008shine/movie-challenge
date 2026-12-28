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
  function monthInfo(y, m, today) {
    var first = y + "-" + pad(m + 1) + "-01", dim = new Date(y, m + 1, 0).getDate(), last = y + "-" + pad(m + 1) + "-" + pad(dim);
    var from = first < START ? START : first;
    var span = daysBetween(from, last) + 1;
    var target = from === first ? TARGET : Math.max(1, Math.round(TARGET * span / dim));
    var upto = today < last ? today : last;
    var elapsed = today < from ? 0 : daysBetween(from, upto) + 1;
    return { y: y, m: m, from: from, last: last, span: span, target: target, elapsed: elapsed, label: MONTHS[m] + " " + y };
  }

  Promise.all([getJSON("data/letterboxd.json"), getJSON("data/watchlists.json"), getJSON("data/countries.json")]).then(function (res) {
    var lb = res[0] || { entries: {} }, wls = res[1] || {}, ctry = res[2] || {};
    var byUser = {}; PLAYERS.forEach(function (p) { byUser[p.lb] = p; });
    var today = ymd(new Date());
    var films = Object.keys(lb.entries || {}).map(function (g) { return lb.entries[g]; }).filter(function (e) {
      return !e.removed && e.watchedDate >= START && e.watchedDate <= today && byUser[String(e.user || "").toLowerCase()];
    }).map(function (e) { return { title: e.title, year: e.year, date: e.watchedDate, rewatch: !!e.rewatch, p: byUser[String(e.user).toLowerCase()], tmdb: String(e.tmdbId || ""), slug: slugOf(e.link) }; })
      .sort(function (a, b) { return b.date.localeCompare(a.date); });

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
    app.appendChild(hero);

    // 2. Last 8 weeks, Monday to Sunday
    app.appendChild(el("h2", { text: "Week by week" }));
    var wk = el("div", { cls: "card" }), cols = el("div", { cls: "weeks" });
    var dow = (t.getDay() + 6) % 7, monday = addDays(today, -dow), weeks = [];
    for (var i = 7; i >= 0; i--) { var s = addDays(monday, -7 * i); if (addDays(s, 6) >= START) weeks.push(s); }
    var perWeek = TARGET * 12 / 52, maxN = 1;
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
    function countryOf(f) {
      var w = ctry[f.tmdb]; if (!w) return "";
      if (w.wiki) return w.wiki.replace(/^People's Republic of /, "").replace(/^United States of America$/, "United States");
      var code = w.primary || (w.countries && w.countries[0] && w.countries[0].code), hit = (w.countries || []).filter(function (c) { return c.code === code; })[0];
      return hit ? hit.name : "";
    }
    var grid = el("div", { cls: "grid2" });
    PLAYERS.forEach(function (p) {
      var mine = films.filter(function (f) { return f.p === p; }), cs = {};
      mine.forEach(function (f) { var c = countryOf(f); if (c) { cs[c] = true; allCountries[c] = true; } });
      var card = el("div", { cls: "card", style: "border-color:var(--" + p.cls + ");border-width:2px" });
      card.appendChild(el("h3", { cls: "disp " + p.cls, style: "font-size:24px;margin:0 0 8px", text: p.name }));
      card.appendChild(el("div", { cls: "row" }, [el("span", { cls: "muted", text: "Films" }), el("strong", { text: String(mine.length) })]));
      card.appendChild(el("div", { cls: "row" }, [el("span", { cls: "muted", text: "Countries" }), el("strong", { style: "text-align:right", text: Object.keys(cs).length ? Object.keys(cs).length + " · " + Object.keys(cs).sort().join(", ") : "–" })]));
      var wl = wls[p.lb];
      if (wl && (wl.count != null || (wl.current || []).length)) {
        var watchedSlugs = {}; mine.forEach(function (f) { if (f.slug) watchedSlugs[f.slug] = f; });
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

    // 5. Recently watched
    app.appendChild(el("h2", { text: "Recently watched" }));
    var rec = el("ul", { cls: "recent" });
    films.slice(0, 15).forEach(function (f) {
      rec.appendChild(el("li", null, [el("span", { cls: "muted", style: "min-width:56px", text: fmt(f.date) }),
        el("span", { cls: "dot", style: "background:var(--" + f.p.cls + ");margin-top:6px" }),
        el("span", { text: f.title + (f.year ? " (" + f.year + ")" : "") + (f.rewatch ? " · rewatch" : "") })]));
    });
    if (!films.length) rec.appendChild(el("li", { cls: "muted", text: "Nothing logged yet. Log a film in your Letterboxd diary and it shows here within the hour." }));
    app.appendChild(el("div", { cls: "card" }, [rec]));

    app.appendChild(el("footer", null, ["Films come from your Letterboxd diaries, synced every hour" + (lb.syncedAt ? " (last: " + new Date(lb.syncedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) + ")" : "") + ". No points, no fines: just the shared target. ",
      el("a", { href: "index.html", text: "Back to the December challenge" }), "."]));
  });
})();
