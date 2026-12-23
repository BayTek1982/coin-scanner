"""Holt die Kerzen (1H, 4H, 1D, 1W) aller Aktien aus data/stocks.json plus der wichtigsten Indizes, Rohstoffe und Währungspaare
für die Golden-Zone-/SK-Seite. Ergebnis: gz_tmp/candles.json und gz_tmp/meta.json (werden NICHT ins Repo
übernommen, sondern von gz_stocks.js ausgewertet). Läuft über GitHub Actions (.github/workflows/gz-stocks.yml)."""
import json
import math
import os
import time
import urllib.request
from datetime import datetime, timezone

import pandas as pd
import yfinance as yf

OUT = "gz_tmp"
KEEP = 300

BENCH = {
    "^GSPC": ("S&P 500", "$"), "^NDX": ("Nasdaq 100", "$"), "^DJI": ("Dow Jones", "$"), "^RUT": ("Russell 2000", "$"),
    "^GDAXI": ("DAX", "€"), "^MDAXI": ("MDAX", "€"), "^TECDAX": ("TecDAX", "€"), "^STOXX50E": ("Euro Stoxx 50", "€"),
    "^HSI": ("Hang Seng", "HK$"), "^N225": ("Nikkei 225", "¥"), "^KS11": ("KOSPI", "₩"),
    "GC=F": ("Gold", "$"), "SI=F": ("Silber", "$"), "CL=F": ("Öl (WTI)", "$"), "BZ=F": ("Öl (Brent)", "$"),
    "NG=F": ("Erdgas", "$"), "HG=F": ("Kupfer", "$"), "PL=F": ("Platin", "$"), "PA=F": ("Palladium", "$"),
    "DX-Y.NYB": ("US-Dollar-Index", ""),
}

# Index-Futures der CME (fortlaufender Kontrakt, bei Yahoo rund 10 Minuten verzögert); M… = Micro, ein Zehntel der Größe, gleicher Kurs
FUTURES = {
    "ES=F": ("S&P 500 Future (ES)", "$"), "MES=F": ("S&P 500 Micro-Future (MES)", "$"),
    "NQ=F": ("Nasdaq 100 Future (NQ)", "$"), "MNQ=F": ("Nasdaq 100 Micro-Future (MNQ)", "$"),
    "YM=F": ("Dow Jones Future (YM)", "$"), "RTY=F": ("Russell 2000 Future (RTY)", "$"),
}

# Währungspaare (Yahoo-Kürzel mit "=X"); das zweite Feld ist die Währung, in der der Kurs notiert
FOREX = {
    "EURUSD=X": ("EUR/USD", "$"), "GBPUSD=X": ("GBP/USD", "$"), "AUDUSD=X": ("AUD/USD", "$"), "NZDUSD=X": ("NZD/USD", "$"),
    "USDJPY=X": ("USD/JPY", "¥"), "USDCHF=X": ("USD/CHF", "CHF"), "USDCAD=X": ("USD/CAD", ""),
    "EURJPY=X": ("EUR/JPY", "¥"), "EURGBP=X": ("EUR/GBP", "£"), "EURCHF=X": ("EUR/CHF", "CHF"), "GBPJPY=X": ("GBP/JPY", "¥"),
}


def members():
    with open("data/stocks.json", encoding="utf-8") as f:
        d = json.load(f)
    syms, groups = {}, {"idx": "Indizes & Rohstoffe"}
    for k, ix in d.get("indices", {}).items():
        groups[k] = ix.get("name", k)
        for it in ix.get("items", []):
            s = syms.setdefault(it["y"], {"n": it.get("n", it["y"]), "g": [], "c": ix.get("cur", "$"), "mc": it.get("mc") or 0})
            if k not in s["g"]:
                s["g"].append(k)
    for y, (n, c) in BENCH.items():
        syms[y] = {"n": n, "g": ["idx"], "c": c, "mc": 1e16}
    groups["fut"] = "Index-Futures"
    for y, (n, c) in FUTURES.items():
        syms[y] = {"n": n, "g": ["fut"], "c": c, "mc": 5e15}
    groups["cx"] = "Krypto-Markt"
    for y, (n, c) in CX.items():
        syms[y] = {"n": n, "g": ["cx"], "c": c, "mc": 2e16}
    groups["fx"] = "Forex"
    for y, (n, c) in FOREX.items():
        syms[y] = {"n": n, "g": ["fx"], "c": c, "mc": 1e15}
    return syms, groups


