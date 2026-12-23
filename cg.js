/* Bayazit · gemeinsame Coin-Liste für alle Scanner-Seiten (CoinGecko, Top 250).
   Eine Abfrage reicht für alle Seiten: Die Liste wird auf dem Gerät gespeichert. Ist sie frisch, wird CoinGecko nicht
   noch einmal gefragt; ist CoinGecko gerade gesperrt (Abruf-Limit), kommt der letzte gespeicherte Stand.
   CGC.list(maxAlterMs) → Liste im CoinGecko-Format, dazu .at (Zeitpunkt) und .stale (true = alter Stand).
   CGC.noCoin(kürzel,name,preis,änderung24h) → true bei Stablecoins, Fonds, verpackten Coins und Token-Aktien
   (gleiche Regeln wie in risk.py). */
window.CGC = (function () {
  "use strict";
  var KEY = "bcsCg1", MEM = null, RUN = null;
  var URL_ = "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=1h,24h,7d,30d";
  var F = ["id", "symbol", "name", "image", "current_price", "market_cap", "market_cap_rank", "total_volume", "price_change_percentage_24h",
    "price_change_percentage_1h_in_currency", "price_change_percentage_24h_in_currency", "price_change_percentage_7d_in_currency", "price_change_percentage_30d_in_currency"];
  var SKIP = new Set(("U USDT USDC DAI FDUSD TUSD USDE USDS PYUSD USD1 RLUSD USDD BUSD USDP GUSD FRAX LUSD EURC EURT XAUT PAXG KAU USDG USDF USD0 USDTB BFUSD GHO USYC USDY OUSG USTB BUIDL USDX USDB SUSDE SUSDS SDAI " +
    "WBTC WETH STETH WSTETH WEETH EETH CBBTC CBETH RETH BETH LBTC SOLVBTC JITOSOL MSOL BNSOL JUPSOL EZETH RSETH METH OSETH SFRXETH TBTC BTCB CLBTC WBETH BSC-USD WBNB WSOL WTRX WHYPE JLP").split(" "));
  var NAME = /\b(funds?|treasury|treasuries|t-?bills?|money market|vault|heloc|euro|eur|swiss franc|franc|tokeni[sz]ed|xstocks?|bstocks?|wrapped|bridged|staked|restaked|gold|silver|warrants?|united stables)\b/i;
  var SYM = /^EUR|EUR$|EUTBL|USTBL|CHF|JPY|USD|.BTC$|.ETH$|.SOL$|^FIGR/i;
  function noCoin(sym, name, p, d) {
    if (!sym) return true;
    if (sym === "USDUC") return false;
    return SKIP.has(sym) || SYM.test(sym) || NAME.test(name || "") || (p > 0.97 && p < 1.03 && d != null && Math.abs(d) < 0.3);
  }
  function read() { if (MEM) return MEM; try { MEM = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {} return MEM; }
  function slim(c) {
    var o = {}, s = c.sparkline_in_7d && c.sparkline_in_7d.price || [], st = Math.max(1, Math.ceil(s.length / 40));
    F.forEach(function (k) { if (c[k] != null) o[k] = c[k]; });
    o.sparkline_in_7d = { price: s.filter(function (_, i) { return i % st === 0; }).map(function (v) { return +(+v).toPrecision(4); }) };
    return o;
  }
  function out(o, stale) { var l = o.d.slice(); l.at = o.t; l.stale = !!stale; return l; }
  function fetchList() {
    if (RUN) return RUN;
    var ab = new AbortController(), t = setTimeout(function () { ab.abort(); }, 15000);
    RUN = fetch(URL_, { signal: ab.signal }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) {
        if (!Array.isArray(j) || j.length < 50) throw new Error("leer");
        MEM = { t: Date.now(), d: j.map(slim) };
        try { localStorage.setItem(KEY, JSON.stringify(MEM)); } catch (e) {}
        return MEM;
      });
    var end = function () { clearTimeout(t); RUN = null; };
    RUN.then(end, end);
    return RUN;
  }
  function list(maxAge) {
    var c = read(), age = c ? Date.now() - c.t : Infinity;
    if (c && c.d && age < (maxAge || 0)) return Promise.resolve(out(c, false));
    return fetchList().then(function (o) { return out(o, false); }).catch(function (e) {
      c = read();
      if (c && c.d && c.d.length && Date.now() - c.t < 14 * 864e5) return out(c, true);
      throw e;
    });
  }
  return { list: list, noCoin: noCoin, when: function (t) { return new Date(t).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + " Uhr"; } };
})();

/* Stilles Aktualisieren: BayAuto(fn, Minuten) ruft fn auf, solange die Seite sichtbar ist und kein Fenster offen ist. */
window.BayAuto = function (fn, min) {
  var last = Date.now();
  function go() {
    if (document.hidden || Date.now() - last < min * 6e4 || document.querySelector("dialog[open]") || document.fullscreenElement) return;
    var a = document.activeElement;
    if (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && !/^(checkbox|range)$/.test(a.type)) return;
    last = Date.now(); try { fn(); } catch (e) {}
  }
  setInterval(go, 15000); document.addEventListener("visibilitychange", go);
};
