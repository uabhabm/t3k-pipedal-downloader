# Systembeskrivning — TONE3000 × PiPedal (t3k-downloader)

Detta dokument beskriver hela applikationen som körs på PiPedal-datorn (Ubuntu / Raspberry Pi OS): arkitektur, ljudvägar, Play-kedjan med NAM och LV2, Library, TONE3000, backing tracks (YouTube), Record och plugin-källor.

Webbversion: öppna **System** i T3K-appen eller gå till `/docs/system/`. PDF: `systembeskrivning.pdf` i samma mapp (genereras vid install om `pandoc` finns). Produktion: `/etc/t3k-downloader/docs/`.

---

## 1. Arkitektur

- **Klient:** webbläsare eller installerad PWA (HTTPS port 8095).
- **t3k-downloader:** Node.js (Express), pratar med TONE3000 REST, skriver till `/var/pipedal/audio_uploads` och `/var/lib/t3k-downloader`, styr PiPedal via websocket.
- **pipedald:** PiPedal, LV2-host, JACK/audio, presets.
- **Konfiguration:** `/etc/t3k-downloader/config.json`, certifikat, systemd-tjänst `t3k-downloader`.
- **ToneGrid (valfritt):** factory amps, ToneBank JSON, pedal-/cab-katalog.
- **Verktyg:** `yt-dlp`, `ffmpeg` för backing tracks; `ffmpeg` även för Record-splice och Rig-samples.

## 2. Ljudvägar

### 2.1 Gitarr, ljudkort, rör-förstärkare, gitarrhögtalare

Signal: gitarr → ljudkort → (pedaler / NAM amp / effekter i PiPedal) → ljudkort ut → valfritt rörförstärkare → gitarrhögtalare.

**Cab IR av** i preset: den fysiska högtalaren är kabinettet. Använd **amp-only** captures.

Kedja i text: Dist/OD → kompressor → equalizer → NAM amp → reverb/delay → ut (ingen cab-sim).

### 2.2 FRFR eller hörlurar

**Cab IR på** efter NAM (cab-sim), eller amp+cab-capture. Kedja: pedaler → NAM → cab IR → FX → FRFR.

### 2.3 Förinspelat ljud

TooB File Player matar DI-sample eller passerar gitarr. Samma pre/amp/post/cab-kedja. Andra File Player blandar in backing track efter kedjan.

## 3. Play-kedjan

Preset **TONE3000 Play**. Zoner: `pre` (LV2/NAM-pedaler), `amp` (sista Neural Amp Modeler), `post` (delay, reverb, chorus, flanger), `cab` (TooB Cab IR), dold backing-File Player.

- Web UI: `/api/play`, meter SSE `/api/play/meters`.
- ToneGrid-presets mappas via SHA-256 till factory-filer; algoritmiska pedaler (kompressor, graphic EQ) listas men laddas inte i PiPedal v1.
- Filer under `.t3k-play/` för ToneGrid-kopior och sparade rigs.

## 4. Library

ToneBank och Classic Tones från ToneGrid `Presets/`. API `/api/tonebank`. Artist/låt-metadata, gear med TONE3000-länkar, ▶ Rig / Play-load.

## 5. TONE3000

OAuth, nedladdningskö, install till NeuralAmpModels/CabIR med PiPedal-kompatibla namn. ▶ Rig till `.t3k-preview/`. Flikar: trending, search, creators, search by sound (Tone2Vec i webbläsaren).

## 6. Backing tracks (YouTube)

`tracks.json` i data-mapp; FLAC i `Backing tracks/`. yt-dlp hämtar ljud, ffmpeg klipper start–slut. Transport och MIDI i preset. Guitar theory kan söka YouTube utan nedladdning tills val av video.

## 7. Record

Preset **TONE3000 Record**: TooB Record Input, två gitarrkedjor med File Player + NAM, gemensam backing. Torr FLAC per spår i `Tracks/.t3k-record/`. Session i `record-session.json`. MIDI i `record-midi.json`.

## 8. LV2-plugins — källor

| Källa | Exempel |
|-------|---------|
| PiPedal / TooB | NAM, Cab IR, File Player, Delay, Reverb |
| Ubuntu / apt | calf-plugins, övriga LV2 |
| ToneGrid | NAM-pedaler, amps, IR (läses, kopieras vid behov) |
| Egna | plugin-images.json, fritt installerade LV2 |

## 9. Filer och mappar (produktion)

| Sökväg | Innehåll |
|--------|----------|
| `/opt/t3k-downloader` | Byggd Node-app |
| `/etc/t3k-downloader` | config, TLS, **docs** (denna dokumentation) |
| `/var/lib/t3k-downloader` | tokens, backing, plugin-images, record-session |
| `/var/pipedal/audio_uploads` | NAM, IR, tracks, thumbnails |

## 10. Relaterade dokument

- `docs/how-it-works.md` (engelska, utvecklardetaljer)
- `docs/manual.sv.md` / `docs/manual.md` (användarmanual)
- `docs/install-on-pipedal.md` (installation)

---

*T3K-pipedal-downloader — systemdokumentation.*