# ---------- Krypto-Gesamtmarkt: TOTAL, TOTAL2, TOTAL3, BTC.D, ETH.D (wie in TradingView, aus CoinGecko berechnet) ----------
# Täglich eine Kerze; der Verlauf liegt im Branch gz-data (dom_hist.json) und wird bei jedem Lauf fortgeschrieben.
# Wie TradingView (CRYPTOCAP:TOTAL = Summe der 125 größten Coins): heutiger Wert aus den 125 größten Coins von CoinGecko.
# Erster Lauf: ein Jahr Verlauf aus den 40 größten Coins, hochgerechnet auf die 125 größten; danach bei jedem Lauf der echte Wert.
CG = "https://api.coingecko.com/api/v3"
RAW = "https://raw.githubusercontent.com/{}/gz-data/dom_hist.json"
CX = {"TOTAL": ("Krypto-Gesamtmarkt (TOTAL)", "$"), "TOTAL2": ("Krypto ohne BTC (TOTAL2)", "$"),
      "TOTAL3": ("Krypto ohne BTC und ETH (TOTAL3)", "$"), "BTC.D": ("Bitcoin-Dominanz (%)", "%"), "ETH.D": ("Ethereum-Dominanz (%)", "%")}


def jget(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "kurs-bot", "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:
            print("CoinGecko/Abruf:", url.split("?")[0], e)
            time.sleep(15 * (i + 1))
    return None


def cx_vals(tot, btc, eth):
    if not (tot and tot > 0):
        return None
    return {"TOTAL": tot, "TOTAL2": tot - btc, "TOTAL3": tot - btc - eth, "BTC.D": btc / tot * 100, "ETH.D": eth / tot * 100}


def crypto_market():
    """Gibt {Symbol: [[t,o,h,l,c,0], ...]} für Tages- und Wochenkerzen zurück und schreibt den Verlauf nach gz_out/dom_hist.json."""
    repo = os.environ.get("GITHUB_REPOSITORY", "BayTek1982/coin-scanner")
    hist, old, mok = {}, {}, False
    try:
        with urllib.request.urlopen(RAW.format(repo), timeout=30) as r:
            raw = json.loads(r.read().decode("utf-8"))
        # alter Verlauf (Gesamtmarkt aller Coins statt Top 125) passt nicht zu TradingView → neu aufbauen
        old = raw.get("d", {})
        mok = raw.get("m") == "top125"
        hist = old if mok else {}
    except Exception as e:
        print("Noch kein Verlauf für den Krypto-Markt:", e)
    top125 = jget(CG + "/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=125&page=1&sparkline=false") or []
    now = None
    if len(top125) >= 100:
        mc = {c.get("id"): float(c.get("market_cap") or 0) for c in top125}
        now = cx_vals(sum(mc.values()), mc.get("bitcoin", 0), mc.get("ethereum", 0))
    # Erster Lauf (oder Lücke): ein Jahr Verlauf aus den größten Coins, hochgerechnet auf den Gesamtmarkt
    if now and len(hist) < 200:
        top = jget(CG + "/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=40&page=1&sparkline=false") or []
        per, part, ok = {}, {}, []
        for c in top:
            j = jget(f"{CG}/coins/{c['id']}/market_chart?vs_currency=usd&days=365&interval=daily")
            time.sleep(4)
            if not j or not j.get("market_caps"):
                continue
            ok.append(c)
            for t, v in j.get("market_caps", []):
                day = datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%Y-%m-%d")
                # je Coin und Tag nur der letzte Wert (CoinGecko liefert für heute zwei Punkte – sonst zählt der Tag doppelt)
                per.setdefault(day, {})[c["id"]] = float(v or 0)
                if c["id"] in ("bitcoin", "ethereum"):
                    part.setdefault(day, {})[c["id"]] = float(v or 0)
        cur_sum = sum(float(c.get("market_cap") or 0) for c in ok)
        f = now["TOTAL"] / cur_sum if cur_sum > 0 else 1
        days = {day: sum(v.values()) for day, v in per.items() if len(v) >= len(ok) * 0.8} if len(ok) >= 20 else {}
        for day, s in days.items():
            if day in hist or day not in part:
                continue
            v = cx_vals(s * f, part[day].get("bitcoin", 0), part[day].get("ethereum", 0))
            if v:
                hist[day] = {k: [x, x, x] for k, x in v.items()}
        if len(hist) >= 200:
            mok = True
        elif old:
            hist = old  # Neuaufbau gescheitert (z. B. CoinGecko-Limit): alten Verlauf behalten, nächster Lauf versucht es erneut
            print("Krypto-Markt: Neuaufbau gescheitert, alter Verlauf bleibt")
        print("Krypto-Markt: Verlauf aufgebaut,", len(hist), "Tage")
    if now:
        day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        h = hist.get(day, {})
        for k, x in now.items():
            o = h.get(k)
            h[k] = [max(o[0], x), min(o[1], x), x] if o else [x, x, x]
        hist[day] = h
    hist = dict(sorted(hist.items())[-800:])
    # Ausreißer im Tageshoch/-tief (z. B. ein doppelt gezählter Abruf) auf den Schlusskurs zurücksetzen
    for h in hist.values():
        for k, v in h.items():
            lim = 0.15 if k.endswith(".D") else 0.35
            if v[2] > 0 and (v[0] > v[2] * (1 + lim) or v[1] < v[2] * (1 - lim)):
                h[k] = [v[0] if v[0] <= v[2] * (1 + lim) else v[2], v[1] if v[1] >= v[2] * (1 - lim) else v[2], v[2]]
    os.makedirs("gz_out", exist_ok=True)
    with open("gz_out/dom_hist.json", "w", encoding="utf-8") as fh:
        json.dump({"m": "top125" if mok else "alt", "d": hist}, fh, separators=(",", ":"))
    out = {}
    for k in CX:
        rows, prev = [], None
        for day, h in hist.items():
            v = h.get(k)
            if not v:
                continue
            t = int(datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp() * 1000)
            o = prev if prev is not None else v[2]
            rows.append([t, r6(o), r6(max(o, v[0], v[2])), r6(min(o, v[1], v[2])), r6(v[2]), 0])
            prev = v[2]
        if len(rows) < 2:
            continue
        wk = []
        for r in rows:
            d0 = datetime.fromtimestamp(r[0] / 1000, timezone.utc)
            ws = int((r[0] - d0.weekday() * 864e5))
            if wk and wk[-1][0] == ws:
                w = wk[-1]
                w[2], w[3], w[4] = max(w[2], r[2]), min(w[3], r[3]), r[4]
            else:
                wk.append([ws, r[1], r[2], r[3], r[4], 0])
        out[k] = {"1d": rows[-KEEP:], "1w": wk[-KEEP:]}
    return out


def r6(v):
    v = float(v)
    if not math.isfinite(v) or v == 0:
        return v if math.isfinite(v) else None
    return round(v, max(0, 6 - int(math.floor(math.log10(abs(v)))) - 1))


def rows(df):
    out = []
    for ts, r in df.iterrows():
        o, h, l, c = r["Open"], r["High"], r["Low"], r["Close"]
        if any(pd.isna(x) for x in (o, h, l, c)) or c <= 0:
            continue
        v = r.get("Volume", 0)
        v = 0 if pd.isna(v) else int(v)
        out.append([int(pd.Timestamp(ts).timestamp() * 1000), r6(o), r6(h), r6(l), r6(c), v])
    return out


def download(tickers, period, interval):
    got = {}
    for i in range(0, len(tickers), 60):
        chunk = tickers[i:i + 60]
        df = None
        for attempt in range(3):
            try:
                df = yf.download(chunk, period=period, interval=interval, group_by="ticker",
                                 auto_adjust=False, threads=True, progress=False)
                break
            except Exception as e:
                print(interval, "Fehler:", e)
                time.sleep(5 * (attempt + 1))
        if df is None or df.empty:
            continue
        for t in chunk:
            try:
                x = df[t] if isinstance(df.columns, pd.MultiIndex) else df
                x = x[["Open", "High", "Low", "Close", "Volume"]].dropna(subset=["Open", "High", "Low", "Close"])
            except Exception:
                continue
            if len(x) >= 40:
                got[t] = x
        time.sleep(1)
    print(interval, len(got), "von", len(tickers))
    return got


def four_hours(df):
    """4H-Kerzen aus 1H-Kerzen: pro Handelstag ab Sitzungsbeginn je 4 Stunden zusammenfassen."""
    idx = df.index.tz_convert("UTC") if df.index.tz is not None else df.index
    x = df.copy()
    x.index = idx
    out = []
    for _, day in x.groupby(x.index.date):
        for j in range(0, len(day), 4):
            b = day.iloc[j:j + 4]
            out.append([int(b.index[0].timestamp() * 1000), r6(b["Open"].iloc[0]), r6(b["High"].max()),
                        r6(b["Low"].min()), r6(b["Close"].iloc[-1]), int(b["Volume"].fillna(0).sum())])
    return out


def main():
    syms, groups = members()
    tickers = [t for t in syms if t not in CX]
    print(len(tickers), "Werte")
    data = {t: {} for t in tickers}
    try:
        data.update(crypto_market())
    except Exception as e:
        print("Krypto-Markt fehlgeschlagen:", e)
    for t, x in download(tickers, "2y", "1d").items():
        data[t]["1d"] = rows(x)[-KEEP:]
    for t, x in download(tickers, "10y", "1wk").items():
        data[t]["1w"] = rows(x)[-KEEP:]
    for t, x in download(tickers, "1y", "1h").items():
        data[t]["1h"] = rows(x)[-KEEP:]
        data[t]["4h"] = four_hours(x)[-KEEP:]
    os.makedirs(OUT, exist_ok=True)
    with open(f"{OUT}/candles.json", "w", encoding="utf-8") as f:
        json.dump({t: v for t, v in data.items() if v}, f, separators=(",", ":"))
    with open(f"{OUT}/meta.json", "w", encoding="utf-8") as f:
        json.dump({"syms": syms, "groups": groups}, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
