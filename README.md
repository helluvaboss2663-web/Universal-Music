# Universal Music

Plattformübergreifende Musik-Desktop-App mit zentraler Suche über Spotify, Apple Music, SoundCloud und YouTube Music, Live-Lyrics, intelligenter Warteschlange und anpassbarem Glas-Design.

## Windows Setup.exe herunterladen

1. Öffne rechts auf dieser GitHub-Seite den Bereich **Releases** (oder klicke auf das neueste Release **Universal Music v1.0.0**).
2. Klicke auf **`Universal-Music-Setup.exe`**, um den Download zu starten.
3. Starte die heruntergeladene Datei – es müssen **keine** Zusatzprogramme (kein Node.js, kein Rust, kein Visual Studio) installiert werden.

> **Automatische Updates:** Jedes neue Update auf `main` oder als GitHub-Tag erstellt automatisch eine neue `Universal-Music-Setup.exe` unter **Releases**. Die installierte Windows-App erkennt neue Versionen beim Start automatisch und öffnet einen Update-Hinweis.

## Hinweis für den ersten Build

Nach dem ersten Push zu GitHub baut GitHub Actions die Datei automatisch unter dem Tab **Actions → Build Windows Setup (.exe)**. Sobald der grüne Haken erscheint (ca. 3–6 Minuten), liegt **`Universal-Music-Setup.exe`** direkt unter **Releases** zum Herunterladen bereit.

## Neue Version veröffentlichen

1. In `package.json` die Zahl bei `"version"` erhöhen (z. B. von `"1.0.0"` auf `"1.0.1"`).
2. Auf GitHub speichern / pushen.
3. GitHub baut automatisch die neue `Universal-Music-Setup.exe` und aktualisiert den **Latest Release**-Downloadlink.
