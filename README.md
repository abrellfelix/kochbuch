# Kochbuch – Unabhängige Mobile-First Rezept-App (PWA)

Eine komplett unabhängig nutzbare Rezept-App fürs Handy (Progressive Web App), die **ohne zentralen Account und ohne Google-Konto-Bindung** funktioniert. Jeder Nutzer speichert seine Rezepte, Fotos und Kommentare lokal auf dem eigenen Gerät (IndexedDB) – oder optional auf seinem eigenen Google Drive.

## Funktionen

- **Einheitlicher Import:**
  - **Aus Links (URLs):** Automatisches Auslesen von Rezeptseiten (Schema.org JSON-LD & Text-Heuristik) über den gehärteten `/api/import-url`-Proxy (mit SSRF-, DNS- & Rate-Limit-Schutz).
  - **Aus Fotos & Screenshots:** Lokale Texterkennung direkt im Browser (`tesseract.js`, Deutsch + Englisch) – komplett ohne API-Schlüssel; optional mit persönlichem KI-Schlüssel (BYOK) für Handschrift & komplexe Fotos.
  - **Aus kopiertem Text / Manuell:** Unstrukturierten Rezepttext einfügen und per 1 Klick strukturieren.
- **Bearbeitbar & Kochmodus:** Alle Felder jederzeit editierbar, Live-Portionsrechner, abhakbare Zutaten & Schritte, optionaler Original-Scan am Rezept.
- **Kommentare & Notizen:** Eigene Tipps, Anpassungen und Fazits mit Namen und Datum direkt am Rezept festhalten.
- **Cluster & Suche:** Automatische und individuelle Kategorien (Cluster), Kochen/Backen-Filter, Favoriten und Volltextsuche über Titel, Zutaten, Tags, Schritte und Kommentare.
- **Zutaten-Rückwärtssuche („Resteküche“):** Vorhandene Zutaten eingeben oder antippen → sofort sehen, welche Rezepte zu 100 % machbar sind oder bei welchen nur 1–2 Zutaten fehlen (inkl. Basis-Vorrat und Kochen/Backen-Filter).
- **Persönlicher KI-API-Schlüssel (BYOK):** Jeder Nutzer kann seinen eigenen API-Schlüssel (Google Gemini, OpenAI oder Anthropic Claude) lokal im Browser hinterlegen (auf Wunsch nur für die aktuelle Sitzung) – inkl. Verbindungstest, KI-Küchenassistent im Rezept und KI-Resteküche.
- **Individuelle Google-Drive-Speicherung:** Jeder Nutzer kann sein eigenes Google-Konto per OAuth (`drive.file`) verbinden, das Kochbuch als `kochbuch-rezepte.json` in seinem eigenen Google Drive speichern/synchronisieren (inkl. Auto-Sync und optional geteilter Datei-ID für die Familie). Optional über `VITE_GOOGLE_CLIENT_ID` vorkonfigurierbar.
- **PDF-Druck & Export:** Einzelne Rezepte (inkl. aktueller Portionen, Foto & Kommentaren) oder das gesamte Kochbuch mit Deckblatt & Inhaltsverzeichnis direkt als A4-PDF herunterladen oder ausdrucken.
- **Rezepte teilen ohne Server:** Direkt-Import-Link (`#rezept=...`), formatierter WhatsApp-/Chat-Text, natives Handy-Teilen oder `.json`-Datei inkl. Foto – mit Schalter für eigene Kommentare.

---

## In 2 Minuten live stellen & auf dem Handy installieren

### Option A: Kostenlos über Render.com (inkl. Link-Import-Proxy & HTTPS)
1. Melde dich kostenlos bei [render.com](https://render.com) mit deinem GitHub-Account an.
2. Wähle **New → Blueprint** (oder **Web Service**) und verbinde dieses GitHub-Repository (`render.yaml` ist bereits vorbereitet!).
3. Nach ca. 2 Minuten erhältst du eine eigene `https://...onrender.com`-Adresse.
4. Öffne die Adresse auf deinem Handy:
   - **iPhone (Safari):** Teilen-Symbol → **„Zum Home-Bildschirm“**
   - **Android (Chrome):** Menü → **„App installieren“**

### Option B: Eigenes Hosting / Docker
```bash
docker build -t kochbuch .
docker run -p 8080:8080 kochbuch
```

### Lokal entwickeln
```bash
npm install
npm run dev
```
