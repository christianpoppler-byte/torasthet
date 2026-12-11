"""
Holt die Bundesliga-Spiele der laufenden Saison von OpenLigaDB und schreibt matches.json.
Sucht außerdem auf YouTube das Highlight-Video zu jedem gespielten Spiel,
wenn die Umgebungsvariable YT_API_KEY gesetzt ist.

Läuft in der GitHub Action "Spieldaten aktualisieren".
Lokal:  python3 scripts/update.py            (Saison wird aus dem Datum bestimmt)
        SAISON=2026 python3 scripts/update.py
Test:   python3 scripts/update.py --input rohdaten.json  (ohne Internet)
"""

import json
import os
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "matches.json")
YT_KEY = os.getenv("YT_API_KEY", "").strip()
YT_MAX_SEARCHES = int(os.getenv("YT_MAX_SEARCHES") or "12")  # 100 Einheiten je Suche, 10.000 pro Tag frei

# Wörter, an denen ein Verein im Videotitel erkannt wird (klein geschrieben, ohne Akzente)
TEAM_WORDS = {
    "FC Bayern München": ["bayern", "fcb"],
    "VfB Stuttgart": ["stuttgart", "vfb"],
    "RB Leipzig": ["leipzig"],
    "Borussia Mönchengladbach": ["gladbach", "monchengladbach", "bmg"],
    "1. FSV Mainz 05": ["mainz"],
    "SC Paderborn 07": ["paderborn"],
    "1. FC Union Berlin": ["union"],
    "Eintracht Frankfurt": ["frankfurt", "eintracht", "sge"],
    "1. FC Köln": ["koln", "koeln", "cologne"],
    "TSG Hoffenheim": ["hoffenheim", "tsg"],
    "SV 07 Elversberg": ["elversberg"],
    "Bayer 04 Leverkusen": ["leverkusen", "bayer 04", "b04"],
    "Borussia Dortmund": ["dortmund", "bvb"],
    "Hamburger SV": ["hsv", "hamburg"],
    "SC Freiburg": ["freiburg"],
    "SV Werder Bremen": ["bremen", "werder"],
    "FC Augsburg": ["augsburg", "fca"],
    "FC Schalke 04": ["schalke", "s04"],
    "VfL Wolfsburg": ["wolfsburg"],
    "1. FC Heidenheim 1846": ["heidenheim"],
    "FC St. Pauli": ["pauli"],
    "VfL Bochum": ["bochum"],
    "Holstein Kiel": ["kiel"],
    "SV Darmstadt 98": ["darmstadt"],
    "1. FC Kaiserslautern": ["lautern", "fck"],
    "Hertha BSC": ["hertha"],
    "Fortuna Düsseldorf": ["dusseldorf", "fortuna"],
    "Hannover 96": ["hannover"],
    "1. FC Nürnberg": ["nurnberg", "nuernberg", "fcn"],
    "Karlsruher SC": ["karlsruhe", "ksc"],
}
HIGHLIGHT_WORDS = ["highlight", "zusammenfassung", "alle tore", "spielbericht", "summary"]


def plain(s):
    s = unicodedata.normalize("NFKD", s.lower())
    return "".join(c for c in s if not unicodedata.combining(c))


def team_words(name):
    if name in TEAM_WORDS:
        return TEAM_WORDS[name]
    words = [w for w in plain(name).replace(".", " ").split() if len(w) > 3 and not w.isdigit()]
    return words[-1:] or [plain(name)]


def get_json(url, tries=4):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "torasthet-update/1.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 403, 404):
                raise
            err = e
        except Exception as e:  # Netzwerkfehler: kurz warten und neu versuchen
            err = e
        time.sleep(5 * (k + 1))
    raise err


def season_now():
    now = datetime.now(timezone.utc)
    return now.year if now.month >= 7 else now.year - 1


def clean_name(name):
    """' Poulsen, Yussuf' -> 'Yussuf Poulsen', 'M.Schmetgens' -> 'M. Schmetgens'."""
    name = (name or "").strip() or "Unbekannt"
    if "," in name:
        last, first = [p.strip() for p in name.split(",", 1)]
        name = f"{first} {last}"
    if len(name) > 2 and name[1] == "." and name[2] != " ":
        name = name[:2] + " " + name[2:]
    return " ".join(name.split())


