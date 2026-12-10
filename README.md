# Hardchor-Notenpult

Handy-Web-App des Notenpults: https://dertobi74.github.io/notenpult/

Klänge: GeneralUser GS (siehe gs/GeneralUser-GS-LICENSE.txt), SpessaSynth (lib/spessasynth-LICENSE.txt), QR-Code: qrcode-generator (MIT).

## Windows-Version (Desktop)

Download: https://github.com/derTobi74/notenpult/releases/latest/download/Hardchor-Notenpult-Windows.zip

ZIP entpacken (bei „Zugriff verweigert“: Rechtsklick auf die ZIP → Eigenschaften → „Zulassen“) und `Notenpult\Notenpult.exe` starten.
Die Oberfläche aktualisiert sich danach selbst: Beim Start wird `desktop.json` von GitHub Pages geprüft, ein Update wird geladen
und beim nächsten Start benutzt (gespeichert unter `%APPDATA%\Notenpult\web-<build>`).

Für Entwickler: Vor jedem Push `python3 tools/desktop-manifest.py` ausführen (aktualisiert `desktop.json`).
Programmhülle (Electron 45.3.2): `desktop/main.js`, `desktop/preload.js`, `desktop/package.json`. `SHELL` in main.js nur erhöhen,
wenn ein neues Programm-Paket nötig ist (dann `minShell` in tools/desktop-manifest.py anpassen und neues Release bauen).
