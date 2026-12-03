"""Echter Einstandspreis der Kurzzeit-Anleger (STH Realized Price) für den Zyklus-Kompass.

Quelle: BGeometrics (bitcoin-data.com), kostenloser Zugang ohne Schlüssel:
letzte 4 Jahre, höchstens 8 Abrufe pro Stunde / 15 pro Tag. Darum nur ein Abruf pro Nacht.
Ergebnis: data/sth.json  {"updated": ..., "src": ..., "d": [[Tag seit 1970, Preis], ...]}
Neue Werte werden mit den schon gespeicherten zusammengeführt, die Historie wächst also mit der Zeit.
Schlägt der Abruf fehl, bleibt die alte Datei unverändert (kein Fehler im Ablauf).
"""
import json, os, sys, time, datetime as dt
import requests

URL = "https://bitcoin-data.com/v1/sth-realized-price"
OUT = "data/sth.json"
SKIP = {"d", "day", "date", "theday", "unixts", "unix_ts", "timestamp", "time", "t"}


def day_of(rec):
    for k in ("unixTs", "unix_ts", "timestamp", "time"):
        if k in rec and rec[k] is not None:
            v = float(rec[k])
            if v > 1e11:          # Millisekunden
                v /= 1000
            return int(v // 86400)
    for k in ("d", "day", "date", "theDay"):
        if rec.get(k):
            d = dt.date.fromisoformat(str(rec[k])[:10])
            return (d - dt.date(1970, 1, 1)).days
    return None


def value_of(rec):
    # bevorzugt Felder mit "sth"/"realized" im Namen, sonst die erste Zahl
    keys = [k for k in rec if k.lower() not in SKIP]
    keys.sort(key=lambda k: (0 if ("sth" in k.lower() or "realized" in k.lower()) else 1))
    for k in keys:
        try:
            v = float(rec[k])
        except (TypeError, ValueError):
            continue
        if v > 0:
            return v
    return None


def load_old():
    try:
        with open(OUT) as f:
            return {int(d): float(p) for d, p in json.load(f).get("d", [])}
    except Exception:
        return {}


def main():
    old = load_old()
    try:
        r = requests.get(URL, timeout=60, headers={"User-Agent": "bayazit-coin-scanner"})
        if r.status_code != 200:
            print(f"BGeometrics antwortet mit {r.status_code} – alte Daten bleiben ({len(old)} Tage).")
            return
        rows = r.json()
        if isinstance(rows, dict):
            rows = rows.get("data") or rows.get("values") or []
    except Exception as e:
        print(f"Abruf fehlgeschlagen ({e}) – alte Daten bleiben ({len(old)} Tage).")
        return
    new = {}
    for rec in rows if isinstance(rows, list) else []:
        if not isinstance(rec, dict):
            continue
        d, v = day_of(rec), value_of(rec)
        if d is not None and v:
            new[d] = v
    if len(new) < 100:
        print(f"Zu wenige Werte erhalten ({len(new)}) – alte Daten bleiben. Beispiel: {rows[:1] if isinstance(rows, list) else rows}")
        return
    merged = dict(old)
    merged.update(new)
    out = {
        "updated": time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime()),
        "src": "BGeometrics (bitcoin-data.com) · STH Realized Price",
        "d": [[d, round(merged[d], 2)] for d in sorted(merged)],
    }
    os.makedirs("data", exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    first = dt.date(1970, 1, 1) + dt.timedelta(min(merged))
    last = dt.date(1970, 1, 1) + dt.timedelta(max(merged))
    print(f"STH Realized Price gespeichert: {len(merged)} Tage ({first} bis {last}), neu: {len(new)}")


if __name__ == "__main__":
    main()
    sys.exit(0)
