/* Bayazit · Watchlist sichern und auf ein anderes Gerät übertragen.
   BayMerk.open() öffnet das Fenster. Übertragen werden nur die Sterne (Coins und Aktien) und die Häkchen für TradingView.
   Der Link enthält die Liste hinter dem # – dieser Teil wird nie an einen Server geschickt. */
window.BayMerk = (function () {
  "use strict";
  var LS = function (k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null") || {}; localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return {}; } };
  var enc = function (o) { return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  var dec = function (s) {
    s = String(s).trim(); var m = /merk=([\w-]+)/.exec(s); if (m) s = m[1];
    var o = s[0] === "{" ? JSON.parse(s) : JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/")))));
    var ok = function (a) { return Array.isArray(a) ? a.filter(function (x) { return typeof x === "string" && x.length < 80 && !/[<>"'&]/.test(x); }).slice(0, 1000) : []; };
    var r = { c: ok(o.c), a: ok(o.a), cs: ok(o.cs), as: ok(o.as) };
    if (!(r.c.length + r.a.length + r.cs.length + r.as.length)) throw new Error("leer");
    return r;
  };
  function mine() { var k = LS("bcs2"), a = LS("bcsStk"); return { c: k.stars || [], a: a.stars || [], cs: k.sel || [], as: a.sel || [] }; }
  function apply(n, ersetzen) {
    var k = LS("bcs2"), a = LS("bcsStk"), u = function (x, y) { return ersetzen ? y : Array.from(new Set((x || []).concat(y))); };
    k.stars = u(k.stars, n.c); k.sel = u(k.sel, n.cs); a.stars = u(a.stars, n.a); a.sel = u(a.sel, n.as);
    LS("bcs2", k); LS("bcsStk", a);
  }
  var css = ".mkd{width:min(560px,94vw);border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--fg);padding:16px;box-sizing:border-box}.mkd::backdrop{background:rgba(0,0,0,.6)}.mkd h3{margin:0 0 4px}.mkd p{font-size:.84rem;color:var(--muted);margin:6px 0}.mkd textarea{width:100%;min-height:70px;box-sizing:border-box;font:.78rem var(--f-num,monospace);background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px}.mkd .r{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.mkd .qr{background:#fff;padding:10px;border-radius:10px;display:inline-block}.mkd .qr svg{display:block;width:min(230px,70vw);height:auto}.mkd b.ok{color:var(--up)}.mkd b.er{color:var(--down)}";
  function zahl(m) { return m.c.length + " Coins und " + m.a.length + " Aktien mit ★"; }
  function open(neu) {
    if (!document.getElementById("mkCss")) { var s = document.createElement("style"); s.id = "mkCss"; s.textContent = css; document.head.appendChild(s); }
    var d = document.createElement("dialog"), m = mine(), code = enc(m), link = location.origin + location.pathname.replace(/[^/]*$/, "") + "#merk=" + code;
    d.className = "mkd";
    d.innerHTML = '<h3>★ Watchlist sichern &amp; übertragen</h3><p>Auf diesem Gerät: <b>' + zahl(m) + '</b></p>' +
      '<div class="r"><button class="btn" data-a="copy">Link kopieren</button><button class="btn ghost" data-a="qr">QR-Code fürs Handy</button><button class="btn ghost" data-a="file">Als Datei sichern</button></div><div data-q></div>' +
      '<p>Den Link auf dem anderen Gerät öffnen, dann wird die Watchlist dort angeboten. Oder hier Link bzw. Inhalt der Datei einfügen:</p>' +
      '<textarea data-t placeholder="Link oder Datei-Inhalt einfügen"></textarea>' +
      '<div class="r"><button class="btn" data-a="add">Hinzufügen</button><button class="btn ghost" data-a="set">Ersetzen</button><button class="btn ghost" data-a="x">Schließen</button></div><p data-m></p>';
    document.body.appendChild(d);
    var msg = function (t, er) { var e = d.querySelector("[data-m]"); e.innerHTML = "<b class='" + (er ? "er" : "ok") + "'></b>"; e.firstChild.textContent = t; };
    if (neu) { d.querySelector("[data-t]").value = neu; try { msg("Empfangen: " + zahl(dec(neu)) + ". „Hinzufügen“ behält deine bisherigen Sterne."); } catch (e) { msg("Der Link ist unvollständig. Bitte noch einmal kopieren.", 1); } }
    d.addEventListener("close", function () { d.remove(); });
    d.addEventListener("click", function (ev) {
      if (ev.target === d) { d.close(); return; }
      var b = ev.target.closest("[data-a]"); if (!b) return; var a = b.dataset.a;
      if (a === "x") d.close();
      if (a === "copy") { var no = function () { d.querySelector("[data-t]").value = link; d.querySelector("[data-t]").select(); msg("Bitte den markierten Link von Hand kopieren."); }; navigator.clipboard ? navigator.clipboard.writeText(link).then(function () { msg("Link kopiert."); }, no) : no(); }
      if (a === "file") { var f = document.createElement("a"); f.href = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: "application/json" })); f.download = "Scanner-Watchlist-" + new Date().toISOString().slice(0, 10) + ".json"; f.click(); setTimeout(function () { URL.revokeObjectURL(f.href); }, 5000); msg("Datei gespeichert (Ordner Downloads)."); }
      if (a === "qr") {
        var zeig = function () { try { var q = qrcode(0, "L"); q.addData(link); q.make(); d.querySelector("[data-q]").innerHTML = '<div class="qr">' + q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }) + "</div><p>Mit der Handy-Kamera scannen.</p>"; } catch (e) { msg("Die Liste ist zu lang für einen QR-Code. Bitte den Link nehmen.", 1); } };
        if (window.qrcode) zeig(); else { var sc = document.createElement("script"); sc.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"; sc.onload = zeig; sc.onerror = function () { msg("QR-Code gerade nicht verfügbar. Bitte den Link nehmen.", 1); }; document.head.appendChild(sc); }
      }
      if (a === "add" || a === "set") {
        var n; try { n = dec(d.querySelector("[data-t]").value); } catch (e) { msg("Das ist keine gültige Watchlist.", 1); return; }
        if (a === "set" && !b.dataset.ja) { b.dataset.ja = 1; b.textContent = "Wirklich ersetzen?"; return; }
        apply(n, a === "set"); history.replaceState(null, "", location.pathname + location.search); location.reload();
      }
    });
    d.showModal();
  }
  function hash() { var m = /[#&]merk=([\w-]+)/.exec(location.hash); if (m) open(m[1]); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hash); else hash();
  addEventListener("hashchange", hash);
  return { open: open };
})();
