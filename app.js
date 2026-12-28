(function () {
  "use strict";
  var CFG = window.CHALLENGE || {};
  var REPO = CFG.repo;
  var PLAYERS = (CFG.players || []).map(function (p, i) { return { key: p.key, name: p.name, handle: String(p.github || ""), github: String(p.github || "").toLowerCase(), lb: String(p.letterboxd || "").toLowerCase(), cls: i === 0 ? "p1" : "p2" }; });
  var WEEKS = [
    { start: "2026-12-01", end: "2026-12-07", min: 7, theme: "The Comeback" },
    { start: "2026-12-08", end: "2026-12-14", min: 6, theme: "World Tour" },
    { start: "2026-12-15", end: "2026-12-21", min: 6, theme: "Director Deep Dive" },
    { start: "2026-12-22", end: "2026-12-28", min: 6, theme: "Decades Run" }
  ];
  var END = "2026-12-28", FREE_END = "2026-12-31", PICKS_PER_WEEK = 3, PICKS_SPARE = 3;
  var QUESTS = [
    { id: "theatre", match: "theatre", label: "Watched a film in a theatre", pts: 2 },
    { id: "silent", match: "silent", label: "Watched a silent film", pts: 2 },
    { id: "long", match: "3-hour", label: "Watched a 3-hour+ film", pts: 2 },
    { id: "country", match: "brand-new country", label: "A brand-new country for both", pts: 2 },
    { id: "marathon", match: "3 films in one day", label: "3 films in one day", pts: 3 },
    { id: "together", match: "debated together", label: "Watched + debated together", pts: 2 },
    { id: "convert", match: "converted a friend", label: "Converted a friend", pts: 2 }
  ];
  // Each week's list and picks lock when the week is over: midnight at the end of its last day (IST).
  // Keep in step with LOCKS in scripts/lock_watchlists.py.
  function lockAt(i) { var x = new Date(WEEKS[i].end + "T00:00:00+05:30"); x.setUTCDate(x.getUTCDate() + 1); return x; }
  function isLocked(i) { return new Date() >= lockAt(i); }
  var S = { films: [], bonuses: [], spots: [], ignored: 0, filter: "all", loaded: false, error: "", updated: null };

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) { var v = attrs[k]; if (v == null || v === false) continue;
      if (k === "text") n.textContent = v; else if (k === "cls") n.className = v; else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), v); else if (v === true) n.setAttribute(k, ""); else n.setAttribute(k, String(v)); }
    (kids || []).forEach(function (c) { if (c == null) return; n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function todayStr() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function fmtDate(s) { if (!s) return ""; var p = String(s).split("-"); var m = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]; return parseInt(p[2], 10) + " " + (m[parseInt(p[1], 10) - 1] || ""); }
  function rupees(n) { return "₹" + Math.round(n).toLocaleString("en-IN"); }
  function num(n) { return (Math.round(n * 10) / 10).toString(); }
  function pinfo(k) { return PLAYERS.filter(function (p) { return p.key === k; })[0]; }
  function playerOfLb(u) { u = String(u || "").toLowerCase(); var p = PLAYERS.filter(function (x) { return x.lb && x.lb === u; })[0]; return p ? p.key : null; }
  function playerOf(login) { login = String(login || "").toLowerCase(); var p = PLAYERS.filter(function (x) { return x.github === login; })[0]; return p ? p.key : null; }

  /* ---------- tabs ---------- */
  function showTab() {
    var h = (location.hash || "#tracker").slice(1);
    var t = h.indexOf("r-") === 0 ? "rules" : (h.indexOf("h-") === 0 ? "howto" : h);
    if (["tracker", "celebrate", "watch", "map", "notes", "howto", "rules", "pamphlet"].indexOf(t) < 0) t = "tracker";
    document.querySelectorAll(".tabs a").forEach(function (a) { if (a.dataset.tab === t) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    document.querySelectorAll("section.view").forEach(function (s) { s.classList.toggle("on", s.id === "v-" + t); });
    if (h.indexOf("r-") === 0 || h.indexOf("h-") === 0) { var tg = $(h); if (tg) tg.scrollIntoView(); }
    if (window.__celebrate) window.__celebrate(t);
  }
  window.addEventListener("hashchange", showTab); showTab();

  /* ---------- links ---------- */
  var base = "https://github.com/" + REPO + "/issues/new?template=";
  $("lnkFilm").href = base + "log-film.yml";
  $("lnkBonus").href = base + "bonus.yml";
  $("lnkSpot").href = base + "spot-check.yml";
  $("lnkCountry").href = base + "country.yml";
  $("lnkSame").href = base + "same-film.yml";
  $("lnkPay").href = base + "payment.yml";
  $("lnkViol").href = base + "violation.yml";
  $("lnkList").href = base + "watchlist.yml";
  $("lnkPicks").href = base + "assign.yml";
  $("lnkVeto").href = base + "veto.yml";
  var acct = $("acct");
  acct.appendChild(el("a", { href: "https://github.com/" + REPO + "/issues", target: "_blank", rel: "noopener", style: "color:#fff", text: "All entries on GitHub ↗" }));

  /* ---------- parsing issue forms ---------- */
  function sections(body) {
    var out = {}; var parts = String(body || "").split(/^###\s+/m);
    parts.slice(1).forEach(function (p) {
      var i = p.indexOf("\n"); var head = (i < 0 ? p : p.slice(0, i)).trim(); var val = (i < 0 ? "" : p.slice(i + 1)).trim();
      if (val === "_No response_") val = "";
      out[head.toLowerCase()] = val;
    });
    return out;
  }
  function proofText(sec) {
    for (var k in sec) if (k.indexOf("your review") === 0 || k.indexOf("extra proof") === 0 || k.indexOf("proof photos") === 0 || k.indexOf("proof link") === 0) return sec[k] || "";
    return "";
  }
  function proofParts(note) {
    var urls = [], txt = String(note || "");
    txt = txt.replace(/<img[^>]*src="(https:\/\/[^"]+)"[^>]*>/gi, function (_, u) { urls.push(u); return " "; });
    txt = txt.replace(/!\[[^\]]*\]\((https:\/\/[^)\s]+)\)/g, function (_, u) { urls.push(u); return " "; });
    txt = txt.replace(/\[[^\]]*\]\((https:\/\/[^)\s]+)\)/g, function (_, u) { urls.push(u); return " "; });
    txt = txt.replace(/https:\/\/[^\s)<>"]+/g, function (u) { urls.push(u); return " "; });
    return { urls: urls, text: txt.replace(/\s+/g, " ").trim() };
  }
  function refNum(t) { var n = parseInt(String(t || "").replace(/[^0-9]/g, ""), 10); return isNaN(n) ? NaN : n; }
  function lbFilms() {
    var out = [], es = (S.lb && S.lb.entries) || {};
    Object.keys(es).forEach(function (g) {
      var e = es[g], player = playerOfLb(e.user); if (!player) return;
      var num = refNum(g); if (isNaN(num)) return;
      var rev = String(e.review || "");
      var ig = (rev.match(/https?:\/\/(?:www\.)?instagram\.com\/[^\s<>"')]+/i) || [""])[0];
      var reel = /instagram\.com\/(?:[^\/]+\/)?reels?\//i.test(ig);
      var y = parseInt(e.year, 10);
      var endOfDay = new Date(e.watchedDate + "T23:59:59+05:30");
      var late = e.loggedAt ? (new Date(e.loggedAt) - endOfDay) > 24 * 3600 * 1000 : false;
      out.push({ num: num, lb: true, url: e.link, player: player, at: e.loggedAt || e.firstSeen || "",
        title: e.title || "Untitled", year: isNaN(y) ? null : y, date: e.watchedDate, insta: ig,
        proof: "Letterboxd",
        note: rev.replace(ig, "").replace(/#short\b/ig, "").trim(),
        rewatch: !!e.rewatch, short: /#short\b/i.test(rev), review: false, tmdb: String(e.tmdbId || ""),
        late: late, removed: !!e.removed,
        edited: (e.changes || []).some(function (c) { return c.field !== "removed"; }) });
    });
    return out;
  }
  function parseList(text) {
    return String(text || "").split("\n").map(function (l) {
      l = l.replace(/^\s*(?:[-*•]\s*(?:\[[ xX]\]\s*)?|\d+[.)]\s*)/, "").trim();
      if (!l) return null;
      var m = l.split(/\s+[-–—]\s+/);
      return { title: m[0].slice(0, 120), note: m.slice(1).join(" - ").slice(0, 120) };
    }).filter(Boolean).slice(0, 80);
  }
  function weekOfSec(v) { var m = String(v || "").match(/Week\s*(\d)/i); return m ? parseInt(m[1], 10) - 1 : -1; }
  function parseListSec(sec) {
    return { week: weekOfSec(sec["week"]), behalf: /^my opponent/i.test(String(sec["whose list is this?"] || "")), director: String(sec["week 3 director (week 3 only)"] || "").slice(0, 80),
      items: parseList(sec["theme films"]).map(function (x) { x.theme = true; return x; }).concat(parseList(sec["other films"]).map(function (x) { x.theme = false; return x; })) };
  }
  function parsePicksSec(sec) {
    var flags = sec["which picks fit this week's theme?"] || "";
    var films = [1, 2, 3].map(function (n) { return { title: String(sec["pick " + n] || "").trim().slice(0, 120), theme: checked(flags, "pick " + n + " fits") }; }).filter(function (x) { return x.title; });
    return { week: weekOfSec(sec["week"]), films: films, director: String(sec["week 3 only - the director your opponent must deep-dive"] || "").slice(0, 80), note: String(sec["note for your opponent"] || "").slice(0, 300) };
  }
  function latestFor(arr, key, i, beforeLock) {
    return (arr || []).filter(function (x) { return x.player === key && x.week === i && (!beforeLock || new Date(x.at) < lockAt(i)); }).sort(function (a, b) { return b.at.localeCompare(a.at); })[0] || null;
  }
  // The list (or picks) that counts for week i: the locked copy once the week has started, the latest draft before that.
  function effective(kind, key, i) {
    var p = pinfo(key); if (!p || i < 0) return null;
    var arr = kind === "lists" ? S.lists : S.picks, parse = kind === "lists" ? parseListSec : parsePicksSec;
    if (!isLocked(i)) { var d = latestFor(arr, key, i, false); return d ? Object.assign({ state: "draft" }, d) : null; }
    var snap = S.locks && S.locks.weeks && S.locks.weeks[String(i + 1)];
    if (snap && snap.lockedAt && new Date(snap.lockedAt) < lockAt(i)) snap = null;  // taken too early: wait for the real lock
    if (snap) {
      var e = snap[kind] && snap[kind][p.github];
      if (!e) return { state: "locked", none: true, items: [], films: [], week: i };
      return Object.assign({ state: "locked", url: "https://github.com/" + REPO + "/blob/main/locked/locks.json", num: e.number }, parse(sections(e.body)));
    }
    var b = latestFor(arr, key, i, true);
    return b ? Object.assign({ state: "locking" }, b) : { state: "locking", none: true, items: [], films: [], week: i };
  }
  function oppOf(key) { return PLAYERS.filter(function (p) { return p.key !== key; })[0] || null; }
  // The one veto per month: the first one (by time) that names a pick made for this player, filed before that week locked.
  function vetoFor(key) {
    var opp = oppOf(key); if (!opp) return null;
    var vs = (S.vetoes || []).filter(function (v) { return v.player === key; }).sort(function (a, b) { return a.at.localeCompare(b.at); });
    for (var k = 0; k < vs.length; k++) {
      for (var i = 0; i < WEEKS.length; i++) {
        var hit = (S.picks || []).some(function (pk) { return pk.player === opp.key && pk.week === i && pk.films.some(function (f) { return sameFilm(f.title, vs[k].film); }); });
        if (hit && new Date(vs[k].at) < lockAt(i)) return Object.assign({ week: i }, vs[k]);
      }
    }
    return null;
  }
  // Every pick made for this player, week by week.
  function picksFor(key) {
    var opp = oppOf(key), veto = vetoFor(key), out = [];
    if (!opp) return out;
    WEEKS.forEach(function (W, i) {
      var pk = effective("picks", opp.key, i);
      (pk && pk.films || []).forEach(function (f) { out.push({ title: f.title, theme: f.theme, week: i, vetoed: !!(veto && veto.week === i && sameFilm(veto.film, f.title)) }); });
    });
    return out;
  }
  function themeFit(f) {
    if (f.failed || f.copied || f.removed) return false;
    var wi = weekIndex(f.date); if (wi < 0) return false;
    var n = norm(f.title), wl = effective("lists", f.player, wi);
    if (wl && wl.items.some(function (it) { return it.theme && filmMatches(f, it.title); })) return true;
    return picksFor(f.player).some(function (pk) { return pk.week === wi && pk.theme && !pk.vetoed && filmMatches(f, pk.title); });
  }
  function norm(t) { return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\(\s*\d{4}\s*\)/g, "").replace(/[^a-z0-9]+/g, " ").replace(/^\s*the\s+/, "").trim(); }
  // Forgiving title match: ignores punctuation, accents, "The", years and "directed by …";
  // a bracketed alternative title also matches ("Pikunikku (Picnic)" = "Picnic");
  // and small spelling slips are allowed on longer titles ("Salam Bombay" = "Salaam Bombay!").
  function titleVariants(t) {
    var raw = String(t || "").replace(/\s+(?:-|–|—)?\s*(?:directed by|dir\.?|by)\s+.*$/i, "");
    var bases = [raw];
    var yr = raw.match(/^(.*?[\(\[][^\)\]]*\b(?:19|20)\d{2}\b[^\)\]]*[\)\]])/);
    if (yr) bases.push(yr[1]);                       // "Salam Bombay (1988), Mira Nair" -> drop what follows the year
    var dash = raw.split(/\s+[-–—]\s+/)[0];
    if (dash !== raw) bases.push(dash);              // "Tramps (2016) - Week 1"
    var out = [];
    bases.forEach(function (base) {
      out.push(norm(base.replace(/\([^)]*\)|\[[^\]]*\]/g, " ")));
      (base.match(/\(([^)]*)\)/g) || []).forEach(function (m) {
        m.slice(1, -1).split(/[,/;]/).forEach(function (part) { var n = norm(part.replace(/\b(19|20)\d{2}\b/g, "")); if (n && !/^\d+$/.test(n)) out.push(n); });
      });
    });
    return out.filter(function (x, i) { return x && out.indexOf(x) === i; });
  }
  function editDistance(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    var prev = []; for (var j = 0; j <= b.length; j++) prev[j] = j;
    for (var i = 1; i <= a.length; i++) {
      var cur = [i];
      for (var k = 1; k <= b.length; k++) cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  function sameFilm(a, b) {
    var va = titleVariants(a), vb = titleVariants(b);
    return va.some(function (x) { return vb.some(function (y) {
      if (x === y) return true;
      var n = Math.min(x.length, y.length), allow = n >= 12 ? 2 : (n >= 6 ? 1 : 0);
      return allow > 0 && editDistance(x, y) <= allow;
    }); });
  }
  // Does a logged film match a title typed on a list, in picks or in a form? Also tries the other
  // titles the film goes by on Wikidata (original-language title, English title, other spellings),
  // and any "Same film, different title" entries.
  function altTitles(f) { var w = f.tmdb && S.ctry ? S.ctry[f.tmdb] : null; return (w && w.titles) || []; }
  function filmMatches(f, title) {
    if (!norm(title)) return false;
    if (sameFilm(f.title, title)) return true;
    if (altTitles(f).some(function (a) { return sameFilm(a, title); })) return true;
    return (S.sameFilms || []).some(function (x) {
      return (sameFilm(x.a, f.title) && sameFilm(x.b, title)) || (sameFilm(x.b, f.title) && sameFilm(x.a, title));
    });
  }
  function watchedBy(key, title) { return !!norm(title) && S.films.some(function (f) { return f.player === key && !f.copied && filmMatches(f, title); }); }
  function checked(text, word) {
    var lines = String(text || "").split("\n");
    for (var i = 0; i < lines.length; i++) { var l = lines[i].toLowerCase(); if (l.indexOf("[x]") >= 0 && l.indexOf(word) >= 0) return true; }
    return false;
  }
  function classify(issues) {
    var films = [], bonuses = [], spots = [], payments = [], violations = [], lists = [], picks = [], vetoes = [], countryFixes = [], sameFilms = [], notes = [], ignored = 0;
    issues.forEach(function (is) {
      if (is.pull_request) return;
      var player = playerOf(is.user && is.user.login);
      var sec = sections(is.body);
      var base = { num: is.number, url: is.html_url, player: player, at: is.created_at || "" };
      var isFilm = "movie" in sec, isBonus = "what are you claiming?" in sec, isPay = "amount paid (₹)" in sec, isViol = "what's the violation?" in sec;
      var isSpot = !isViol && ("film issue number" in sec || "film id" in sec);
      var isList = "theme films" in sec, isPicks = "pick 1" in sec, isVeto = "film you're vetoing" in sec, isCountry = "country of origin" in sec, isSame = "title on the list or picks" in sec;
      if (!isFilm && !isBonus && !isSpot && !isPay && !isViol && !isList && !isPicks && !isVeto && !isCountry && !isSame) return;
      if (!player) { ignored++; return; }
      // Free-text notes written in the forms, for the Notes tab
      (function () {
        var wkN = String(sec["week"] || sec["which week? (needed for sick day pass)"] || sec["week (for unpaid fines)"] || "").match(/Week\s*(\d)/i);
        var wkTxt = wkN ? "Week " + wkN[1] : "";
        var n = null;
        if (isPicks) n = { kind: "Picks note", ctx: (wkTxt ? wkTxt + " picks" : "Picks"), text: sec["note for your opponent"] };
        else if (isBonus) n = { kind: "Bonus claim", ctx: String(sec["what are you claiming?"] || "").replace(/\s*\(.*?\)\s*$/, ""), text: sec["proof or note"] };
        else if (isVeto) n = { kind: "Veto", ctx: String(sec["film you're vetoing"] || ""), text: sec["reason (optional)"] };
        else if (isViol) n = { kind: "Violation", ctx: String(sec["what's the violation?"] || "").replace(/\s*\(.*?\)\s*$/, ""), text: sec["evidence"] };
        else if (isSpot) n = { kind: "Spot-check", ctx: String(sec["film id"] || sec["film issue number"] || "") + (sec["result"] ? " · " + String(sec["result"]).replace(/\s*\(.*?\)\s*$/, "") : ""), text: sec["the two questions you asked"] };
        if (n && String(n.text || "").trim()) notes.push({ player: player, at: base.at, num: base.num, url: base.url, kind: n.kind, ctx: n.ctx, text: String(n.text).trim().slice(0, 3000) });
      })();
      if (isSame) {
        sameFilms.push(Object.assign(base, { a: String(sec["title as logged on letterboxd"] || "").trim().slice(0, 200), b: String(sec["title on the list or picks"] || "").trim().slice(0, 200) }));
      } else if (isCountry) {
        countryFixes.push(Object.assign(base, { film: String(sec["film for the map"] || "").trim().slice(0, 200),
          names: String(sec["country of origin"] || "").split(/,|;|\/|\band\b|&/i).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 8) }));
      } else if (isFilm) {
        var flags = sec["extras"] || "";
        var y = parseInt(sec["year of release"], 10);
        films.push(Object.assign(base, {
          title: sec["movie"] || "Untitled", year: isNaN(y) ? null : y,
          date: String(sec["watched on"] || "").slice(0, 10),
          insta: String(sec["instagram post link"] || "").trim(),
          proof: sec["post type"] ? (/^reel/i.test(sec["post type"]) ? "Instagram reel" : "Instagram carousel") : (sec["proof"] || ""),
          note: proofText(sec),
          rewatch: checked(flags, "rewatch"), short: checked(flags, "short under"), assigned: checked(flags, "assigned"),
          review: false, theme: checked(flags, "theme")
        }));
      } else if (isBonus) {
        var wk = String(sec["which week? (needed for sick day pass)"] || "").match(/Week\s*(\d)/i);
        bonuses.push(Object.assign(base, { kind: String(sec["what are you claiming?"] || ""), week: wk ? parseInt(wk[1], 10) - 1 : -1 }));
      } else if (isList) {
        var lsec = parseListSec(sec);
        // shared on the opponent's behalf: it's the opponent's list, filed by this player
        if (lsec.behalf) { var o = oppOf(player); if (!o) return; base.filedBy = player; base.player = o.key; }
        lists.push(Object.assign(base, lsec));
      } else if (isPicks) {
        picks.push(Object.assign(base, parsePicksSec(sec)));
      } else if (isVeto) {
        vetoes.push(Object.assign(base, { film: String(sec["film you're vetoing"] || "").trim().slice(0, 120), reason: String(sec["reason (optional)"] || "").slice(0, 300) }));
      } else if (isPay) {
        var pw = String(sec["week you're paying for"] || "").match(/Week\s*(\d)/i);
        var amt = parseFloat(String(sec["amount paid (₹)"] || "").replace(/[^0-9.]/g, ""));
        payments.push(Object.assign(base, { week: pw ? parseInt(pw[1], 10) - 1 : -1, amount: isNaN(amt) ? 0 : amt, shots: proofParts(sec["payment screenshot"] || "").urls, txn: String(sec["transaction id"] || "").slice(0, 60) }));
      } else if (isViol) {
        var vk = String(sec["what's the violation?"] || "").toLowerCase();
        var vw = String(sec["week (for unpaid fines)"] || "").match(/Week\s*(\d)/i);
        var vref = String(sec["film id (for copied posts)"] || sec["film issue number (for copied posts)"] || "");
        var vf = refNum(vref);
        violations.push(Object.assign(base, { kind: vk.indexOf("unpaid") === 0 ? "unpaid" : (vk.indexOf("copied") === 0 ? "copied" : "other"), week: vw ? parseInt(vw[1], 10) - 1 : -1, film: isNaN(vf) ? null : vf, ref: vref, evidence: String(sec["evidence"] || "") }));
      } else {
        var fref = String(sec["film id"] || sec["film issue number"] || "");
        spots.push(Object.assign(base, { film: refNum(fref), ref: fref, failed: /^failed/i.test(sec["result"] || "") }));
      }
    });
    // spot-checks: only the first 3 per player count, and only on the opponent's films
    // Films logged on Letterboxd (synced hourly into data/letterboxd.json)
    var lbf = lbFilms();
    films = films.filter(function (f) { return !lbf.some(function (l) { return l.player === f.player && l.date === f.date && sameFilm(l.title, f.title); }); }).concat(lbf);
    spots.sort(function (a, b) { return a.at.localeCompare(b.at); });
    var used = {}; var failedNums = {};
    var filmByNum = {}; films.forEach(function (f) { filmByNum[f.num] = f; });
    function findFilm(num, ref) {
      if (filmByNum[num]) return filmByNum[num];
      var r = String(ref || "").toLowerCase().replace(/\/+$/, "");
      return r.indexOf("letterboxd.com/") >= 0 ? films.filter(function (f) { return f.lb && String(f.url).toLowerCase().replace(/\/+$/, "") === r; })[0] : null;
    }
    spots.forEach(function (s) {
      var f = findFilm(s.film, s.ref); if (f) s.film = f.num;
      s.valid = !!(f && f.player !== s.player) && (used[s.player] || 0) < 3;
      if (s.valid) { used[s.player] = (used[s.player] || 0) + 1; if (s.failed) failedNums[s.film] = true; }
    });
    films.forEach(function (f) { f.failed = !!failedNums[f.num]; });
    // violations: filed against the other player
    violations.forEach(function (v) {
      v.against = PLAYERS.filter(function (p) { return p.key !== v.player; }).map(function (p) { return p.key; })[0] || null;
      if (v.kind === "copied") { var f = findFilm(v.film, v.ref); if (f) v.film = f.num; v.valid = !!(f && f.player !== v.player); if (v.valid) f.copied = true; }
      else if (v.kind === "unpaid") v.valid = v.week >= 0;
      else v.valid = true;
    });
    S.lists = lists; S.picks = picks; S.vetoes = vetoes;
    S.sameFilms = sameFilms.filter(function (x) { return norm(x.a) && norm(x.b); });
    // "Assigned" only counts if the film is one of the opponent's picks (not vetoed)
    var pickCache = {};
    films.forEach(function (f) {
      var pl = pickCache[f.player] || (pickCache[f.player] = picksFor(f.player));
      f.assigned = pl.some(function (pk) { return !pk.vetoed && filmMatches(f, pk.title); });
    });
    countryFixes.sort(function (a, b) { return a.at.localeCompare(b.at); });
    S.countryFixes = countryFixes;
    S.notes = notes;
    S.issueTitles = {}; issues.forEach(function (is) { S.issueTitles[is.number] = is.title || ""; });
    S.films = films; S.bonuses = bonuses; S.spots = spots; S.payments = payments; S.violations = violations; S.ignored = ignored; S.spotUsed = used;
  }

  /* ---------- scoring ---------- */
  function filmValue(f) { return (f.failed || f.copied || f.removed) ? 0 : ((f.rewatch || f.short) ? 0.5 : 1); }
  function filmPoints(f) { if (f.copied) return -3; if (f.failed) return -2; if (f.removed) return 0; var y = f.year; return filmValue(f) + ((y && y < 1980) ? 1 : 0) + (f.assigned ? 1 : 0) + (f.review ? 2 : 0); }
  function dayDiff(a, b) { return Math.round((new Date(b + "T12:00:00Z") - new Date(a + "T12:00:00Z")) / 86400000); }
  function daysLeftText(i) { var n = dayDiff(todayStr(), WEEKS[i].end) + 1; return n <= 1 ? "last day" : n + " days left"; }
  function liveDot() { return el("span", { cls: "live-dot", "aria-hidden": "true" }); }
  function payWindow(i) { var t = todayStr(), W = WEEKS[i]; return t > W.end && t <= addDays(W.end, 2); }
  function addDays(d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function weekIndex(d) { for (var i = 0; i < WEEKS.length; i++) if (d >= WEEKS[i].start && d <= WEEKS[i].end) return i; return -1; }
  function calc(key) {
    var today = todayStr();
    var fs = S.films.filter(function (f) { return f.player === key; });
    var bs = S.bonuses.filter(function (b) { return b.player === key; }).sort(function (a, b) { return a.at.localeCompare(b.at); });
    var quests = {}, qpts = 0, sick = -1, don = null;
    bs.forEach(function (b) {
      var k = b.kind.toLowerCase();
      if (k.indexOf("side quest") === 0) { QUESTS.forEach(function (q) { if (k.indexOf(q.match) >= 0 && !quests[q.id]) { quests[q.id] = true; qpts += q.pts; } }); }
      else if (k.indexOf("sick day") >= 0) { if (sick < 0 && b.week >= 0) sick = b.week; }
      else if (k.indexOf("double or nothing") >= 0) { if (don === null) don = k.indexOf("won") >= 0 ? 3 : -3; }
    });
    var films = 0, pts = 0;
    var weeks = WEEKS.map(function () { return { count: 0, theme: 0 }; });
    fs.forEach(function (f) { var wi = weekIndex(f.date); if (wi < 0) return; films += filmValue(f); pts += filmPoints(f); weeks[wi].count += filmValue(f); if (themeFit(f)) weeks[wi].theme++; });
    // Picks: watch at least (picks given - 3), i.e. 9 of 12; -3 points per pick short, counted after the last week
    var pl = picksFor(key).filter(function (x) { return !x.vetoed; });
    var pw = pl.filter(function (x) { return fs.some(function (f) { return weekIndex(f.date) >= 0 && !f.failed && !f.copied && !f.removed && filmMatches(f, x.title); }); }).length;
    var pneed = Math.max(0, pl.length - PICKS_SPARE), pshort = today > END ? Math.max(0, pneed - pw) : 0;
    var missed = 0, owes = 0, themeBonus = 0;
    weeks.forEach(function (w, i) {
      var W = WEEKS[i]; w.done = w.theme >= 2; if (w.done) themeBonus += 2;
      if (today < W.start) w.status = "soon";
      else if (today <= W.end) w.status = "wip";
      else if (w.count >= W.min) w.status = "ok";
      else if (sick === i) w.status = "sick";
      else { w.status = "bad"; missed++; w.fine = (W.min - w.count) * 200; }
      // money for this week
      w.fine = w.fine || 0;
      var deadline = new Date(addDays(W.end, 2) + "T23:59:59+05:30");
      w.deadline = addDays(W.end, 2);
      var pays = (S.payments || []).filter(function (x) { return x.player === key && x.week === i; });
      w.pays = pays;
      w.paid = pays.reduce(function (t, x) { return t + x.amount; }, 0);
      var onTime = pays.filter(function (x) { return new Date(x.at) <= deadline; }).reduce(function (t, x) { return t + x.amount; }, 0);
      var reported = (S.violations || []).some(function (v) { return v.valid && v.kind === "unpaid" && v.against === key && v.week === i; });
      var late = new Date() > deadline && onTime < w.fine;
      w.doubled = w.fine > 0 && late && reported;
      w.due = w.doubled ? w.fine * 2 : w.fine;
      w.pay = w.due <= 0 ? "none" : (w.paid >= w.due ? "paid" : (new Date() <= deadline ? "due" : (w.doubled ? "doubled" : "overdue")));
      owes += w.due;
    });
    var paidTotal = weeks.reduce(function (t, w) { return t + w.paid; }, 0);
    var outstanding = weeks.reduce(function (t, w) { return t + Math.max(0, w.due - w.paid); }, 0);
    var extra = don || 0;
    var picks = { total: pl.length, watched: pw, need: pneed, short: pshort };
    return { films: films, pts: pts, themeBonus: themeBonus, qpts: qpts, extra: extra, don: don, missed: missed, owes: owes, paid: paidTotal, outstanding: outstanding, total: pts + themeBonus + qpts + extra - 3 * missed - 3 * pshort, picks: picks, weeks: weeks, count: fs.length, sick: sick, quests: quests, spot: (S.spotUsed && S.spotUsed[key]) || 0 };
  }

  /* ---------- render ---------- */
  // Notes tab: every note written in a form, plus comments on the GitHub issues, newest first
  function textWithLinks(t) {
    var out = el("div", { style: "white-space:pre-wrap;font-size:14px;margin-top:4px" });
    String(t).replace(/!\[[^\]]*\]\((https?:[^)\s]+)\)/g, "$1").replace(/<img[^>]*src="(https?:[^"]+)"[^>]*>/g, "$1")
      .split(/(https?:\/\/[^\s)<>]+)/).forEach(function (part, i) {
        if (i % 2) out.appendChild(el("a", { href: part, target: "_blank", rel: "noopener", text: /\.(png|jpe?g|gif|webp)$|user-attachments|githubusercontent/i.test(part) ? "[image]" : part }));
        else if (part) out.appendChild(document.createTextNode(part));
      });
    return out;
  }
  function renderNotes() {
    var box = $("notesBox"); if (!box) return;
    clear(box);
    var items = (S.notes || []).slice();
    (S.comments || []).forEach(function (c) {
      var who = playerOf(c.user && c.user.login); if (!who || !String(c.body || "").trim()) return;
      var num = parseInt(String(c.issue_url || "").split("/").pop(), 10);
      items.push({ player: who, at: c.created_at || "", num: num, url: c.html_url, kind: "Comment", ctx: "on #" + num + ((S.issueTitles || {})[num] ? " " + S.issueTitles[num] : ""), text: String(c.body).trim().slice(0, 3000) });
    });
    items.sort(function (a, b) { return b.at.localeCompare(a.at); });
    var f = S.notesFilter || "all";
    box.appendChild(el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px" }, [{ k: "all", n: "Everyone" }].concat(PLAYERS.map(function (p) { return { k: p.key, n: p.name }; })).map(function (o) {
      return el("button", { cls: "btn" + (f === o.k ? "" : " ghost"), type: "button", text: o.n, onclick: function () { S.notesFilter = o.k; renderNotes(); } });
    })));
    var shown = items.filter(function (x) { return f === "all" || x.player === f; });
    if (!shown.length) { box.appendChild(el("p", { cls: "muted", text: !S.loaded ? "Loading…" : "No notes yet." })); return; }
    shown.forEach(function (x) {
      var p = pinfo(x.player) || {};
      var d = x.at ? new Date(x.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
      box.appendChild(el("div", { cls: "card", style: "margin-bottom:10px" }, [
        el("div", { style: "display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:13px" }, [
          el("span", { cls: "pill " + (p.cls || ""), text: p.name || "" }),
          el("strong", { text: x.kind }), el("span", { cls: "muted", text: x.ctx || "" }),
          el("span", { cls: "muted", style: "margin-left:auto", text: d }),
          x.url ? el("a", { href: x.url, target: "_blank", rel: "noopener", text: "#" + x.num }) : null]),
        textWithLinks(x.text)]));
    });
  }
  function render() { renderStatus(); renderScore(); renderWeeks(); renderPot(); renderExtras(); renderLog(); renderWatch(); renderMap(); renderNotes(); renderCelebrate(); renderBanner(); }
  function yearOf(t) { var m = String(t || "").match(/\b(19\d{2}|20\d{2})\b/); return m ? parseInt(m[1], 10) : null; }
  // What's missing from a player's plan for week i (their list + the picks made for them).
  function readinessWeek(key, i) {
    var W = WEEKS[i], wl = effective("lists", key, i), issues = [];
    var picks = picksFor(key).filter(function (x) { return x.week === i && !x.vetoed; });
    var seen = {}, planned = 0, themed = [];
    (wl ? wl.items : []).map(function (it) { return { title: it.title, theme: it.theme }; }).concat(picks).forEach(function (it) {
      var n = norm(it.title); if (!n || seen[n]) return; seen[n] = true; planned++; if (it.theme) themed.push(it);
    });
    if (!wl) issues.push("No list shared yet.");
    if (planned < W.min) issues.push(planned + " of " + W.min + " films planned (your list + their picks). Add " + (W.min - planned) + " more.");
    if (themed.length < 2) issues.push(themed.length + " of 2 theme films.");
    if (picks.length < PICKS_PER_WEEK) issues.push("Waiting for " + (oppOf(key) ? oppOf(key).name : "your opponent") + "'s " + PICKS_PER_WEEK + " picks (" + picks.length + " so far).");
    if (i === 2 && !directorFor(key)) issues.push("Add your Week 3 director to your Week 3 watchlist.");
    if (i === 3) {
      var ys = themed.map(function (x) { return yearOf(x.title); }).filter(Boolean);
      var miss = [1960, 1970, 1980, 1990, 2000].filter(function (d) { return !ys.some(function (y) { return y >= d && y < d + 10; }); });
      if (miss.length) issues.push("Decades not covered by theme films (add years in brackets): " + miss.map(function (d) { return "'" + String(d).slice(2) + "s"; }).join(", ") + ".");
    }
    return { ok: !issues.length, issues: issues, planned: planned };
  }
  // Week 3: each player chooses their own director, on their Week 3 watchlist.
  // (Older picks forms could name one for the opponent; that's only used if no own choice is given.)
  function directorFor(key) {
    var wl = effective("lists", key, 2); if (wl && wl.director) return wl.director.trim();
    var opp = oppOf(key), pk = opp ? effective("picks", opp.key, 2) : null; return pk && pk.director ? pk.director : "";
  }
  function lockLabel(i) { return "Mon " + fmtDate(WEEKS[i].end) + ", midnight"; }
  function renderWatch() {
    var box = $("watchBox"); clear(box);
    var t = todayStr(), cur = weekIndex(t);
    var nextOpen = -1; for (var k = 0; k < WEEKS.length; k++) if (!isLocked(k)) { nextOpen = k; break; }
    PLAYERS.forEach(function (p) {
      var opp = oppOf(p.key), r = calc(p.key), veto = vetoFor(p.key);
      var card = el("article", { cls: "pcard " + p.cls }, [el("div", { cls: "pname", style: "font-size:24px", text: p.name.toUpperCase() })]);
      card.appendChild(el("div", { style: "font-size:14px" }, [
        el("strong", { text: "Picks watched: " }), r.picks.watched + " of " + r.picks.total + (r.picks.total ? " (need " + r.picks.need + ")" : ""),
        el("br"), el("strong", { text: "Veto: " }), veto ? "used on " + veto.film + " (week " + (veto.week + 1) + ")" : "not used yet (one for the month)"
      ]));
      WEEKS.forEach(function (W, i) {
        var wl = effective("lists", p.key, i);
        var picks = picksFor(p.key).filter(function (x) { return x.week === i; });
        var state = isLocked(i) ? (wl && wl.state === "locked" ? "🔒 Locked" : "🔒 Locking…") : "Draft · locks " + lockLabel(i);
        var open = i === cur || i === nextOpen;
        var det = el("details", { cls: "ht", open: open ? true : null });
        det.appendChild(el("summary", null, [i === cur ? liveDot() : null, "Week " + (i + 1) + " · " + W.theme + " ", el("span", { cls: "pill " + (isLocked(i) ? "soon" : "wip"), style: "margin-left:6px", text: state })]));
        det.appendChild(el("div", { cls: "muted", style: "font-size:12px;margin-bottom:6px", text: fmtDate(W.start) + " – " + fmtDate(W.end) + " · " + W.min + " films" }));
        if (!isLocked(i) && i === nextOpen && S.loaded) {
          var rd = readinessWeek(p.key, i);
          var rb = el("div", { style: "border-radius:10px;padding:8px 12px;margin-bottom:8px;font-size:13px;background:" + (rd.ok ? "var(--okbg)" : "var(--warnbg)") + ";color:" + (rd.ok ? "var(--ok)" : "#4A3500") }, [el("strong", { text: rd.ok ? "✓ Ready for week " + (i + 1) : "Not ready yet" })]);
          if (rd.issues.length) rb.appendChild(el("ul", { style: "margin:4px 0 0;padding-left:18px" }, rd.issues.map(function (x) { return el("li", { text: x }); })));
          det.appendChild(rb);
        }
        if (i === 2) det.appendChild(el("div", { style: "font-size:14px;margin-bottom:6px" }, [el("strong", { text: "Director: " }), directorFor(p.key) || "not chosen yet"]));
        if (wl && !wl.none) {
          var ql = el("div", { cls: "qlist" });
          wl.items.forEach(function (it) {
            var w = watchedBy(p.key, it.title);
            ql.appendChild(el("label", null, [el("span", { "aria-hidden": "true", style: "width:18px;text-align:center;font-weight:700;color:" + (w ? "var(--ok)" : "#bbb"), text: w ? "✓" : "○" }), el("span", { style: w ? "color:var(--mute)" : null, text: it.title }), it.theme ? el("span", { cls: "tag", style: "margin-left:auto", text: "Theme" }) : null]));
          });
          det.appendChild(el("div", { style: "display:flex;justify-content:space-between;font-size:13px" }, [el("strong", { text: p.name + "'s list" + (wl.behalf && oppOf(p.key) ? " (shared by " + oppOf(p.key).name + ")" : "") }), wl.url ? el("a", { href: wl.url, target: "_blank", rel: "noopener", text: wl.state === "draft" ? "edit" : "locked copy" }) : null]));
          det.appendChild(ql);
        } else det.appendChild(el("p", { cls: "muted", style: "margin:0;font-size:13px", text: !S.loaded ? "Loading…" : (isLocked(i) ? "No list was shared before the lock: no theme films from a list this week." : "No list yet.") }));
        det.appendChild(el("strong", { style: "display:block;font-size:13px;margin-top:8px", text: "Picked by " + (opp ? opp.name : "?") }));
        if (!picks.length) det.appendChild(el("p", { cls: "muted", style: "margin:0;font-size:13px", text: "No picks yet." }));
        else {
          var pl = el("div", { cls: "qlist" });
          picks.forEach(function (x) {
            var w = watchedBy(p.key, x.title);
            pl.appendChild(el("label", null, [el("span", { style: x.vetoed ? "text-decoration:line-through;color:var(--mute)" : null, text: x.title }), x.theme && !x.vetoed ? el("span", { cls: "tag", text: "Theme" }) : null, el("span", { cls: "pill " + (x.vetoed ? "bad" : w ? "ok" : "soon"), style: "margin-left:auto", text: x.vetoed ? "Vetoed" : w ? "Watched" : "To watch" })]));
          });
          det.appendChild(pl);
          var pkObj = effective("picks", opp ? opp.key : "", i);
          if (pkObj && pkObj.note && String(pkObj.note).trim()) det.appendChild(el("p", { style: "margin:4px 0 0;font-size:12px;font-style:italic;color:var(--mute);white-space:pre-wrap", text: "Note from " + opp.name + ": " + String(pkObj.note).trim().slice(0, 400) }));
          if (picks.some(function (x) { return x.vetoed; }) && !isLocked(i)) det.appendChild(el("p", { style: "margin:4px 0 0;font-size:12px;color:var(--red-d)", text: (opp ? opp.name : "Their opponent") + " needs to submit this week's picks again with a replacement before the lock." }));
        }
        card.appendChild(det);
      });
      box.appendChild(card);
    });
  }
  function renderPot() {
    var t = $("potTbl"); clear(t);
    var c = {}; PLAYERS.forEach(function (p) { c[p.key] = calc(p.key); });
    t.appendChild(el("tr", null, [el("th", { text: "Week" }), el("th", { text: "Pay by" })].concat(PLAYERS.map(function (p) { return el("th", { text: p.name }); }))));
    var L = { paid: ["Paid", "ok"], due: ["Due", "wip"], overdue: ["Overdue", "bad"], doubled: ["Late · doubled", "bad"] };
    WEEKS.forEach(function (W, i) {
      var cells = PLAYERS.map(function (p) {
        var w = c[p.key].weeks[i];
        if (w.pay === "none") return el("td", { cls: "muted", text: w.status === "soon" || w.status === "wip" ? "–" : "No fine" });
        var kids = [el("div", { text: "Fine " + rupees(w.due) + (w.doubled ? " (doubled)" : "") }), el("span", { cls: "pill " + L[w.pay][1], text: L[w.pay][0] })];
        w.pays.forEach(function (x) {
          var row = el("div", { style: "font-size:12px;margin-top:3px" }, ["Paid " + rupees(x.amount) + " · ", el("a", { href: x.url, target: "_blank", rel: "noopener", text: "#" + x.num })]);
          x.shots.slice(0, 2).forEach(function (u, k) { row.appendChild(document.createTextNode(" · ")); row.appendChild(el("a", { href: u, target: "_blank", rel: "noopener noreferrer", text: "screenshot" + (x.shots.length > 1 ? " " + (k + 1) : "") })); });
          kids.push(row);
        });
        return el("td", null, kids);
      });
      var due = payWindow(i);
      t.appendChild(el("tr", { cls: due ? "wk-now" : null }, [el("td", null, [el("strong", null, [due ? liveDot() : null, "Week " + (i + 1)]), due ? el("div", { cls: "muted", style: "font-size:12px", text: "Payment due now" }) : null]), el("td", { text: fmtDate(addDays(W.end, 2)) + ", 11:59 pm" })].concat(cells)));
    });
    t.appendChild(el("tr", null, [el("td", null, [el("strong", { text: "Total" })]), el("td", { text: "" })].concat(PLAYERS.map(function (p) {
      var r = c[p.key];
      return el("td", null, [el("div", { text: "Fines " + rupees(r.owes) }), el("div", { text: "Paid " + rupees(r.paid) }), el("strong", { style: "color:" + (r.outstanding ? "var(--red)" : "var(--ok)"), text: "Still to pay " + rupees(r.outstanding) })]);
    }))));
    var collected = PLAYERS.reduce(function (s2, p) { return s2 + c[p.key].paid; }, 0);
    $("potSum").textContent = "Pot collected so far: " + rupees(collected) + ".";
    var vl = $("violList"); clear(vl);
    var vs = (S.violations || []).slice().sort(function (a, b) { return b.at.localeCompare(a.at); });
    if (!vs.length) { vl.appendChild(el("p", { cls: "muted", style: "margin:0", text: "No violations raised." })); return; }
    vs.forEach(function (v) {
      var by = pinfo(v.player), ag = pinfo(v.against);
      var what = v.kind === "unpaid" ? ("Unpaid fine, week " + (v.week + 1)) : v.kind === "copied" ? ("Copied review on film #" + (v.film || "?")) : "Other rule break";
      var effect = !v.valid ? "Not counted (check the week or film number)" : v.kind === "copied" ? "Film scores 0, −3" : v.kind === "unpaid" ? "Fine doubles if not paid by the deadline" : "Settle it in the chat";
      vl.appendChild(el("div", { style: "display:flex;gap:10px;flex-wrap:wrap;align-items:baseline;padding:6px 0;border-bottom:1px solid var(--line);font-size:14px" }, [
        el("span", { cls: "pill bad", text: "Violation" }),
        el("strong", { text: what }),
        el("span", { cls: "muted", text: (by ? by.name : "?") + " against " + (ag ? ag.name : "?") + " · " + effect }),
        el("a", { href: v.url, target: "_blank", rel: "noopener", text: "#" + v.num })
      ]));
    });
  }
  function renderStatus() {
    var s = $("status"); clear(s);
    var setup = PLAYERS.some(function (p) { return !p.github || p.github.indexOf("_username") >= 0 || p.github.indexOf("github_username") >= 0; });
    if (setup) s.appendChild(el("div", { cls: "note", text: "Setup: put both GitHub usernames in config.js, or a player's entries won't count." }));
    if (S.error) s.appendChild(el("div", { cls: "note err", text: S.error }));
    if (S.ignored) s.appendChild(el("div", { cls: "note", text: S.ignored + " entr" + (S.ignored === 1 ? "y" : "ies") + " from other GitHub accounts ignored." }));
    var t = todayStr(), now = "", ci = weekIndex(t);
    if (t < WEEKS[0].start) { var d = dayDiff(t, WEEKS[0].start); now = "Starts Tue 1 Dec, " + (d === 1 ? "tomorrow" : "in " + d + " days") + " · Week 1: " + WEEKS[0].theme; }
    else if (ci >= 0) now = "Week " + (ci + 1) + " of " + WEEKS.length + " · " + WEEKS[ci].theme + " · " + daysLeftText(ci);
    else if (t <= FREE_END) now = "Challenge over · free days until 31 Dec, just for fun";
    else now = "Challenge over · final scores";
    var upd = S.updated ? "Updated " + S.updated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : (S.loaded ? "" : "Loading…");
    var u = $("updated"); clear(u);
    u.appendChild(el("strong", { style: "color:var(--ink)" }, [ci >= 0 ? liveDot() : null, now]));
    if (upd) u.appendChild(document.createTextNode(" · " + upd));
    if (S.lb && S.lb.syncedAt) u.appendChild(document.createTextNode(" · Letterboxd synced " + new Date(S.lb.syncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })));
  }

  // Line-by-line score, so either player can check the maths
  function breakdown(key, r) {
    var rows = [], opp = oppOf(key), today = todayStr();
    function row(label, detail, pts, muted) { rows.push({ label: label, detail: detail, pts: pts, muted: !!muted }); }
    var fs = S.films.filter(function (f) { return f.player === key; }).sort(function (a, b) { return (a.date || "").localeCompare(b.date || "") || a.num - b.num; });
    fs.forEach(function (f) {
      var name = fmtDate(f.date) + " · " + f.title + (f.year ? " (" + f.year + ")" : "");
      if (weekIndex(f.date) < 0) { row(name, "Outside the 4 weeks: no points", 0, true); return; }
      if (f.copied) { row(name, "Copied review: film scores 0, −3", -3); return; }
      if (f.failed) { row(name, "Failed spot-check: film scores 0, −2", -2); return; }
      if (f.removed) { row(name, "Deleted on Letterboxd: scores 0", 0, true); return; }
      var parts = [f.rewatch ? "Rewatch 0.5" : (f.short ? "Short film 0.5" : "Film 1")];
      if (f.year && f.year < 1980) parts.push("before 1980 +1");
      if (f.assigned) parts.push("picked by " + (opp ? opp.name : "opponent") + " +1");
      if (themeFit(f)) parts.push("theme film");
      row(name, parts.join(" · "), filmPoints(f));
    });
    WEEKS.forEach(function (W, i) {
      var w = r.weeks[i]; if (w.status === "soon") return;
      var th = fs.filter(function (f) { return weekIndex(f.date) === i && themeFit(f); }).map(function (f) { return f.title; });
      row("Week " + (i + 1) + " theme · " + W.theme, th.length + " theme film" + (th.length === 1 ? "" : "s") + (th.length ? ": " + th.join(", ") : "") + (w.done ? "" : " (needs 2)"), w.done ? 2 : 0, !w.done);
      if (w.status === "bad") row("Week " + (i + 1) + " target", num(w.count) + " of " + W.min + " films: missed", -3);
      else if (w.status === "sick") row("Week " + (i + 1) + " target", num(w.count) + " of " + W.min + " films: covered by Sick Day Pass", 0, true);
      else if (w.status === "ok") row("Week " + (i + 1) + " target", num(w.count) + " of " + W.min + " films: met", 0, true);
    });
    QUESTS.forEach(function (q) { if (r.quests[q.id]) row("Side quest", q.label, q.pts); });
    if (r.don !== null) row("Double or Nothing", r.don > 0 ? "won" : "lost", r.don);
    var pk = r.picks;
    if (today > END) row("Picks", pk.watched + " of " + pk.total + " watched, needed " + pk.need + (pk.short ? ": " + pk.short + " short" : ": met"), -3 * pk.short, !pk.short);
    else row("Picks", pk.watched + " of " + pk.total + " watched so far · counted after 28 Dec", 0, true);
    return rows;
  }
  function breakdownEl(key, r) {
    var rows = breakdown(key, r);
    function sign(n) { return n > 0 ? "+" + num(n) : (n < 0 ? "−" + num(-n) : "0"); }
    S.bdOpen = S.bdOpen || {};
    var d = el("details", { cls: "bd", open: !!S.bdOpen[key] }, [el("summary", { text: "Score breakdown" }),
      el("table", { cls: "tbl bd-tbl" }, [el("tbody", null, rows.map(function (x) {
        return el("tr", { cls: x.muted ? "muted" : null }, [el("td", null, [el("div", { text: x.label }), el("div", { cls: "muted", style: "font-size:12px", text: x.detail })]),
          el("td", { style: "text-align:right;white-space:nowrap;font-weight:600", text: sign(x.pts) })]);
      }).concat([el("tr", null, [el("td", null, [el("strong", { text: "Total" })]), el("td", { style: "text-align:right;font-weight:700", text: num(r.total) })])]))])]);
    d.addEventListener("toggle", function () { S.bdOpen[key] = d.open; });  // stays open when the scores refresh
    return d;
  }
  function renderScore() {
    var box = $("score"); clear(box);
    var c = {}; PLAYERS.forEach(function (p) { c[p.key] = calc(p.key); });
    var a = PLAYERS[0], b = PLAYERS[1], leader = null;
    if (a && b) { if (c[a.key].total !== c[b.key].total) leader = c[a.key].total > c[b.key].total ? a.key : b.key; else if (c[a.key].films !== c[b.key].films) leader = c[a.key].films > c[b.key].films ? a.key : b.key; }
    var anyFilms = S.films.length > 0;
    PLAYERS.forEach(function (p) {
      var r = c[p.key], pct = Math.min(100, Math.round(r.films / 25 * 100));
      box.appendChild(el("article", { cls: "pcard " + p.cls, "aria-label": p.name + " scorecard" }, [
        el("header", null, [el("div", null, [el("div", { cls: "pname", text: p.name.toUpperCase() }), el("div", { cls: "muted", style: "font-size:12px", text: "@" + p.handle })]), leader === p.key && anyFilms ? el("span", { cls: "lead", text: "LEADING" }) : null]),
        el("div", null, [el("div", { style: "display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px" }, [el("span", { text: num(r.films) + " of 25 films" }), el("span", { text: pct + "%" })]),
          el("div", { cls: "bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "25", "aria-valuenow": String(r.films), "aria-label": p.name + " progress to 25 films" }, [el("i", { style: "width:" + pct + "%" })]),
          el("div", { style: "font-size:13px;margin-top:6px;color:" + (r.picks.short ? "var(--red-d)" : "var(--mute)"), text: "Picks watched " + r.picks.watched + " of " + r.picks.total + (r.picks.total ? " · need " + r.picks.need : "") + (r.picks.short ? " · −" + (3 * r.picks.short) + " points" : "") })]),
        el("div", { cls: "stats" }, [
          el("div", { cls: "stat" }, [el("b", { text: num(r.total) }), el("span", { text: "final score" })]),
          el("div", { cls: "stat" }, [el("b", { text: num(r.pts) }), el("span", { text: "film points" })]),
          el("div", { cls: "stat" }, [el("b", { text: (r.themeBonus + r.qpts + r.extra >= 0 ? "+" : "") + num(r.themeBonus + r.qpts + r.extra) }), el("span", { text: "bonuses" })]),
          el("div", { cls: "stat owes" }, [el("b", { text: rupees(r.outstanding) }), el("span", { text: "still to pay" + (r.missed ? " · " + r.missed + " missed wk" : "") })])
        ]),
        breakdownEl(p.key, r)
      ]));
    });
    var collected = PLAYERS.reduce(function (s, p) { return s + c[p.key].paid; }, 0);
    box.appendChild(el("p", { cls: "muted", style: "grid-column:1/-1;margin:0;font-size:14px", text: "Pot collected: " + rupees(collected) + ". Fines are ₹200 per film short of each week's minimum, payable by the Wednesday after the week ends." }));
  }
  function renderWeeks() {
    var t = $("weekTbl"); clear(t);
    var c = {}; PLAYERS.forEach(function (p) { c[p.key] = calc(p.key); });
    t.appendChild(el("tr", null, [el("th", { text: "Week" }), el("th", { text: "Theme" }), el("th", { text: "Min" })].concat(PLAYERS.map(function (p) { return el("th", { text: p.name }); }))));
    var L = { soon: ["Upcoming", "soon"], wip: ["In progress", "wip"], ok: ["Done", "ok"], sick: ["Sick Day Pass", "wip"], bad: ["Missed", "bad"] };
    WEEKS.forEach(function (W, i) {
      var cells = PLAYERS.map(function (p) {
        var w = c[p.key].weeks[i], l = L[w.status];
        var kids;
        if (w.status === "wip") {
          var togo = Math.max(0, W.min - w.count);
          kids = [el("div", { text: num(w.count) + " of " + W.min }), el("span", { cls: "pill " + (togo ? "wip" : "ok"), text: togo ? num(togo) + " to go · " + daysLeftText(i) : "Minimum met" })];
        } else kids = [el("div", { text: num(w.count) + " film" + (w.count === 1 ? "" : "s") }), el("span", { cls: "pill " + l[1], text: l[0] + (w.status === "bad" ? " · " + rupees(w.fine) : "") })];
        if (w.done) kids.push(el("div", { style: "font-size:12px;color:var(--ok);margin-top:3px", text: "Theme done +2" }));
        return el("td", null, kids);
      });
      var td = todayStr(), isNow = td >= W.start && td <= W.end, isPast = td > W.end;
      t.appendChild(el("tr", { cls: isNow ? "wk-now" : (isPast ? "wk-past" : null) }, [el("td", null, [el("strong", null, [isNow ? liveDot() : null, "Week " + (i + 1)]), el("div", { cls: "muted", style: "font-size:12px", text: isNow ? "This week · " + fmtDate(W.start) + " – " + fmtDate(W.end) : fmtDate(W.start) + " – " + fmtDate(W.end) })]), el("td", { text: W.theme }), el("td", { text: String(W.min) })].concat(cells)));
    });
  }
  function renderExtras() {
    var box = $("extras"); clear(box);
    PLAYERS.forEach(function (p) {
      var r = calc(p.key);
      var ql = el("div", { cls: "qlist" });
      QUESTS.forEach(function (q) {
        ql.appendChild(el("label", null, [el("span", { "aria-hidden": "true", style: "width:18px;text-align:center;font-weight:700;color:" + (r.quests[q.id] ? "var(--ok)" : "#bbb"), text: r.quests[q.id] ? "✓" : "○" }), q.label, el("span", { cls: "pt", text: "+" + q.pts })]));
      });
      box.appendChild(el("div", { cls: "pcard " + p.cls }, [
        el("div", { cls: "pname", style: "font-size:22px", text: p.name.toUpperCase() }),
        el("div", null, [el("strong", { text: "Side quests" }), ql]),
        el("div", { style: "font-size:14px" }, [el("strong", { text: "Sick Day Pass: " }), r.sick >= 0 ? "used on week " + (r.sick + 1) : "not used"]),
        el("div", { style: "font-size:14px" }, [el("strong", { text: "Double or Nothing: " }), r.don === null ? "not used" : (r.don > 0 ? "won (+3)" : "lost (−3)")]),
        el("div", { style: "font-size:14px" }, [el("strong", { text: "Spot-checks used: " }), r.spot + " / 3"])
      ]));
    });
  }
  function renderLog() {
    var t = $("logTbl"); clear(t);
    var rows = S.films.filter(function (f) { return S.filter === "all" || f.player === S.filter; }).slice().sort(function (a, b) { return (b.date || "").localeCompare(a.date || "") || b.num - a.num; });
    t.appendChild(el("tr", null, [el("th", { text: "Date" }), el("th", { text: "Who" }), el("th", { text: "Movie" }), el("th", { text: "Proof" }), el("th", { text: "Pts" }), el("th", { text: "Entry" })]));
    if (!rows.length) { t.appendChild(el("tr", null, [el("td", { colspan: "6", cls: "muted", text: S.loaded ? "No films logged yet. The first one sets the tone." : "Loading…" })])); return; }
    rows.forEach(function (f) {
      var p = pinfo(f.player) || { name: "?", cls: "" };
      var tags = el("div", { cls: "tags" });
      [["rewatch", "Rewatch"], ["short", "Short"], ["assigned", "Assigned"]].forEach(function (x) { if (f[x[0]]) tags.appendChild(el("span", { cls: "tag", text: x[1] })); });
      if (themeFit(f)) tags.appendChild(el("span", { cls: "tag", style: "color:var(--ok);border-color:var(--ok)", text: "Theme ✓" }));
      if (f.year && f.year < 1980) tags.appendChild(el("span", { cls: "tag", text: "Pre-1980" }));
      if (f.removed) tags.appendChild(el("span", { cls: "pill soon", text: "Deleted on Letterboxd" }));
      if (f.late) tags.appendChild(el("span", { cls: "pill bad", text: "Logged late" }));
      if (f.edited) tags.appendChild(el("span", { cls: "pill bad", text: "Edited after logging" }));
      if (f.copied) tags.appendChild(el("span", { cls: "pill bad", text: "Copied review" }));
      else if (f.failed) tags.appendChild(el("span", { cls: "pill bad", text: "Failed spot-check" }));
      var pp = proofParts(f.note), noteTxt = pp.text;
      var ig = /^https:\/\/(www\.)?instagram\.com\//i.test(f.insta) ? f.insta : (/^(www\.)?instagram\.com\//i.test(f.insta) ? "https://" + f.insta : "");
      var linkKids = [];
      if (ig) linkKids.push(el("a", { href: ig, target: "_blank", rel: "noopener noreferrer", text: "Instagram post" }));
      pp.urls.slice(0, 3).forEach(function (u, i) { linkKids.push(el("a", { href: u, target: "_blank", rel: "noopener noreferrer", text: "Extra " + (i + 1) })); });
      if (f.lb && f.url) linkKids.unshift(el("a", { href: f.url, target: "_blank", rel: "noopener noreferrer", text: "Letterboxd entry" }));
      var links = linkKids.length ? el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, linkKids) : null;
      t.appendChild(el("tr", null, [
        el("td", { text: f.date ? fmtDate(f.date) : "?" }),
        el("td", null, [el("span", { cls: "pill " + p.cls, text: p.name })]),
        el("td", null, [el("strong", { text: f.title }), f.year ? el("span", { cls: "muted", text: " (" + f.year + ")" }) : null, tags]),
        el("td", null, [el("div", { style: "font-size:13px", text: f.proof }), links, noteTxt ? el("div", { cls: "muted", style: "font-size:13px;max-width:280px", text: noteTxt.length > 140 ? noteTxt.slice(0, 140) + "…" : noteTxt }) : null]),
        el("td", { style: "font-weight:700;white-space:nowrap", text: (filmPoints(f) > 0 ? "+" : "") + num(filmPoints(f)) }),
        el("td", null, [el("a", { href: f.url, target: "_blank", rel: "noopener", text: f.lb ? "LB-" + f.num : "#" + f.num }), f.lb ? el("div", { cls: "muted", style: "font-size:11px", text: "Letterboxd" }) : null])
      ]));
    });
  }
  $("filters").addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; S.filter = b.dataset.f; this.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); renderLog(); });


  /* ---------- world map (just for fun, no points) ---------- */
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
  function countryIndex() {
    if (S.ctryIdx && S.ctryIdx.ready) return S.ctryIdx;
    var idx = {}, names = {};
    (S.world ? S.world.countries : []).forEach(function (c) { idx[norm(c.n)] = c.id; names[c.id] = c.n; });
    Object.keys(MICRO).forEach(function (k) { idx[norm(MICRO[k][0])] = k; names[k] = MICRO[k][0]; });
    Object.keys(ALIAS).forEach(function (k) { idx[k] = ALIAS[k]; });
    return (S.ctryIdx = { idx: idx, names: names, ready: !!S.world });
  }
  function codeForName(n) { var ci = countryIndex(); var k = norm(n); return ci.idx[k] || ci.idx[k.replace(/^republic of /, "")] || null; }
  function filmCountries(f) {
    // a "Set a film's country" entry wins; otherwise Wikidata via the film's TMDB id
    var fixes = S.countryFixes || [], fix = null;
    for (var i = fixes.length - 1; i >= 0 && !fix; i--) {
      var x = fixes[i], link = x.film.toLowerCase().replace(/\/+$/, "");
      if (link.indexOf("letterboxd.com/") >= 0) {
        var slug = (link.match(/\/film\/([^\/]+)/) || [])[1];
        if (slug && f.url && String(f.url).toLowerCase().indexOf("/film/" + slug + "/") >= 0) fix = x;
      } else if (filmMatches(f, x.film)) fix = x;
    }
    // One country per film: the first one named in a fix, else the main country from Wikidata
    if (fix && fix.names.length) { var n0 = fix.names[0], c0 = codeForName(n0); return [{ code: c0 || "?" + norm(n0), name: c0 ? countryIndex().names[c0] : n0 }]; }
    var w = f.tmdb && S.ctry ? S.ctry[f.tmdb] : null;
    if (!w) return [];
    // 1st choice: the Country line of the film's Wikipedia infobox; else Wikidata's main country
    var wc = w.wiki ? codeForName(w.wiki) : null;
    if (wc) return [{ code: wc, name: countryIndex().names[wc] || w.wiki }];
    if (!w.countries || !w.countries.length) return [];
    var code = w.primary || w.countries[0].code, hit = w.countries.filter(function (c) { return c.code === code; })[0] || w.countries[0];
    return [{ code: hit.code, name: countryIndex().names[hit.code] || hit.name || hit.code }];
  }
  function mapData() {
    var by = {}, unknown = [], seen = {};
    S.films.forEach(function (f) {
      if (f.removed || f.copied) return;
      var key = f.player + "|" + norm(f.title);
      if (seen[key]) return; seen[key] = true;
      var cs = filmCountries(f);
      if (!cs.length) { unknown.push(f); return; }
      cs.forEach(function (c) {
        var o = by[c.code] || (by[c.code] = { code: c.code, name: c.name, films: {} });
        (o.films[f.player] = o.films[f.player] || []).push(f);
      });
    });
    return { by: by, unknown: unknown };
  }
  function renderMap() {
    var box = $("mapBox"); if (!box) return;
    clear(box);
    if (!S.world) { box.appendChild(el("p", { cls: "muted", text: S.loaded ? "Loading the map…" : "Loading…" })); return; }
    var md = mapData(), by = md.by, p1 = PLAYERS[0], p2 = PLAYERS[1];
    function cnt(k) { return Object.keys(by).filter(function (c) { return (by[c].films[k] || []).length; }).length; }
    var both = Object.keys(by).filter(function (c) { return p1 && p2 && (by[c].films[p1.key] || []).length && (by[c].films[p2.key] || []).length; }).length;
    box.appendChild(el("div", { cls: "map-stats" }, PLAYERS.map(function (p) {
      return el("div", { cls: "stat " + p.cls }, [el("b", { cls: "pname", style: "color:var(--" + p.cls + ")", text: String(cnt(p.key)) }), el("span", { text: p.name + "'s countries" })]);
    }).concat([el("div", { cls: "stat" }, [el("b", { text: String(both) }), el("span", { text: "Countries you share" })]),
      el("div", { cls: "stat" }, [el("b", { text: String(Object.keys(by).length) }), el("span", { text: "Countries in total" })])])));

    var W = S.world.w, H = S.world.h, sc = W / 360;
    function countOf(o, k) { return k && o.films[k] ? o.films[k].length : 0; }
    function rad(n) { return 6 + 2 * (Math.min(n, 5) - 1); }
    var pos = {}; S.world.countries.forEach(function (c) { if (c.c) pos[c.id] = c.c; });
    Object.keys(MICRO).forEach(function (k) { pos[k] = [(MICRO[k][1] + 180) * sc, (84 - MICRO[k][2]) * sc]; });
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="World map with a dot for each country your films come from">';
    S.world.countries.forEach(function (c) {
      svg += '<path data-id="' + c.id + '" d="' + c.d + '" class="none' + (by[c.id] ? " has" : "") + (S.mapSel === c.id ? " sel" : "") + '"></path>';
    });
    // one dot per player per country; side by side when you've both been there; bigger = more films
    Object.keys(by).forEach(function (code) {
      var o = by[code], at = pos[code]; if (!at) return;
      var a = countOf(o, p1 && p1.key), b = countOf(o, p2 && p2.key), sel = S.mapSel === code ? " sel" : "";
      function dot(x, n, cls) { return '<circle data-id="' + code + '" cx="' + x.toFixed(1) + '" cy="' + at[1].toFixed(1) + '" r="' + rad(n).toFixed(1) + '" class="dot' + sel + '" style="fill:var(--' + cls + ')"></circle>'; }
      if (a && b) svg += dot(at[0] - rad(a) * 0.85, a, "p1") + dot(at[0] + rad(b) * 0.85, b, "p2");
      else if (a) svg += dot(at[0], a, "p1");
      else if (b) svg += dot(at[0], b, "p2");
    });
    svg += "</svg>";
    var wrap = el("div", { cls: "map-wrap" }); wrap.innerHTML = svg;
    var names = countryIndex().names;
    wrap.querySelectorAll("[data-id]").forEach(function (n) {
      var id = n.getAttribute("data-id"), o = by[id], t = document.createElementNS("http://www.w3.org/2000/svg", "title");
      var parts = o ? PLAYERS.filter(function (p) { return (o.films[p.key] || []).length; }).map(function (p) { return p.name + " " + o.films[p.key].length; }) : [];
      t.textContent = (names[id] || id) + (parts.length ? ": " + parts.join(", ") : ""); n.appendChild(t);
    });
    wrap.addEventListener("click", function (e) {
      var n = e.target.closest("[data-id]"); if (!n || !by[n.getAttribute("data-id")]) return;
      S.mapSel = S.mapSel === n.getAttribute("data-id") ? null : n.getAttribute("data-id"); renderMap();
    });
    box.appendChild(wrap);
    box.appendChild(el("div", { cls: "map-legend" }, PLAYERS.map(function (p) { return el("span", null, [el("i", { style: "background:var(--" + p.cls + ");border-radius:50%" }), p.name]); })
      .concat([el("span", { text: "Two dots = you've both been there · bigger dot = more films · tap a dot" })])));

    var detail = el("div", { cls: "map-detail" });
    var sel = S.mapSel && by[S.mapSel];
    if (sel) {
      detail.appendChild(el("div", { cls: "card" }, [el("strong", { text: sel.name })].concat(PLAYERS.map(function (p) {
        var fs = sel.films[p.key] || [];
        return el("div", { style: "margin-top:6px" }, [el("span", { cls: "pill " + p.cls, text: p.name }), " ",
          fs.length ? fs.map(function (f) { return f.title + (f.year ? " (" + f.year + ")" : ""); }).join(" · ") : el("span", { cls: "muted", text: "nothing yet" })]);
      }))));
    }
    box.appendChild(detail);

    var codes = Object.keys(by).sort(function (a, b) {
      var na = 0, nb = 0; for (var k in by[a].films) na += by[a].films[k].length; for (k in by[b].films) nb += by[b].films[k].length;
      return nb - na || by[a].name.localeCompare(by[b].name);
    });
    if (codes.length) {
      box.appendChild(el("h3", { text: "Countries so far" }));
      box.appendChild(el("table", { cls: "tbl ctry-list" }, [el("thead", null, [el("tr", null, [el("th", { text: "Country" })].concat(PLAYERS.map(function (p) { return el("th", { text: p.name }); })))]),
        el("tbody", null, codes.map(function (c) {
          return el("tr", null, [el("td", null, [el("a", { href: "#map", onclick: function (e) { e.preventDefault(); S.mapSel = c; renderMap(); $("mapBox").scrollIntoView({ behavior: "smooth" }); }, text: by[c].name })])].concat(PLAYERS.map(function (p) {
            var fs = by[c].films[p.key] || [];
            return el("td", { text: fs.length ? fs.map(function (f) { return f.title; }).join(", ") : "–", cls: fs.length ? null : "muted" });
          })));
        }))]));
    } else {
      box.appendChild(el("p", { cls: "muted", style: "margin-top:12px", text: "No countries yet. They appear within about an hour of logging a film on Letterboxd." }));
    }
    if (md.unknown.length) {
      box.appendChild(el("h3", { text: "Country unknown" }));
      box.appendChild(el("p", { cls: "muted", style: "font-size:13px;margin-top:0", text: "Wikidata doesn't know these yet, or the film was just logged. Use “Set a film's country” to add them." }));
      box.appendChild(el("ul", null, md.unknown.map(function (f) {
        return el("li", null, [el("span", { cls: "pill " + (pinfo(f.player) || {}).cls, text: (pinfo(f.player) || {}).name || "" }), " " + f.title + (f.year ? " (" + f.year + ")" : "")]);
      })));
    }
  }


  function renderBanner() {
    var b = $("celebBanner"); if (!b) return;
    b.style.display = todayStr() > END ? "" : "none";
    if (S.loaded && !S.celebChecked) {  // the first time data is in, for the tab already open
      S.celebChecked = true;
      var h = (location.hash || "#tracker").slice(1);
      if (window.__celebrate) window.__celebrate(h === "celebrate" ? "celebrate" : (h === "tracker" || !h ? "tracker" : h));
    }
  }
  /* ---------- the celebration: fireworks and the month in numbers ---------- */
  function fireworks(seconds) {
    try { if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; } catch (e) {}
    var old = document.getElementById("fw"); if (old) old.remove();
    var cv = document.createElement("canvas"); cv.id = "fw";
    cv.setAttribute("aria-hidden", "true");
    cv.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:999";
    document.body.appendChild(cv);
    var ctx = cv.getContext("2d"), dpr = Math.min(window.devicePixelRatio || 1, 2), W, H;
    function size() { W = window.innerWidth; H = window.innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    size(); window.addEventListener("resize", size);
    var css = getComputedStyle(document.documentElement);
    var COLORS = [css.getPropertyValue("--p1").trim() || "#6A3FB5", css.getPropertyValue("--p2").trim() || "#0F6E6E",
      css.getPropertyValue("--red").trim() || "#B3261E", "#E8B400", "#FF7A59", "#3FA7FF"];
    var rockets = [], sparks = [], t0 = performance.now(), last = t0, nextLaunch = 0, ends = t0 + (seconds || 6) * 1000;
    function launch() {
      rockets.push({ x: W * (0.15 + Math.random() * 0.7), y: H + 10, vx: (Math.random() - 0.5) * 60, vy: -(H * (0.9 + Math.random() * 0.5)),
        ty: H * (0.15 + Math.random() * 0.35), c: COLORS[(Math.random() * COLORS.length) | 0] });
    }
    function burst(r) {
      var n = 70 + (Math.random() * 40 | 0), c2 = COLORS[(Math.random() * COLORS.length) | 0];
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 220;
        sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 0.45 + Math.random() * 0.5, c: i % 3 ? r.c : c2 });
      }
    }
    function frame(now) {
      var dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = "rgba(0,0,0,0.22)"; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";
      if (now < ends && now > nextLaunch) { launch(); if (Math.random() < 0.35) launch(); nextLaunch = now + 260 + Math.random() * 420; }
      for (var i = rockets.length - 1; i >= 0; i--) {
        var r = rockets[i]; r.x += r.vx * dt; r.y += r.vy * dt; r.vy += 380 * dt;
        ctx.fillStyle = r.c; ctx.beginPath(); ctx.arc(r.x, r.y, 2.4, 0, 6.283); ctx.fill();
        if (r.y <= r.ty || r.vy >= 0) { burst(r); rockets.splice(i, 1); }
      }
      for (var j = sparks.length - 1; j >= 0; j--) {
        var p = sparks[j]; p.vx *= 0.985; p.vy = p.vy * 0.985 + 90 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= p.decay * dt;
        if (p.life <= 0) { sparks.splice(j, 1); continue; }
        ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, 1.8 + p.life * 1.4, 0, 6.283); ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (now < ends || rockets.length || sparks.length) requestAnimationFrame(frame);
      else { window.removeEventListener("resize", size); cv.remove(); }
    }
    requestAnimationFrame(frame);
  }
  // Fireworks once per visit when the challenge is over and the Tracker or Celebrate tab opens
  window.__celebrate = function (t) {
    if (todayStr() <= END || (t !== "tracker" && t !== "celebrate")) return;
    var k = "fw-shown-" + t, seen = false;
    try { seen = sessionStorage.getItem(k) === "1"; sessionStorage.setItem(k, "1"); } catch (e) { seen = !!window["__" + k]; window["__" + k] = true; }
    if (!seen) setTimeout(function () { fireworks(t === "celebrate" ? 7 : 5); }, 400);
  };

  function wrapStats(p) {
    var r = calc(p.key);
    var fs = S.films.filter(function (f) { return f.player === p.key && !f.removed && !f.copied && !f.failed && f.date && f.date <= FREE_END; });
    var seen = {}, uniq = fs.filter(function (f) { var k = norm(f.title); if (seen[k]) return false; seen[k] = true; return true; });
    var dated = uniq.filter(function (f) { return f.year > 1880; }).sort(function (a, b) { return a.year - b.year; });
    var decades = {}; dated.forEach(function (f) { decades[Math.floor(f.year / 10) * 10] = true; });
    var byDay = {}; fs.forEach(function (f) { (byDay[f.date] = byDay[f.date] || []).push(f.title); });
    var bestDay = Object.keys(byDay).sort(function (a, b) { return byDay[b].length - byDay[a].length || a.localeCompare(b); })[0];
    var md = mapData(), countries = Object.keys(md.by).filter(function (c) { return (md.by[c].films[p.key] || []).length; })
      .map(function (c) { return md.by[c].name; }).sort();
    return { r: r, films: fs.reduce(function (t, f) { return t + filmValue(f); }, 0), oldest: dated[0], newest: dated[dated.length - 1],
      decades: Object.keys(decades).sort(), bestDay: bestDay, bestDayFilms: bestDay ? byDay[bestDay] : [], countries: countries,
      themeWeeks: r.weeks.filter(function (w) { return w.done; }).length, quests: Object.keys(r.quests).length, list: uniq };
  }
  function renderCelebrate() {
    var box = $("celebrateBox"); if (!box) return;
    clear(box);
    if (!S.loaded) { box.appendChild(el("p", { cls: "muted", text: "Loading…" })); return; }
    var over = todayStr() > END;
    var st = PLAYERS.map(function (p) { return { p: p, s: wrapStats(p) }; });
    var a = st[0], b = st[1];
    var head = el("div", { cls: "card celeb-hero" });
    head.appendChild(el("div", { cls: "celeb-kicker", text: over ? "December 2026 · challenge complete" : "December 2026 · still in progress" }));
    var sumFilms = st.reduce(function (t, x) { return t + x.s.films; }, 0);
    head.appendChild(el("div", { cls: "celeb-big", text: num(sumFilms) + " films" }));
    head.appendChild(el("p", { style: "margin:4px 0 0;font-size:16px", text: over
      ? "Two cinephiles, one month, a real comeback. Here's to a December of good films, honest reviews and a lot of late nights."
      : "The wrap-up fills in as you go. Fireworks start once the last week ends on 28 Dec." }));
    if (a && b) {
      head.appendChild(el("p", { cls: "celeb-winner", text: over
        ? "👏 Here's to both of you: " + a.p.name + " and " + b.p.name + " made the comeback."
        : "👏 " + a.p.name + " and " + b.p.name + ", keep going." }));
      var both = a.s.list.filter(function (f) { return b.s.list.some(function (g) { return filmMatches(g, f.title); }); }).map(function (f) { return f.title; });
      var allC = {}; st.forEach(function (x) { x.s.countries.forEach(function (c) { allC[c] = true; }); });
      var pot = st.reduce(function (t, x) { return t + x.s.r.owes; }, 0);
      head.appendChild(el("div", { cls: "celeb-row" }, [
        el("div", null, [el("b", { text: String(Object.keys(allC).length) }), el("span", { text: "countries between you" })]),
        el("div", null, [el("b", { text: String(both.length) }), el("span", { text: "films you both watched" })]),
        el("div", null, [el("b", { text: rupees(pot) }), el("span", { text: "in the pot" })])]));
      if (both.length) head.appendChild(el("p", { cls: "muted", style: "margin:8px 0 0;font-size:13px", text: "Both of you: " + both.join(" · ") }));
    }
    head.appendChild(el("button", { cls: "btn", type: "button", style: "margin-top:14px", text: "🎆 Fireworks again", onclick: function () { fireworks(6); } }));
    box.appendChild(head);
    var grid = el("div", { cls: "score", style: "margin-top:16px" });
    st.forEach(function (x) {
      var s = x.s, p = x.p;
      function line(k, v) { return el("div", { cls: "celeb-line" }, [el("span", { cls: "muted", text: k }), el("strong", { text: v })]); }
      grid.appendChild(el("article", { cls: "card pcard " + p.cls }, [
        el("h3", { cls: "pname", style: "margin:0 0 4px;color:var(--" + p.cls + ")", text: p.name }),
        el("p", { style: "margin:0 0 10px;font-size:15px", text: "👏 " + num(s.films) + " films" + (s.countries.length ? ", " + s.countries.length + " countries" : "") +
          (s.oldest ? ", all the way back to " + s.oldest.title + " (" + s.oldest.year + ")" : "") + ". Brilliant December." }),
        line("Films in December", num(s.films)),
        line("Final score", num(s.r.total) + " pts"),
        line("Countries", s.countries.length ? s.countries.length + " · " + s.countries.join(", ") : "–"),
        line("Oldest film", s.oldest ? s.oldest.title + " (" + s.oldest.year + ")" : "–"),
        line("Newest film", s.newest ? s.newest.title + " (" + s.newest.year + ")" : "–"),
        line("Decades covered", s.decades.length ? s.decades.map(function (d) { return "'" + String(d).slice(2) + "s"; }).join(" ") : "–"),
        line("Biggest day", s.bestDay ? fmtDate(s.bestDay) + " · " + s.bestDayFilms.length + " film" + (s.bestDayFilms.length > 1 ? "s" : "") : "–"),
        line("Picks watched", s.r.picks.watched + " of " + s.r.picks.total),
        line("Theme weeks completed", s.themeWeeks + " of " + WEEKS.length),
        line("Side quests", String(s.quests)),
        el("details", { cls: "bd" }, [el("summary", { text: "Every film" }),
          el("ol", { style: "margin:6px 0 0;padding-left:20px;font-size:14px" }, s.list.slice().sort(function (m, n) { return (m.date || "").localeCompare(n.date || ""); })
            .map(function (f) { return el("li", { text: f.title + (f.year ? " (" + f.year + ")" : "") + " · " + fmtDate(f.date) }); }))])
      ]));
    });
    box.appendChild(grid);
  }

  /* ---------- loading ---------- */
  var CACHE = "movie-challenge-cache-v1";
  function load(force) {
    S.error = ""; $("refresh").disabled = true;
    var all = [];
    function page(n) {
      return fetch("https://api.github.com/repos/" + REPO + "/issues?state=open&per_page=100&page=" + n, { headers: { Accept: "application/vnd.github+json" } })
        .then(function (r) {
          if (r.status === 403 || r.status === 429) throw new Error("rate");
          if (r.status === 404) throw new Error("notfound");
          if (!r.ok) throw new Error("http");
          return r.json();
        })
        .then(function (list) { all = all.concat(list); if (list.length === 100 && n < 5) return page(n + 1); });
    }
    if (!S.commentsAt || force || Date.now() - S.commentsAt > 15 * 60 * 1000) {
      S.commentsAt = Date.now();
      fetch("https://api.github.com/repos/" + REPO + "/issues/comments?per_page=100&sort=created&direction=desc", { headers: { Accept: "application/vnd.github+json" } })
        .then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
        .then(function (list) { S.comments = list; renderNotes(); })
        .catch(function () { S.commentsAt = 0; });
    }
    var lockedP = fetch("locked/locks.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    var lbP = fetch("data/letterboxd.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    // film info from Wikidata: countries for the map, and other titles a film goes by (for matching)
    var ctryP = fetch("data/countries.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (c) { S.ctry = c || {}; });
    if (!S.world) fetch("assets/world.json").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (w) { S.world = w; S.ctryIdx = null; renderMap(); renderCelebrate(); });
    Promise.all([page(1), lockedP, lbP, ctryP]).then(function (res) {
      S.locks = res[1]; S.lb = res[2];
      classify(all); S.loaded = true; S.updated = new Date();
      try { localStorage.setItem(CACHE, JSON.stringify(all)); } catch (e) {}
    }).catch(function (e) {
      S.loaded = true;
      S.error = e.message === "rate" ? "GitHub is limiting requests from this network for a bit. Showing the last saved scores; try Refresh in a few minutes."
        : e.message === "notfound" ? "Can't find the repo " + REPO + ". It must be public, and the name in config.js must match."
        : "Couldn't reach GitHub. Showing the last saved scores.";
      return Promise.all([lockedP, lbP, ctryP]).then(function (r2) {
        S.locks = r2[0]; S.lb = r2[1];
        try { var c = JSON.parse(localStorage.getItem(CACHE) || "null"); classify(c || []); } catch (x) {}
      });
    }).then(function () { $("refresh").disabled = false; render(); });
  }
  $("refresh").addEventListener("click", function () { load(true); });
  render(); load();
  setInterval(function () { if (!document.hidden) load(); }, 3 * 60 * 1000);
})();
