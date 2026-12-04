# LinAlg-Übungsstunde

Interaktive Anwendungen zur linearen Algebra, gedacht für die Demonstration am Beamer.

| Anwendung | Thema |
|---|---|
| Foto: Crop, Pan & Zoom | Lineare Abbildungen auf einem Bild |
| Neuronale Netzwerke | Handschrifterkennung als Matrix-Vektor-Produkte |
| GPS | Position aus Abständen zu Satelliten (3D) |
| Robotik: Transformationen | Transformationsketten eines Roboterarms |
| Massenfluss | Bilanzgleichungen in einem Rohrnetz |
| LR-Zerlegung: Federn | Zwei Federn unter Last, gelöst über A = L·R |
| Basiswechsel | Ein Vektor in der Standardbasis ε und in einer eigenen Basis B |
| Basiswechsel – Fourier | Eine Schwingung als Summe von fünf Sinus-Schwingungen, dazu ihr Spektrum |
| Basiswechsel – Drehende Systeme | Vier Seiten: Erde mit geneigter Achse, mitdrehender Basis und Sonne; auf der Erde: ein Flugzeug fliegt auf der Bahn eines Artilleriegeschosses raumfest geradeaus (Bild aufs Seitenleitwerk: Datei heck.png neben index.html, nur über einen Server), die Erde dreht sich darunter weg (1st oder 3rd POV; startet immer mit 200 km, 8° Breite, Richtung Norden); aus dem Weltraum: echte Distanzen bis 10000 km in echter Zeit (mit Zeitraffer), Drehvektor, v, Corioliskraft F, Tempo der Breitenkreise, mitgenommenes und lokales Tempo am Flugzeug (einzeln schaltbar) und Live-Anzeige; startet am Äquator Richtung Norden, 5200 km; Weltraum: Stürme: über den ganzen Globus fliessen die Windgürtel (Passat, Westwinde, polare Ostwinde, wandernde Wellen und Wirbel), dann entsteht im Passat ein Tief (das T blendet nach der Entstehung aus; die Kamera fliegt automatisch darüber, die Entstehung läuft in Zeitlupe), Luft strömt ein und wird von der Corioliskraft zur Spirale abgelenkt (im Bild 3× vergrössert; Partikel mit Schweifen, die beim Aufsteigen auf ihrer Bahn weiterfliegen und entlang ihrer Länge verblassen, Corioliskraft-Pfeile, Trajektorien, Wolken mit Auge, Isobaren, Kräfte; zieht immer 40° nach Westen, Standard von den Kapverden zur Karibik; Startort per Regler oder Klick, Klick auf den Sturm schwebt darüber; Erddrehung schaltbar; Ablauf 3 Tage; ab 2 d 6 h blenden alle Linien und Pfeile aus und die Wolken schliessen sich zum gewohnten Satellitenbild mit kleinem Auge) |

## Starten

1. Projekt holen: `git clone` oder auf GitHub **Code → Download ZIP** und die ZIP-Datei entpacken.
2. **`index.html` doppelklicken.**

Das funktioniert auf macOS und Windows in Chrome, Edge, Firefox und Safari. Es braucht keine Installation und kein Internet.

## Online über GitHub Pages

Damit die App ohne Herunterladen über einen Link läuft:

1. Auf GitHub im Repository **Settings → Pages** öffnen.
2. Bei **Source** «Deploy from a branch» wählen, Branch `main`, Ordner `/ (root)`, speichern.
3. Nach etwa einer Minute ist die App unter `https://<benutzername>.github.io/<repository>/` erreichbar.

Für private Repositories ist GitHub Pages nur mit einem kostenpflichtigen GitHub-Konto verfügbar.

## Optional: lokaler Server

Nicht nötig, aber möglich, falls Python installiert ist. Im Projektordner:

- macOS: `python3 -m http.server 8765`
- Windows: `py -m http.server 8765`

Danach im Browser `http://127.0.0.1:8765/` öffnen. Beenden mit Ctrl + C.

## Gut zu wissen

- **Einstellungen** (Regler, zuletzt gewählte Anwendung, eingeklappte Seitenleiste) speichert der Browser lokal. Doppelklick, lokaler Server und GitHub Pages gelten dabei als verschiedene Orte und haben je eigene Einstellungen. Jede Anwendung hat oben rechts ein Symbol zum **Zurücksetzen**.
- **Vollbild am Beamer:** Windows F11, macOS Ctrl + Cmd + F.

## Aufbau

```
index.html          Seite mit allen Anwendungen
mass-flow.js        Massenfluss
lr-building.js      LR-Zerlegung: Federn
basis-change.js     Basiswechsel
fourier.js          Basiswechsel – Fourier
coriolis.js         Basiswechsel – Drehende Systeme (Coriolis)
hurricane.js        Basiswechsel – Drehende Systeme, Seite «Weltraum: Stürme»
vendor/three/       three.js r164 (MIT-Lizenz) für die 3D-Ansicht, siehe vendor/three/README.md
vendor/fonts/       Schrift Inter (SIL Open Font License, siehe OFL-Inter.txt)
vendor/coastline/   Küstenlinien von Natural Earth (gemeinfrei) für die Weltraum-Ansicht
```

## Lizenz

MIT-Lizenz, © 2026 Martin Maligec, siehe [LICENSE](LICENSE). Der Code darf frei heruntergeladen, verwendet, verändert und weitergegeben werden, solange der Lizenzhinweis erhalten bleibt.

three.js im Ordner `vendor/three/` steht unter der MIT-Lizenz der Three.js Authors.

Die Küstenlinien in `vendor/coastline/` stammen von Natural Earth und sind gemeinfrei.