def convert(raw):
    """OpenLigaDB-Format -> Format der App."""
    out, problems = [], []
    for m in raw:
        goals, prev = [], (0, 0)
        gl = sorted(m.get("goals") or [], key=lambda g: ((g.get("scoreTeam1") or 0) + (g.get("scoreTeam2") or 0), g.get("matchMinute") or 0))
        for g in gl:
            s1, s2 = g.get("scoreTeam1") or 0, g.get("scoreTeam2") or 0
            if (s1, s2) == (prev[0] + 1, prev[1]):
                side = 0
            elif (s1, s2) == (prev[0], prev[1] + 1):
                side = 1
            else:  # Datenlücke: Seite nach dem Zähler bestimmen, der gestiegen ist
                side = 0 if s1 > prev[0] else 1
                problems.append(f"Spiel {m['matchID']}: Spielstand springt von {prev} auf {(s1, s2)}")
            prev = (s1, s2)
            goals.append({"id": g["goalID"], "min": g.get("matchMinute") or 0, "n": clean_name(g.get("goalGetterName")),
                          "s": side, "og": bool(g.get("isOwnGoal")), "pen": bool(g.get("isPenalty"))})
        fin = bool(m.get("matchIsFinished"))
        res = next((r for r in (m.get("matchResults") or []) if r.get("resultTypeID") == 2), None)
        r = [res["pointsTeam1"], res["pointsTeam2"]] if res else ([prev[0], prev[1]] if fin else None)
        if fin and r != [prev[0], prev[1]]:
            problems.append(f"Spiel {m['matchID']}: Tore ergeben {prev}, Endstand ist {r}")
        out.append({"id": m["matchID"], "md": m["group"]["groupOrderID"], "d": m["matchDateTime"],
                    "h": m["team1"]["teamName"], "a": m["team2"]["teamName"], "fin": fin, "r": r, "g": goals})
    out.sort(key=lambda x: (x["md"], x["d"], x["id"]))
    return out, problems


def find_video(m):
    """Sucht das Highlight-Video eines Spiels. Gibt die Video-ID zurück oder None."""
    start = datetime.fromisoformat(m["d"]).replace(tzinfo=ZoneInfo("Europe/Berlin"))
    params = {
        "part": "snippet", "type": "video", "maxResults": "10", "key": YT_KEY,
        "q": f"{m['h']} {m['a']} Highlights Bundesliga",
        "publishedAfter": start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "publishedBefore": (start + timedelta(days=10)).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "relevanceLanguage": "de",
    }
    data = get_json("https://www.googleapis.com/youtube/v3/search?" + urllib.parse.urlencode(params))
    hw, aw = team_words(m["h"]), team_words(m["a"])
    for it in data.get("items", []):
        title = plain(it["snippet"]["title"])
        if any(w in title for w in hw) and any(w in title for w in aw) and any(w in title for w in HIGHLIGHT_WORDS):
            return it["id"]["videoId"]
    return None


def keep_awake():
    """Fragt die Datenbank kurz an, damit Supabase das kostenlose Projekt nicht pausiert."""
    url, key = os.getenv("SUPABASE_URL", "").strip().rstrip("/"), os.getenv("SUPABASE_ANON_KEY", "").strip()
    if not url or not key:
        return
    try:
        req = urllib.request.Request(f"{url}/rest/v1/experts?select=name&limit=1",
                                     headers={"apikey": key, "Authorization": f"Bearer {key}"})
        with urllib.request.urlopen(req, timeout=30) as r:
            r.read()
        print("Supabase: Datenbank angefragt, Projekt bleibt aktiv")
    except Exception as e:
        print("Supabase: Anfrage fehlgeschlagen:", e)


def main():
    if "--input" in sys.argv:
        raw = json.load(open(sys.argv[sys.argv.index("--input") + 1], encoding="utf-8"))
    else:
        season = int(os.getenv("SAISON") or season_now())
        raw = get_json(f"https://api.openligadb.de/getmatchdata/bl1/{season}")
    if not raw:
        sys.exit("OpenLigaDB hat keine Spiele geliefert, matches.json bleibt unverändert.")
    matches, problems = convert(raw)
    for p in problems:
        print("Hinweis:", p)

    # Schon gefundene Videos übernehmen
    old = {}
    if os.path.exists(OUT):
        try:
            old = {m["id"]: m.get("yt") for m in json.load(open(OUT, encoding="utf-8"))}
        except Exception:
            pass
    for m in matches:
        if old.get(m["id"]):
            m["yt"] = old[m["id"]]

    if YT_KEY:
        searched = found = 0
        todo = [m for m in matches if m["fin"] and not m.get("yt")]
        todo.sort(key=lambda m: m["d"], reverse=True)  # neueste Spiele zuerst
        for m in todo[:YT_MAX_SEARCHES]:
            try:
                vid = find_video(m)
            except urllib.error.HTTPError as e:
                print(f"YouTube-Suche abgebrochen (HTTP {e.code}). Vermutlich ist das Tageskontingent aufgebraucht.")
                break
            searched += 1
            if vid:
                m["yt"] = vid
                found += 1
            time.sleep(0.5)
        print(f"YouTube: {searched} Spiele gesucht, {found} Videos gefunden, {len(todo) - found} noch ohne Video")
    else:
        print("YouTube: kein YT_API_KEY gesetzt, Videosuche übersprungen")

    keep_awake()

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(matches, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(matches)} Spiele, {sum(m['fin'] for m in matches)} gespielt, {sum(len(m['g']) for m in matches)} Tore")


if __name__ == "__main__":
    main()
