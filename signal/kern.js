// Bayazit Signal-Kompass – Rechenkern (ohne Seite, auch mit Node testbar)
// Inhalt: SK-Struktur (nach gz-core.js / Wellen Indikator), Signal-Ring, Papier-Depot, Rechner.
// Hier wird nichts gehandelt: Der Kern rechnet nur mit öffentlichen Marktdaten und Spielgeld.
"use strict";
const KERN = (() => {
  const clamp = (v, a = -1, b = 1) => Math.max(a, Math.min(b, v));
  const sgn = v => (v > 0 ? 1 : v < 0 ? -1 : 0);

  // ---------- Hilfen ----------
  function ema(a, n) { const out = []; const k = 2 / (n + 1); let e = null;
    for (let i = 0; i < a.length; i++) { e = e == null ? a[i] : a[i] * k + e * (1 - k); out.push(e); } return out; }
  function rsi(c, n = 14) { if (c.length < n + 2) return null; let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; d > 0 ? g += d : l -= d; } g /= n; l /= n;
    for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(0, d)) / n; l = (l * (n - 1) + Math.max(0, -d)) / n; }
    return l === 0 ? 100 : 100 - 100 / (1 + g / l); }

  // ---------- SK-System ----------
  // Short: 0 = höheres Hoch, A = Tief danach, B = tieferes Hoch (mind. 50 % von 0→A). Long = gespiegelt.
  // Bruch von A (Schlusskurs) = Startsignal. Ziel: B + 161,8 % bzw. 200 % der Strecke 0→A (wie im Wellen Indikator).
  const F_EIN = [0.5, 0.559, 0.618, 0.667], F_SL = [0.559, 0.618, 0.667, 0.786], EXT1 = 1.618, EXT2 = 2;
  function pivots(k, L) { const ph = [], pl = [], n = k.length;
    for (let i = L; i < n - L; i++) { let H = true, Lo = true;
      for (let j = i - L; j <= i + L && (H || Lo); j++) { if (j === i) continue;
        if (j < i) { if (k[j].h >= k[i].h) H = false; if (k[j].l <= k[i].l) Lo = false; }
        else { if (k[j].h > k[i].h) H = false; if (k[j].l < k[i].l) Lo = false; } }
      if (H) ph.push({ i, p: k[i].h }); if (Lo) pl.push({ i, p: k[i].l }); }
    return { ph, pl }; }
  // offen = true: die letzte Kerze läuft noch. Sie zählt für Hoch/Tief, aber nicht als Schlusskurs und nicht zur Bestätigung von Wendepunkten.
  const wende = (k, L, offen) => pivots(offen ? k.slice(0, -1) : k, L);
  const mir = k => k.map(x => ({ t: x.t, o: -x.o, h: -x.l, l: -x.h, c: -x.c }));
  function simDown(k, h0, A, B, offen) { const n = k.length, zu = j => !offen || j < n - 1; const z = { i: h0.i, p: h0.p };
    let a = { ...A }, b = { i: B.i, p: B.p }, phase = 1, brk = -1, c = null, goal = false;
    for (let j = B.i + 1; j < n; j++) { const x = k[j]; if (x.h > z.p) return null;      // über Punkt 0 = ungültig
      if (phase === 1) { if (x.h > b.p) b = { i: j, p: x.h }; if (zu(j) && x.c < a.p) { phase = 2; brk = j; c = { i: j, p: x.l }; } }
      else { if (x.h > b.p) { a = { ...c }; b = { i: j, p: x.h }; phase = 1; goal = false; c = null; brk = -1;   // B durchbrochen: neue Struktur, A = bisheriges C
          if (zu(j) && x.c < a.p) { phase = 2; brk = j; c = { i: j, p: x.l }; } continue; }
        if (x.l < c.p) c = { i: j, p: x.l };
        if (!goal && x.l <= b.p - EXT1 * (z.p - a.p)) goal = true; } }
    return { z, a, b, c, phase, goal, brk, key: Math.max(b.i, brk, c ? c.i : -1) }; }
  function skDown(k, pv, offen) { let best = null; const highs = pv.ph.slice(-12);
    for (let hI = 0; hI < highs.length; hI++) { const h0 = highs[hI];
      const prev = pv.ph.filter(p => p.i < h0.i).pop(); if (prev && prev.p >= h0.p) continue;   // 0 muss ein höheres Hoch sein
      for (const p of pv.ph) { if (p.i <= h0.i) continue; if (p.p >= h0.p) break;
        let A = { i: -1, p: Infinity }; for (let j = h0.i + 1; j < p.i; j++) if (k[j].l < A.p) A = { i: j, p: k[j].l };
        if (A.i < 0) continue;
        if (p.p >= A.p + 0.5 * (h0.p - A.p)) { const s = simDown(k, h0, A, p, offen); if (s && (!best || s.key > best.key)) best = s; break; } } }
    return best; }

  // Liefert das aktuelle SK-Setup einer Kerzenreihe (oder null). Preise sind echte Preise.
  function skSetup(k, L, offen) { const n = k.length; if (!k || n < 2 * L + 10) return null;
    const dn = skDown(k, wende(k, L, offen), offen), mk = mir(k), up = skDown(mk, wende(mk, L, offen), offen);
    let s = null, dir = 0; if (dn && (!up || dn.key >= up.key)) { s = dn; dir = -1; } else if (up) { s = up; dir = 1; }
    if (!s) return null;
    const f = v => -dir * v;                       // zurück in echte Preise
    const kk = dir === -1 ? k : mk;                // Rechenraum = Short-Logik
    const P = { z: f(s.z.p), a: f(s.a.p), b: f(s.b.p), c: s.c ? f(s.c.p) : null };
    const mv = s.z.p - s.a.p;                      // Strecke 0→A (im Rechenraum positiv)
    const out = { dir, P, idx: { z: s.z.i, a: s.a.i, b: s.b.i, c: s.c ? s.c.i : null, brk: s.brk },
      tz: k[s.z.i].t, tb: k[s.b.i].t, bPct: (s.b.p - s.a.p) / mv,
      tp1: f(s.b.p - EXT1 * mv), tp2: f(s.b.p - EXT2 * mv), aBrk: s.phase === 2, goal: s.goal, price: k[n - 1].c };
    // Kennung enthält auch C: Macht der Kurs ein neues Extrem, verschieben sich die Einstiege – die Orders müssen dann mitwandern.
    out.id = [dir, out.tz, out.tb, s.goal ? "g" : "b", s.c ? k[s.c.i].t : 0].join("|");
    if (s.phase === 1) { out.status = "warten"; out.text = "Warten – A noch nicht durchbrochen"; return out; }
    // Einstiege: Korrektur von C zurück Richtung B (vor dem Ziel) bzw. Richtung 0 (nach dem Ziel = Gesamtkorrektur)
    const cP = s.c.p, base = s.goal ? s.z.p : s.b.p, rng = base - cP, lv = [];
    for (let i = 0; i < 4; i++) { const ep = cP + F_EIN[i] * rng, sl = cP + F_SL[i] * rng; let t = false, sp = false;
      for (let j = s.c.i + 1; j < n; j++) { if (kk[j].h >= ep) t = true; if (kk[j].h >= sl) sp = true; }
      lv.push({ n: i + 1, f: F_EIN[i], ep: f(ep), sl: f(sl), getestet: t, gestoppt: sp }); }
    let hi = lv.findIndex(x => !x.getestet); const laeuft4 = hi === -1 && !lv[3].gestoppt; if (laeuft4) hi = 3;
    out.lv = lv; out.akt = hi; out.laeuft4 = laeuft4; out.zone = s.goal ? "0→C" : "B→C";
    out.tp = s.goal ? P.c : out.tp1;
    out.r = (kk[n - 1].c - cP) / rng;              // wie weit die Korrektur schon gelaufen ist (0 = bei C, 1 = bei B bzw. 0)
    if (hi === -1) { out.status = "durch"; out.text = "Alle Einstiege getestet – Stopp von E4 erreicht"; }
    else { const e = lv[hi]; out.status = "aktiv"; out.ein = e.ep; out.sl = e.sl;
      const gew = Math.abs(out.tp - e.ep), ver = Math.abs(e.ep - e.sl); out.crv = ver > 0 ? gew / ver : null;
      out.text = (s.goal ? "Ziel erreicht → Gesamtkorrektur 0→C" : "A durchbrochen → Korrektur B→C") + ", Einstieg E" + e.n + (laeuft4 ? " läuft" : " offen"); }
    return out; }

  // ---------- Signal-Ring ----------
  // Jede Gruppe liefert einen Wert von −1 (spricht für Short) bis +1 (spricht für Long) und einen kurzen Satz.
  const pz = (v, d = 1) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(d).replace(".", ",") + " %";
  function gFunding(rate, stunden = 8) { if (rate == null || !isFinite(rate)) return null;
    const apr = rate * (24 / stunden) * 365 * 100, v = -clamp(apr / 40);
    const t = apr > 10 ? "Funding hoch (" + pz(apr, 0) + " aufs Jahr) – Long-Seite ist voll" : apr < -10 ? "Funding negativ (" + pz(apr, 0) + " aufs Jahr) – Short-Seite ist voll" : "Funding neutral (" + pz(apr, 0) + " aufs Jahr)";
    return { v, t, w: apr }; }
  function gOI(oiPct, kursPct) { if (oiPct == null || kursPct == null || !isFinite(oiPct) || !isFinite(kursPct)) return null;
    const m = clamp(Math.abs(oiPct) / 4, 0, 1); let v = 0, t = "Open Interest ruhig (" + pz(oiPct) + ")";
    if (oiPct > 0.5 && kursPct > 0.2) { v = 0.8 * m + 0.2; t = "OI steigt (" + pz(oiPct) + ") und Kurs steigt – neue Longs"; }
    else if (oiPct > 0.5 && kursPct < -0.2) { v = -(0.8 * m + 0.2); t = "OI steigt (" + pz(oiPct) + ") und Kurs fällt – neue Shorts"; }
    else if (oiPct < -0.5 && kursPct > 0.2) { v = 0.3 * m; t = "OI fällt (" + pz(oiPct) + "), Kurs steigt – Shorts steigen aus"; }
    else if (oiPct < -0.5 && kursPct < -0.2) { v = -0.3 * m; t = "OI fällt (" + pz(oiPct) + "), Kurs fällt – Longs steigen aus"; }
    return { v: clamp(v), t, w: oiPct }; }
  function gLiq(longUsd, shortUsd, anzahl) { if (longUsd == null || shortUsd == null) return null;
    const s = longUsd + shortUsd; if (!(s > 0) || !anzahl) return { v: 0, t: "Kaum Liquidationen im Zeitfenster", w: 0 };
    const sicher = clamp(anzahl / 20, 0, 1), a = (shortUsd - longUsd) / s, v = clamp(a) * sicher;
    const t = a < -0.2 ? "Vor allem Longs liquidiert (" + Math.round(longUsd / s * 100) + " %) – Verkaufsdruck" : a > 0.2 ? "Vor allem Shorts liquidiert (" + Math.round(shortUsd / s * 100) + " %) – Kaufdruck" : "Liquidationen ausgeglichen";
    return { v, t, w: a * 100 }; }
  function gBuch(bid, ask, kaeuferPct, weite) { if (!(bid + ask > 0) && kaeuferPct == null) return null;
    const hatB = bid + ask > 0, imb = hatB ? (bid - ask) / (bid + ask) : 0, tk = kaeuferPct == null ? null : clamp((kaeuferPct - 50) / 15);
    const v = hatB && tk != null ? 0.6 * clamp(imb * 1.5) + 0.4 * tk : hatB ? clamp(imb * 1.5) : tk;
    let t = hatB ? (imb > 0.1 ? "Mehr Kaufaufträge nahe am Kurs (" + Math.round((imb + 1) * 50) + " % Käufer)" : imb < -0.1 ? "Mehr Verkaufsaufträge nahe am Kurs (" + Math.round((1 - imb) * 50) + " % Verkäufer)" : "Orderbuch ausgeglichen") : "Orderbuch fehlt";
    if (hatB && weite) t += " · Bereich ±" + weite.toFixed(weite < 0.95 ? 2 : 0).replace(".", ",") + " %";
    if (kaeuferPct != null) t += " · Marktkäufe " + Math.round(kaeuferPct) + " %";
    return { v: clamp(v), t, w: imb * 100 }; }
  function gMomentum(k) { if (!k || k.length < 55) return null; const c = k.map(x => x.c), n = c.length;
    const e20 = ema(c, 20)[n - 1], e50 = ema(c, 50)[n - 1], r = rsi(c.slice(-120)), ret = c[n - 1] / c[n - 5] - 1;
    const tr = sgn(e20 - e50) * clamp(Math.abs(e20 / e50 - 1) / 0.005, 0, 1);
    const v = 0.4 * tr + 0.3 * clamp(((r == null ? 50 : r) - 50) / 25) + 0.3 * clamp(ret / 0.01);
    const t = (e20 > e50 ? "Trend aufwärts" : "Trend abwärts") + " (EMA 20 " + (e20 > e50 ? "über" : "unter") + " EMA 50) · RSI " + Math.round(r == null ? 50 : r);
    return { v: clamp(v), t, w: r }; }
  // Höherer Zeitrahmen: Trend auf 4 Stunden und auf Tagesbasis (EMA 20 gegen EMA 50, Kurs gegen EMA 50)
  function gHTF(k4, k1) { const tr = k => { if (!k || k.length < 55) return null; const c = k.map(x => x.c), n = c.length, e20 = ema(c, 20)[n - 1], e50 = ema(c, 50)[n - 1];
      return clamp(0.6 * sgn(e20 - e50) * clamp(Math.abs(e20 / e50 - 1) / 0.01, 0, 1) + 0.4 * clamp((c[n - 1] / e50 - 1) / 0.03)); };
    const a = tr(k4), b = tr(k1); if (a == null && b == null) return null; const v = a != null && b != null ? (a + b) / 2 : a != null ? a : b;
    const w = x => x == null ? "–" : x > 0.15 ? "aufwärts" : x < -0.15 ? "abwärts" : "seitwärts";
    return { v, t: "Trend 4 Std. " + w(a) + " · Trend Tag " + w(b), w: v * 100 }; }
  const GRUPPEN = [["funding", "Funding"], ["oi", "Open Interest"], ["liq", "Liquidationen"], ["buch", "Orderbuch"], ["mom", "Momentum"], ["htf", "Höherer Zeitrahmen"]];
  function ring(g, gewichte) { let su = 0, sw = 0, n = 0;
    for (const [id] of GRUPPEN) { const x = g[id]; if (!x) continue; const w = gewichte && gewichte[id] != null ? +gewichte[id] : 1; su += w * x.v; sw += w; n++; }
    if (!sw) return { dir: 0, punkte: 0, einig: 0, n: 0, roh: 0 };
    const roh = su / sw, dir = roh > 0.05 ? 1 : roh < -0.05 ? -1 : 0; let einig = 0;
    for (const [id] of GRUPPEN) { const x = g[id]; if (x && dir && sgn(x.v) === dir && Math.abs(x.v) > 0.05) einig++; }
    return { dir, punkte: Math.round(Math.abs(roh) * 100), einig, n, roh }; }

  // ---------- Weitere Strategien ----------
  // Alle liefern dieselbe Form: {strat, dir, status, ein, sl, tp, crv, id, text, P}. status "aktiv" = Einstieg noch offen.
  const fertig = (o) => { const g = Math.abs(o.tp - o.ein), v = Math.abs(o.ein - o.sl); o.crv = v > 0 ? g / v : null; return o; };
  const schnittSpanne = (k, n = 20) => { let s = 0; const a = k.slice(-n); a.forEach(x => s += x.h - x.l); return s / a.length; };
  // Goldene Zone: letzte Bewegung zwischen zwei Wendepunkten, Einstieg beim Rücklauf auf 61,8 %, Stopp hinter dem Start, Ziel am Ende der Bewegung
  function stGZ(k, L, offen) { const n = k.length; if (n < 2 * L + 20) return null; const pv = wende(k, L, offen), H = pv.ph[pv.ph.length - 1], T = pv.pl[pv.pl.length - 1]; if (!H || !T) return null;
    const auf = H.i > T.i, hoch = H.p, tief = T.p, sp = hoch - tief; if (!(sp > 2 * schnittSpanne(k))) return null;
    let mx = -Infinity, mn = Infinity; for (let j = Math.max(H.i, T.i) + 1; j < n; j++) { if (k[j].h > mx) mx = k[j].h; if (k[j].l < mn) mn = k[j].l; }
    if (mx > hoch || mn < tief) return null;                                   // neues Extrem oder Start gebrochen = ungültig
    const dir = auf ? 1 : -1, z1 = auf ? hoch - 0.618 * sp : tief + 0.618 * sp, z2 = auf ? hoch - 0.786 * sp : tief + 0.786 * sp, da = auf ? mn <= z1 : mx >= z1;
    return fertig({ strat: "gz", dir, ein: z1, sl: auf ? tief : hoch, tp: auf ? hoch : tief, status: da ? "laeuft" : "aktiv", id: ["gz", dir, k[T.i].t, k[H.i].t].join("|"),
      text: (auf ? "Aufwärtsbewegung" : "Abwärtsbewegung") + " – " + (da ? "Kurs ist schon in der Zone" : "warten auf Rücklauf in die Zone"), P: { hoch, tief, z1, z2 }, idx: { h: H.i, t: T.i } }); }
  // Liquiditäts-Sweep (als Long gerechnet): Eine geschlossene Kerze taucht unter ein altes Wendetief und schließt wieder darüber
  function sweepLong(k, L, offen) { const n = k.length, E = offen ? n - 1 : n, pv = wende(k, L, offen);   // E = Zahl der geschlossenen Kerzen
    for (let j = E - 1; j >= E - 3 && j > 0; j--) { const x = k[j]; let tr = null;
      for (let q = pv.pl.length - 1; q >= 0; q--) { const p = pv.pl[q]; if (p.i >= j - 1) continue; if (p.i < j - 80) break; if (!(x.l < p.p && x.c > p.p)) continue;
        let frisch = true; for (let m = p.i + 1; m < j; m++) if (k[m].l < p.p) { frisch = false; break; } if (frisch) { tr = p; break; } }
      if (!tr) continue; const ein = x.c, sl = x.l; let tp = Infinity;
      pv.ph.forEach(p => { if (p.i < j && p.i >= j - 80 && p.p > ein && p.p < tp) tp = p.p; });
      if (!isFinite(tp)) { tp = -Infinity; for (let m = Math.max(0, j - 40); m < j; m++) if (k[m].h > tp) tp = k[m].h; } if (!(tp > ein) || !(ein > sl)) continue;
      let ok = true; for (let m = j + 1; m < n; m++) if (k[m].l <= sl || k[m].h >= tp) ok = false; if (!ok) continue;
      return { j, t: x.t, ein, sl, tp, level: tr.p, li: tr.i }; }
    return null; }
  function stSweep(k, L, offen) { if (k.length < 2 * L + 30) return null; const a = sweepLong(k, L, offen), mk = mir(k), b = sweepLong(mk, L, offen); let r = null, dir = 0;
    if (a && (!b || a.j >= b.j)) { r = a; dir = 1; } else if (b) { r = { j: b.j, t: b.t, ein: -b.ein, sl: -b.sl, tp: -b.tp, level: -b.level, li: b.li }; dir = -1; } if (!r) return null;
    return fertig({ strat: "sw", dir, ein: r.ein, sl: r.sl, tp: r.tp, status: "aktiv", id: ["sw", dir, r.t].join("|"),
      text: (dir === 1 ? "Altes Tief abgeholt und zurückgekommen" : "Altes Hoch abgeholt und zurückgekommen"), P: { level: r.level }, idx: { s: r.j, l: r.li } }); }
  // Volumenprofil: Kurs kommt von außen in den Wertbereich zurück → Ziel ist die Stufe mit dem meisten Volumen (POC)
  function stVP(k, offen) { const n = k.length, E = offen ? n - 1 : n; if (n < 140) return null; const v = volProfil(k.slice(E - 124, E - 3), 40); if (!v) return null;
    const P = { poc: v.pocPreis, vaLo: v.vaLo, vaHi: v.vaHi }, c = k[n - 1].c;
    for (let j = E - 1; j >= E - 3; j--) { const x = k[j], p = k[j - 1]; let dir = 0;
      if (p.c < v.vaLo && x.c > v.vaLo && x.c < v.pocPreis) dir = 1; else if (p.c > v.vaHi && x.c < v.vaHi && x.c > v.pocPreis) dir = -1; if (!dir) continue;
      let sl = dir === 1 ? Infinity : -Infinity; for (let m = j - 5; m <= j; m++) sl = dir === 1 ? Math.min(sl, k[m].l) : Math.max(sl, k[m].h);
      let ok = true; for (let m = j + 1; m < n; m++) if (dir === 1 ? (k[m].l <= sl || k[m].h >= v.pocPreis) : (k[m].h >= sl || k[m].l <= v.pocPreis)) ok = false; if (!ok) continue;
      return fertig({ strat: "vp", dir, ein: x.c, sl, tp: v.pocPreis, status: "aktiv", id: ["vp", dir, x.t].join("|"), text: "Kurs ist von " + (dir === 1 ? "unten" : "oben") + " in den Wertbereich zurückgekommen – Ziel POC", P, idx: { s: j } }); }
    return { strat: "vp", dir: 0, status: "keins", id: "vp|0", P, text: c > v.vaHi ? "Kurs liegt über dem Wertbereich – warten auf Rückkehr" : c < v.vaLo ? "Kurs liegt unter dem Wertbereich – warten auf Rückkehr" : "Kurs liegt im Wertbereich – kein Setup" }; }

  // ---------- Gebühren und Planung ----------
  // Chance/Risiko nach Gebühren: Gebühr fällt beim Einstieg und beim Ausstieg an (feePct = Prozent je Seite)
  function netto(ein, sl, tp, feePct) { const f = (feePct || 0) / 100, v = Math.abs(ein - sl) + f * (ein + sl), g = tp == null ? null : Math.abs(tp - ein) - f * (ein + tp);
    return { crv: g == null || !(v > 0) ? null : g / v, verlust: v, gewinn: g, gebuehrAnteil: v > 0 ? f * (ein + sl) / v : 0 }; }
  // Welche Orders will eine Strategie gerade im Markt haben? SK: aktueller und nächster Einstieg (E1 stoppt genau dort, wo E2 einsteigt).
  // sk2 = Vergleichsregel: gleiche Einstiege, Stopp immer auf 78,6 %.
  function plan(st, s, feePct) { if (!s || !s.dir || s.status !== "aktiv") return []; const mach = (ein, sl, tp, key, kurz, n) => ({ dir: s.dir, ein, sl, tp, key, kurz, n, crv: netto(ein, sl, tp, feePct).crv });
    if (st !== "sk" && st !== "sk2") return [mach(s.ein, s.sl, s.tp, s.id, "", 0)];
    if (s.laeuft4) return []; const out = [];
    for (let i = s.akt; i < 4 && out.length < (st === "sk2" ? 4 : 2); i++) { const e = s.lv[i]; if (e.getestet) continue; out.push(mach(e.ep, st === "sk2" ? s.lv[3].sl : e.sl, s.tp, s.id + "|E" + e.n, "E" + e.n, e.n)); }
    return out; }
  // Kurs zu einem früheren Zeitpunkt, innerhalb der Kerze zwischen Eröffnung und Schluss geschätzt
  function kursVor(k, t, ms) { if (!k || !k.length || t < k[0].t) return null; for (let i = k.length - 1; i >= 0; i--) if (k[i].t <= t) return k[i].o + (k[i].c - k[i].o) * clamp((t - k[i].t) / ms, 0, 1); return null; }

  // ---------- Rechner ----------
  // Näherung für isolierte Margin: Liquidation, wenn der Verlust die Margin (abzüglich Erhaltungs-Margin) aufzehrt.
  function rechner(e) { const ein = +e.ein, stop = +e.stop, ziel = +e.ziel || null, konto = +e.konto, hebel = Math.max(1, +e.hebel || 1), mmr = e.mmr == null ? 0.005 : +e.mmr, fee = e.fee == null ? 0.0005 : +e.fee;
    if (!(ein > 0) || !(stop > 0) || ein === stop || !(konto > 0)) return null;
    const dir = stop < ein ? 1 : -1, dist = Math.abs(ein - stop), risiko = konto * (+e.risikoPct || 0) / 100, stueck = risiko / dist, wert = stueck * ein, margin = wert / hebel;
    const liq = dir === 1 ? ein * (1 - 1 / hebel + mmr) : ein * (1 + 1 / hebel - mmr);
    const stopVorLiq = dir === 1 ? stop > liq : stop < liq, maxHebel = 1 / (dist / ein + mmr);
    const gewinn = ziel && sgn(ziel - ein) === dir ? stueck * Math.abs(ziel - ein) : null, gebuehr = wert * fee * 2;
    return { dir, dist, distPct: dist / ein * 100, risiko, stueck, wert, margin, liq, stopVorLiq, maxHebel, gewinn, crv: gewinn != null ? gewinn / risiko : null, gebuehr, marginZuHoch: margin > konto }; }

  // ---------- Papier-Depot ----------
  // d = {start, bar (freies Geld inkl. Margin offener Positionen), pos:[], orders:[], trades:[], log:[]}
  function neuesDepot(start) { return { start: +start, trades: [], pos: [], orders: [], nr: 1 }; }
  const realisiert = d => d.trades.reduce((s, t) => s + t.pnl, 0);
  const stand = d => d.start + realisiert(d);
  function offenPnl(p, kurs) { return p.dir * (kurs - p.ein) * p.stueck; }
  function order(d, o, cfg) { // o = {coin, dir, ein, sl, tp, id, grund, zeit, markt?}
    const kap = stand(d), dist = Math.abs(o.ein - o.sl); if (!(dist > 0) || !(kap > 0)) return null;
    const jeStk = netto(o.ein, o.sl, null, cfg.fee).verlust;      // Verlust je Stück am Stopp, mit Gebühren
    let stueck = kap * (cfg.risikoPct / 100) / jeStk; const hebel = Math.max(1, +cfg.hebel || 1);
    const frei = kap - d.pos.reduce((s, p) => s + p.margin, 0) - d.orders.reduce((s, p) => s + p.margin, 0);
    const deckel = cfg.marginAnteil > 0 ? Math.min(frei, kap * cfg.marginAnteil) : frei;   // kein Trade darf das ganze Konto belegen
    let margin = stueck * o.ein / hebel; if (margin > deckel) { if (!(deckel > kap * 0.001)) return null; stueck *= deckel / margin; margin = deckel; }
    const x = { nr: d.nr++, coin: o.coin, dir: o.dir, ein: o.ein, sl: o.sl, tp: o.tp, id: o.id || "", grund: o.grund || "", stueck, hebel, margin, risiko: stueck * jeStk, zeit: o.zeit, punkte: o.punkte || 0, hand: !!o.hand, tf: o.tf || "", strat: o.strat || (o.hand ? "hand" : "sk") };
    if (o.markt) { x.tEin = o.zeit; d.pos.push(x); } else d.orders.push(x); return x; }
  function schliessen(d, p, kurs, zeit, art, cfg) { const fee = (cfg.fee || 0) / 100, gebuehr = (p.ein + kurs) * p.stueck * fee, pnl = p.dir * (kurs - p.ein) * p.stueck - gebuehr;
    d.pos = d.pos.filter(x => x !== p);
    const t = { nr: p.nr, coin: p.coin, dir: p.dir, ein: p.ein, aus: kurs, sl: p.sl, tp: p.tp, stueck: p.stueck, hebel: p.hebel, pnl, gebuehr, art, tEin: p.tEin, tAus: zeit, grund: p.grund, punkte: p.punkte, hand: p.hand, strat: p.strat || (p.hand ? "hand" : "sk"), id: p.id, r: p.risiko > 0 ? pnl / p.risiko : 0, r0: p.risiko > 0 ? (pnl + gebuehr) / p.risiko : 0 };
    d.trades.push(t); return t; }
  // Eine Kerze (oder ein einzelner Kurs: o = h = l = Kurs) gegen Orders und Positionen eines Coins prüfen. Im Zweifel gilt der schlechtere Fall:
  // Stopp vor Ziel, in der Einstiegskerze zählt nur der Stopp, und springt der Kurs über den Stopp, gilt der schlechtere Kurs.
  function pruefe(d, coin, kz, cfg) { const ev = [], neu = new Set(), punkt = kz.h === kz.l;
    for (const o of d.orders.filter(x => x.coin === coin)) { if (kz.t < o.zeit) continue; const trifft = o.dir === 1 ? kz.l <= o.ein : kz.h >= o.ein;
      if (trifft) { d.orders = d.orders.filter(x => x !== o); o.tEin = kz.t; d.pos.push(o); neu.add(o); ev.push({ typ: "ein", p: o, zeit: kz.t }); } }
    for (const p of d.pos.filter(x => x.coin === coin)) { if (kz.t < p.tEin) continue;
      const stopp = p.dir === 1 ? kz.l <= p.sl : kz.h >= p.sl, ziel = !neu.has(p) && p.tp != null && (p.dir === 1 ? kz.h >= p.tp : kz.l <= p.tp);
      if (stopp) { const auf = kz.o != null && (punkt || !neu.has(p)) ? kz.o : p.sl; ev.push({ typ: "stopp", zeit: kz.t, t: schliessen(d, p, p.dir === 1 ? Math.min(p.sl, auf) : Math.max(p.sl, auf), kz.t, "Stopp", cfg) }); }
      else if (ziel) ev.push({ typ: "ziel", zeit: kz.t, t: schliessen(d, p, p.tp, kz.t, "Ziel", cfg) }); }
    return ev; }
  function statistik(d, kurse) { const t = d.trades, gew = t.filter(x => x.pnl > 0), ver = t.filter(x => x.pnl <= 0), real = realisiert(d);
    const offen = d.pos.reduce((s, p) => s + (kurse && kurse[p.coin] ? offenPnl(p, kurse[p.coin]) : 0), 0);
    const nachStrat = {}; t.forEach(x => { const q = nachStrat[x.strat || (x.hand ? "hand" : "sk")] = nachStrat[x.strat || (x.hand ? "hand" : "sk")] || { n: 0, gew: 0, pnl: 0, g: 0, v: 0, r: 0 }; q.n++; q.pnl += x.pnl; q.r += x.r || 0; if (x.pnl > 0) { q.gew++; q.g += x.pnl; } else q.v -= x.pnl; });
    const nachCoin = {}, seite = { long: { n: 0, pnl: 0 }, short: { n: 0, pnl: 0 } };
    t.forEach(x => { (nachCoin[x.coin] = nachCoin[x.coin] || { n: 0, pnl: 0 }); nachCoin[x.coin].n++; nachCoin[x.coin].pnl += x.pnl; const s = x.dir === 1 ? seite.long : seite.short; s.n++; s.pnl += x.pnl; });
    let k = d.start, hoch = d.start, dd = 0; const kurve = [{ t: t.length ? t[0].tEin : Date.now(), v: d.start }];
    t.forEach(x => { k += x.pnl; hoch = Math.max(hoch, k); dd = Math.max(dd, hoch > 0 ? (hoch - k) / hoch * 100 : 0); kurve.push({ t: x.tAus, v: k }); });
    const sg = gew.reduce((s, x) => s + x.pnl, 0), sv = -ver.reduce((s, x) => s + x.pnl, 0);
    return { wert: d.start + real + offen, real, offen, n: t.length, gew: gew.length, ver: ver.length, quote: t.length ? gew.length / t.length * 100 : null,
      faktor: sv > 0 ? sg / sv : null, schnittR: t.length ? t.reduce((s, x) => s + x.r, 0) / t.length : null, dd, nachCoin, nachStrat, seite, kurve, mal: d.start > 0 ? (d.start + real + offen) / d.start : 1 }; }

  // ---------- Volumenprofil ----------
  // Volumenprofil: Volumen je Preisstufe, wichtigste Stufe (POC) und Wertbereich mit 70 % des Volumens
  function volProfil(k, B = 32) { if (!k.length) return null; const lo = Math.min(...k.map(x => x.l)), hi = Math.max(...k.map(x => x.h)), sp = hi - lo; if (!(sp > 0)) return null;
    const b = new Array(B).fill(0); k.forEach(x => { const a = Math.max(0, Math.floor((x.l - lo) / sp * B)), e = Math.min(B - 1, Math.floor((x.h - lo) / sp * B)), t = x.v / (e - a + 1); for (let i = a; i <= e; i++) b[i] += t; });
    let poc = 0; b.forEach((v, i) => { if (v > b[poc]) poc = i; }); const ges = b.reduce((s, v) => s + v, 0); let a = poc, e = poc, su = b[poc];
    while (su < ges * 0.7 && (a > 0 || e < B - 1)) { const un = a > 0 ? b[a - 1] : -1, ob = e < B - 1 ? b[e + 1] : -1; if (ob >= un) { e++; su += b[e]; } else { a--; su += b[a]; } }
    const pr = i => lo + (i + 0.5) / B * sp; return { b, lo, hi, B, poc, pocPreis: pr(poc), vaLo: lo + a / B * sp, vaHi: lo + (e + 1) / B * sp, max: b[poc] }; }
  // ---------- Rückrechnung ----------
  // Geht Kerze für Kerze durch die Vergangenheit. Zu jedem Zeitpunkt sieht die Regel nur, was damals schon bekannt war.
  // k = nur geschlossene Kerzen. Ergebnis je Strategie: Trades, Treffer, Summe in R vor und nach Gebühren.
  function rueck(k, L, opt) { const strats = opt.strats || ["sk", "gz", "sw", "vp"], F = opt.fenster || 300, start = Math.min(150, Math.floor(k.length / 3)), out = {}, cfg = { risikoPct: 0.01, hebel: 125, fee: opt.fee }, dep = {}, fertig = {};
    strats.forEach(st => { dep[st] = neuesDepot(1e6); fertig[st] = new Set(); });
    const brauchtSk = strats.some(x => x === "sk" || x === "sk2");
    for (let i = start; i < k.length - 1; i++) { const w = k.slice(Math.max(0, i + 1 - F), i + 1), sk = brauchtSk ? skSetup(w, L) : null;
      for (const st of strats) { const d = dep[st], s = st === "sk" || st === "sk2" ? sk : st === "gz" ? stGZ(w, L) : st === "sw" ? stSweep(w, L) : stVP(w);
        const will = plan(st, s, opt.fee).filter(x => x.crv != null && x.crv >= (opt.crv || 0) && !fertig[st].has(x.key)), keys = new Set(will.map(x => x.key));
        d.orders = d.orders.filter(o => keys.has(o.id));
        for (const x of will) { if (d.orders.some(o => o.id === x.key)) continue; if (st !== "sk" && st !== "sk2" && d.pos.length) continue;
          order(d, { coin: "X", dir: x.dir, ein: x.ein, sl: x.sl, tp: x.tp, id: x.key, zeit: k[i + 1].t, strat: st }, cfg); }
        for (const e of pruefe(d, "X", k[i + 1], cfg)) if (e.typ === "ein") fertig[st].add(e.p.id); } }
    strats.forEach(st => { const t = dep[st].trades; out[st] = { n: t.length, gew: t.filter(x => x.pnl > 0).length, r: t.reduce((a, x) => a + x.r, 0), r0: t.reduce((a, x) => a + x.r0, 0) }; });
    return out; }

  return { rueck, plan, netto, kursVor, gHTF, stGZ, stSweep, stVP, volProfil, clamp, ema, rsi, pivots, skSetup, gFunding, gOI, gLiq, gBuch, gMomentum, GRUPPEN, ring, rechner, neuesDepot, stand, offenPnl, order, schliessen, pruefe, statistik, F_EIN, F_SL };
})();
if (typeof module !== "undefined") module.exports = KERN;
