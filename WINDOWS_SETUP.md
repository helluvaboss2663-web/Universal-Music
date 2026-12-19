# Universal Music – Setup.exe & Auto-Update

## 1. Windows Setup.exe direkt über GitHub herunterladen

Sobald das Projekt zu GitHub synchronisiert ist, startet der Workflow `.github/workflows/build-windows.yml` **vollautomatisch**:

1. Auf GitHub den Tab **Actions → Build Windows Setup (.exe)** öffnen (läuft ca. 3–6 Minuten auf einem Windows-Server).
2. Sobald der grüne Haken erscheint, auf der rechten Seite des Repositories **Releases → Latest** öffnen.
3. **`Universal-Music-Setup.exe`** herunterladen und starten.

Der feste Direkt-Downloadlink lautet immer:
`https://github.com/<DEIN-USER>/<DEIN-REPO>/releases/latest/download/Universal-Music-Setup.exe`

- **Keine Zusatzprogramme nötig:** Der Microsoft WebView2-Bootstrapper ist direkt integriert (`embedBootstrapper`).
- **Automatische Update-Erkennung:** Beim Start prüft die App `/api/app/version`. Sobald du `version` in `package.json` erhöhst und zu GitHub pushst, erscheint in der installierten Windows-App ein Update-Dialog mit direktem Download der neuen `Universal-Music-Setup.exe`.

## 2. Sofort ohne Extra-Downloads installieren (Browser / PWA)

Du kannst Universal Music auch sofort direkt in **Microsoft Edge** oder **Google Chrome** über die Schaltfläche **„Als Desktop-App installieren“** (Seitenleiste oder Einstellungen) als eigene Windows-App ablegen – inklusive automatischer Update-Meldungen.

## 3. Optionale GitHub-Download-Anbindung in der App

Trage unter **Settings → Secrets** nur folgenden Wert ein, damit auch in der Web-App ein direkter **„Windows Setup.exe laden“**-Button erscheint:

- `GITHUB_REPOSITORY`: `DEIN-USER/DEIN-REPO` (ohne `https://github.com/`)
