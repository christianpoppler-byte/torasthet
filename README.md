# Der Torästhet

Drei Experten bewerten jedes Bundesliga-Tor nach Schönheit (0 bis 10). Daraus entstehen korrigierte Ergebnisse, eine Ästhetiktabelle und eine Ästhetik-Torjägerliste.

Die App ist kostenlos und braucht kein Claude-Konto:

- **GitHub Pages** zeigt die App unter einer eigenen Adresse.
- **Supabase** speichert Noten, Videolinks und Videostellen.
- **Eine GitHub Action** holt alle 3 Stunden die neuen Ergebnisse von OpenLigaDB und sucht die Highlight-Videos auf YouTube.

Die Einrichtung dauert etwa 30 Minuten und geht am einfachsten am Computer.

---

## 1. Supabase einrichten (Datenbank)

1. Auf [supabase.com](https://supabase.com) kostenlos registrieren und **New project** anlegen. Region: **Frankfurt**. Das Datenbank-Passwort brauchst du später nicht.
2. Links **SQL Editor** öffnen, den kompletten Inhalt von `supabase.sql` einfügen und auf **Run** tippen.
3. Links **Authentication → Users → Add user → Create new user**: für jeden der drei Experten eine E-Mail und ein Passwort eintragen und **Auto Confirm User** anhaken.
4. Wieder im **SQL Editor** diese drei Zeilen ausführen, mit euren E-Mails und Namen:

   ```sql
   insert into public.experts (user_id, name) select id, 'Chris' from auth.users where email = 'chris@example.com';
   insert into public.experts (user_id, name) select id, 'Max'   from auth.users where email = 'max@example.com';
   insert into public.experts (user_id, name) select id, 'Ben'   from auth.users where email = 'ben@example.com';
   ```

5. Empfohlen: **Authentication → Sign In / Providers** → „Allow new users to sign up“ ausschalten. Dann kann sich niemand sonst ein Konto anlegen. Abstimmen könnte ein Fremder ohnehin nicht.
6. Unter **Project Settings → API** (bzw. „Data API“ und „API Keys“) die **Project URL** und den **anon public**-Schlüssel kopieren. Die brauchst du in Schritt 2.

## 2. GitHub einrichten (App und Updates)

1. Auf GitHub ein neues **öffentliches** Repository anlegen, z. B. `torasthet`. GitHub Pages ist nur für öffentliche Repositories kostenlos.
2. **Add file → Upload files**: alle Dateien aus diesem Ordner hochladen (`index.html`, `app.js`, `config.js`, `matches.json`, `manifest.json`, `icon-192.png`, `icon-512.png`, `supabase.sql`, `README.md`). Den Ordner `scripts` und die Datei `.github/workflows/update.yml` am Computer einfach mit hineinziehen.
   *Am Handy* gehen keine Ordner: Dann für `scripts/update.py` und `.github/workflows/update.yml` jeweils **Add file → Create new file** wählen, genau diesen Pfad als Dateinamen eintippen und den Inhalt einfügen.
3. `config.js` öffnen, auf den Stift tippen und die beiden Werte aus Schritt 1.6 eintragen:

   ```js
   window.TORAST_CONFIG = {
     url: "https://deinprojekt.supabase.co",
     key: "eyJhbGciOi..."
   };
   ```

4. **Settings → Pages**: Source „Deploy from a branch“, Branch `main`, Ordner `/ (root)`, speichern. Nach ein bis zwei Minuten läuft die App unter
   `https://DEIN-GITHUB-NAME.github.io/torasthet/`
5. **Settings → Secrets and variables → Actions → New repository secret**, drei Einträge:
   - `SUPABASE_URL`: die Project URL
   - `SUPABASE_ANON_KEY`: der anon-Schlüssel
   - `YT_API_KEY`: der YouTube-Schlüssel aus Schritt 3 (kannst du auch später ergänzen)
6. **Actions** öffnen, Workflows erlauben, falls GitHub fragt, dann **Spieldaten aktualisieren → Run workflow**. Danach läuft er alle 3 Stunden von selbst.

## 3. YouTube-Schlüssel (für die automatischen Videos)

1. [console.cloud.google.com](https://console.cloud.google.com) öffnen und ein neues Projekt anlegen, z. B. „Torästhet“.
2. **APIs & Services → Library** → „YouTube Data API v3“ suchen → **Enable**.
3. **APIs & Services → Credentials → Create credentials → API key**. Den Schlüssel als Secret `YT_API_KEY` in GitHub eintragen (Schritt 2.5).

Die Action sucht pro Lauf bis zu 12 Spiele, neueste zuerst. YouTube erlaubt standardmäßig 100 Suchen am Tag, deshalb sind die Videos der bisherigen Saison nach etwa einem Tag komplett. Danach kommen nur noch die neuen Spiele dazu.

---

## So wird es benutzt

- **Community:** Link öffnen, fertig. Am Handy über „Teilen → Zum Home-Bildschirm“ wie eine App ablegen.
- **Community mit Konto:** oben auf **Anmelden** tippen, „Neu hier? Mit Benutzername registrieren“ wählen, Benutzername und Passwort festlegen. Die Community-Noten sind dann auf jedem Gerät da.
- **Experten:** oben auf **Anmelden** tippen und mit E-Mail und Passwort anmelden. Die App erkennt Experten automatisch. Dann erscheinen bei jedem Tor die Notenknöpfe 0 bis 10 und das Feld für die Stelle im Video.
- **Video:** Die Action trägt das Highlight-Video meist selbst ein. Fehlt es oder ist es falsch, fügt ein Experte beim Spiel einen anderen YouTube-Link ein. Dieser hat dann Vorrang.
- **Stelle des Tores:** Video öffnen, zum Tor spulen, Zeit (z. B. `1:42`) beim Tor eintragen. Ohne Stelle startet der Link am Anfang des Videos.

## Regeln

| Note (Durchschnitt der 3 Experten, gerundet) | Das Tor zählt |
|---|---|
| 0 | 0 |
| 1 bis 3 | 0,5 |
| 4 bis 6 | 1 |
| 7 bis 9 | 1,5 |
| 10 | 2 |

Eigentore zählen für die Mannschaft, die davon profitiert, aber nicht in der Torjägerliste. Ein Spiel zählt in der Ästhetiktabelle, sobald alle seine Tore fertig bewertet sind.

## Gut zu wissen

- Noten sind in der Datenbank selbst geschützt: Andere sehen sie erst, wenn alle drei Experten abgestimmt haben, nicht nur in der App.
- Supabase pausiert kostenlose Projekte nach einer Woche ohne Aktivität. Die Action fragt die Datenbank bei jedem Lauf kurz an, damit das nicht passiert. Falls doch: im Supabase-Dashboard **Resume project** tippen, die Daten bleiben erhalten.
- Neue Saison: Die Action erkennt die Saison am Datum (ab Juli die neue). Die Noten der alten Saison bleiben in der Datenbank.
- **Falscher Torschütze oder falsche Minute:** In `corrections.json` die Tor-ID aus `matches.json` mit dem richtigen Wert eintragen, z. B. `"156292": {"n": "L. Querfeld"}`. Die Action übernimmt das bei jedem Lauf, auch wenn OpenLigaDB den Fehler behält. Die Noten bleiben erhalten, weil sie an der Tor-ID hängen.
- Spieldaten von [OpenLigaDB](https://www.openligadb.de), einem Community-Projekt. Schreibweisen von Spielernamen können schwanken.
