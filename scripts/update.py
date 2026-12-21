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
FIXES = os.path.join(ROOT, "corrections.json")
YT_KEY = os.getenv("YT_API_KEY", "").strip()
YT_MAX_SEARCHES = int(os.getenv("YT_MAX_SEARCHES") or "12")  # YouTube erlaubt 100 Suchen pro Tag
YT_CHANNEL = os.getenv("YT_CHANNEL", "").strip() or "UCqrBvmQ2--9BO4hTOedYyoQ"  # Sportschau Fußball (@SportschauFussball)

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


def apply_corrections(matches):
    """Überschreibt einzelne Tore mit den Korrekturen aus corrections.json (z. B. falscher Torschütze bei OpenLigaDB)."""
    if not os.path.exists(FIXES):
        return
    try:
        fixes = json.load(open(FIXES, encoding="utf-8"))
    except Exception as e:
        print("Korrekturen: corrections.json nicht lesbar:", e)
        return
    fixes = {int(k): v for k, v in fixes.items() if not k.startswith("_")}
    seen = set()
    for m in matches:
        for g in m["g"]:
            fix = fixes.get(g["id"])
            if not fix:
                continue
            seen.add(g["id"])
            changes = {k: v for k, v in fix.items() if k in ("n", "min", "s", "og", "pen") and g.get(k) != v}
            if not changes:
                print(f"Korrekturen: Tor {g['id']} stimmt bei OpenLigaDB inzwischen, Eintrag kann raus")
            g.update(changes)
    for gid in fixes.keys() - seen:
        print(f"Korrekturen: Tor {gid} gibt es bei OpenLigaDB nicht (mehr)")


def yt(path, **params):
    params["key"] = YT_KEY
    return get_json(f"https://www.googleapis.com/youtube/v3/{path}?" + urllib.parse.urlencode(params))


def channel_id():
    """Kanal-ID zum Handle (z. B. @sportschau) bestimmen."""
    if YT_CHANNEL.startswith("UC") and len(YT_CHANNEL) == 24:
        return YT_CHANNEL, YT_CHANNEL
    items = yt("channels", part="snippet", forHandle=YT_CHANNEL).get("items", [])
    if items:
        return items[0]["id"], items[0]["snippet"]["title"]
    # Handle unbekannt: Kanal über den Namen suchen
    name = YT_CHANNEL.lstrip("@")
    for it in yt("search", part="snippet", type="channel", q=name, maxResults="5", regionCode="DE").get("items", []):
        if plain(name) in plain(it["snippet"]["title"]).replace(" ", ""):
            return it["snippet"]["channelId"], it["snippet"]["title"]
    return None, None


def playable_in_de(vid):
    """Prüft, ob das Video in Deutschland abspielbar und öffentlich ist."""
    items = yt("videos", part="contentDetails,status", id=vid).get("items", [])
    if not items:
        return False
    cd, st = items[0].get("contentDetails", {}), items[0].get("status", {})
    rr = cd.get("regionRestriction", {})
    if "DE" in rr.get("blocked", []) or ("allowed" in rr and "DE" not in rr["allowed"]):
        return False
    return st.get("privacyStatus") == "public"


def find_video(m, cid):
    """Sucht das Highlight-Video eines Spiels im gewählten Kanal. Gibt die Video-ID zurück oder None."""
    start = datetime.fromisoformat(m["d"]).replace(tzinfo=ZoneInfo("Europe/Berlin"))
    data = yt("search", part="snippet", type="video", maxResults="10", channelId=cid, regionCode="DE",
              q=f"{short_query(m['h'])} {short_query(m['a'])}",
              publishedAfter=start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
              publishedBefore=(start + timedelta(days=10)).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
    hw, aw = team_words(m["h"]), team_words(m["a"])
    for it in data.get("items", []):
        text = plain(it["snippet"]["title"] + " " + it["snippet"].get("description", ""))
        if any(w in text for w in hw) and any(w in text for w in aw) and playable_in_de(it["id"]["videoId"]):
            return it["id"]["videoId"]
    return None


def short_query(name):
    return team_words(name)[0]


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
    apply_corrections(matches)
    for p in problems:
        print("Hinweis:", p)

    cid, ctitle = (None, None)
    if YT_KEY:
        try:
            cid, ctitle = channel_id()
        except urllib.error.HTTPError as e:
            print(f"YouTube: Kanal {YT_CHANNEL} konnte nicht abgefragt werden (HTTP {e.code})")
        if YT_KEY and not cid:
            print(f"YouTube: Kanal {YT_CHANNEL} nicht gefunden, Videosuche übersprungen")

    # Schon gefundene Videos übernehmen, aber nur aus dem gewählten Kanal
    old = {}
    if os.path.exists(OUT):
        try:
            old = {m["id"]: m for m in json.load(open(OUT, encoding="utf-8"))}
        except Exception:
            pass
    dropped = 0
    for m in matches:
        o = old.get(m["id"]) or {}
        if o.get("yt") and (o.get("ytc") == cid or (not YT_KEY and o.get("ytc"))):
            m["yt"], m["ytc"] = o["yt"], o["ytc"]
        elif o.get("yt"):
            dropped += 1
    if dropped:
        print(f"YouTube: {dropped} Videos aus anderen Kanälen entfernt")

    if YT_KEY and cid:
        print(f"YouTube: suche im Kanal {ctitle} ({cid})")
        searched = found = 0
        todo = [m for m in matches if m["fin"] and m["g"] and not m.get("yt")]
        todo.sort(key=lambda m: m["d"], reverse=True)  # neueste Spiele zuerst
        for m in todo[:YT_MAX_SEARCHES]:
            try:
                vid = find_video(m, cid)
            except urllib.error.HTTPError as e:
                print(f"YouTube-Suche abgebrochen (HTTP {e.code}). Vermutlich ist das Tageskontingent aufgebraucht.")
                break
            searched += 1
            if vid:
                m["yt"], m["ytc"] = vid, cid
                found += 1
            time.sleep(0.5)
        print(f"YouTube: {searched} Spiele gesucht, {found} Videos gefunden, {len(todo) - found} noch ohne Video")
        if searched and not found:
            print("YouTube: Hinweis: Im Kanal wurde zu keinem dieser Spiele ein passendes Video gefunden.")
    elif not YT_KEY:
        print("YouTube: kein YT_API_KEY gesetzt, Videosuche übersprungen")

    keep_awake()

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(matches, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(matches)} Spiele, {sum(m['fin'] for m in matches)} gespielt, {sum(len(m['g']) for m in matches)} Tore")


if __name__ == "__main__":
    main()
