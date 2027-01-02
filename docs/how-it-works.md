# How it works

- [Overview](#overview)
- [Signing in](#signing-in)
- [Browsing and installing](#browsing-and-installing)
- [Rig preview: playing a capture through your rig](#rig-preview-playing-a-capture-through-your-rig)
- [Curated amps](#curated-amps)
- [Backing tracks](#backing-tracks)
- [Search by sound](#search-by-sound)
- [Creators](#creators)
- [Test play in the browser](#test-play-in-the-browser)
- [The installable app](#the-installable-app)
- [Remote access](#remote-access)
- [Files and folders](#files-and-folders)

## Overview

**System documentation (Swedish)** with signal-path and architecture diagrams: open **System** in the web app or `/docs/system/` (files installed under `/etc/t3k-downloader/docs/` on the Pi).

The downloader is a small Node.js server that runs on the PiPedal machine, next to PiPedal. Its web app opens in any browser on your network. The browser only ever talks to this server; the server talks to TONE3000, writes files into PiPedal's folders and controls PiPedal over PiPedal's own websocket, the same connection PiPedal's web UI uses.

```mermaid
flowchart LR
  subgraph device["Phone or PC"]
    UI["Web app or installed app"]
  end
  subgraph box["PiPedal machine"]
    SRV["t3k-downloader<br/>Node.js, port 8095"]
    PP["pipedald<br/>PiPedal"]
    FS[("/var/pipedal/audio_uploads")]
  end
  T3K["TONE3000 API"]
  UI -->|"HTTPS"| SRV
  SRV -->|"REST, with your sign-in"| T3K
  SRV -->|"websocket"| PP
  SRV -->|"models, IRs, info cards"| FS
  FS -->|"loaded by"| PP
```

## Signing in

The app uses TONE3000's OAuth sign-in with the publishable key from the config. You can sign in two ways:

- **With a code** (OAuth device flow): the app shows a code, you enter it on tone3000.com from any phone or PC, and the server picks up the approval. It needs no redirect URI, so it suits a headless PiPedal box.
- **With a popup** (OAuth redirect with PKCE): TONE3000 opens in a popup and redirects back to the server's `/callback`.

The tokens are stored on the server only (`tokens.json` in the data directory, readable only by the service) and refreshed automatically. The browser never sees them: every TONE3000 request goes through the server, which only forwards the read-only endpoints the app uses, plus favorites. Requests are rate limited to stay under TONE3000's 100 requests per minute, with retries on HTTP 429.

## Browsing and installing

The tabs (Trending, Latest, Favorites, Downloaded, Created, Search) list TONE3000 tones, filtered by format (NAM or IR) and gear type. Search can also be limited to one [creator](#creators). **Browse TONE3000** opens TONE3000's own catalog browser (its Select flow); the tone you pick opens in the app.

When you install models, the server downloads them in a background queue and writes them where PiPedal's own TONE3000 downloader would:

- NAM models go to `NeuralAmpModels/<tone title>/` and IRs to `CabIR/<tone title>/` under `/var/pipedal/audio_uploads`. These are the folders TooB Neural Amp Modeler and TooB Cab IR browse.
- Folder and file names use PiPedal's percent-encoding, so a tone installed here lands in the same folder as the same tone installed from inside PiPedal.
- Each tone folder gets a PiPedal-style `README.md`, and the tone image goes to `tone3000_thumbnails/`, so PiPedal's file browser shows the same info card.
- NAM A2 models are installed by default (PiPedal 2.0 and newer); A1 can be chosen per tone.

The **On PiPedal** tab lists the tones installed by this app. Tones you delete in PiPedal's file browser disappear from it.

## Rig preview: playing a capture through your rig

**▶ Rig** next to a model plays that capture through PiPedal, so you hear it through your own interface, amp and speaker before you install it. In neither mode does audio travel to TONE3000 or to the browser: the audio stays inside PiPedal, and only files are downloaded.

When you press ▶ Rig, the server:

1. checks that PiPedal's current preset has no unsaved changes, because switching presets would lose them;
2. switches PiPedal to its own preset, **TONE3000 Play** (TooB File Player → pedals → TooB Neural Amp Modeler → effects → TooB Cab IR → TooB File Player for [backing tracks](#backing-tracks); see [Play tab](#play-tab)). It creates the preset in the current bank the first time, renames a **TONE3000 Preview** preset from older versions, and repairs it if its fixed blocks are missing or out of order, keeping the pedals and effects;
3. downloads the capture into `NeuralAmpModels/.t3k-preview/` (the most recent 20 are kept, plus any the preset still uses) and loads it into the amp, the last Neural Amp Modeler;
4. with **Rig input: Sample**, also loads a DI clip into the File Player and starts it.

**Stop and return to …** stops the clip and switches PiPedal back to the preset you had loaded. Your own presets are never edited. Preview captures are not installed: they have no info card, don't appear under **On PiPedal**, and are deleted as newer previews replace them. Press **Install** to keep one.

### Rig input: Guitar

You play live through the capture. The File Player passes your guitar straight through.

```mermaid
flowchart LR
  subgraph net["Internet"]
    T3K["TONE3000 API"]
  end
  subgraph box["PiPedal machine"]
    DL["t3k-downloader"]
    CAP[("NeuralAmpModels/.t3k-preview<br/>capture .nam")]
    subgraph preset["PiPedal preset: TONE3000 Play"]
      FP["TooB File Player<br/>(passes the guitar through)"]
      NAM["TooB Neural Amp Modeler<br/>(the capture)"]
    end
  end
  APP["Web app: ▶ Rig"]
  GTR["Guitar"] ==> IN["Audio interface input"]
  IN ==> FP ==> NAM ==> OUT["Audio interface output"] ==> AMP["Amp or speaker"]
  APP -.->|"play request"| DL
  DL -.->|"download capture"| T3K
  DL -.->|"save"| CAP
  DL -.->|"websocket: switch preset,<br/>load capture"| NAM
  CAP -.-> NAM
```

Thick arrows are audio; dashed arrows are commands and downloads. The diagrams leave out the pedals, effects and cabinet of the [Play tab](#play-tab).

### Rig input: Sample

The File Player plays one of TONE3000's DI clips through the capture; your guitar is still mixed in. The clips come from TONE3000's [neural-amp-modeler-wasm](https://github.com/tone-3000/neural-amp-modeler-wasm) repository and are downloaded once each. This mode needs ffmpeg and a PiPedal setting, see the [install guide](install-on-pipedal.md#5-pipedal-settings-for--rig-sample-tracks).

```mermaid
flowchart LR
  subgraph net["Internet"]
    T3K["TONE3000 API"]
    GH["GitHub: TONE3000 DI clips"]
  end
  subgraph box["PiPedal machine"]
    DL["t3k-downloader"]
    CAP[("NeuralAmpModels/.t3k-preview<br/>capture .nam")]
    CLIP[("shared/audio/Tracks/.t3k-samples<br/>DI clip")]
    subgraph preset["PiPedal preset: TONE3000 Play"]
      FP["TooB File Player<br/>(plays the clip)"]
      NAM["TooB Neural Amp Modeler<br/>(the capture)"]
    end
  end
  APP["Web app: ▶ Rig / ▶ Play sample"]
  CLIP ==> FP
  GTR["Guitar (optional)"] -.-> IN["Audio interface input"] -.-> FP
  FP ==> NAM ==> OUT["Audio interface output"] ==> AMP["Amp or speaker"]
  APP -.->|"play request + clip"| DL
  DL -.->|"download capture"| T3K
  DL -.->|"download clip"| GH
  DL -.->|"save"| CAP
  DL -.->|"save"| CLIP
  DL -.->|"websocket: switch preset, load capture,<br/>load clip, play"| FP
  CAP -.-> NAM
```

### Which captures suit your rig

The Play preset's TooB Cab IR is created switched off. If PiPedal feeds a guitar amp and speaker, the speaker is the cabinet, so amp-only captures sound most natural; the app says so under the bar, and warns about captures that include a cabinet and about cab IR blocks after the NAM. Through a full-range (FRFR) speaker or headphones, captures that include a cabinet sound right, while amp-only captures need a cab IR.

## Curated amps

The **Curated amps** tab lists the factory amp captures of [ToneGrid](https://www.tonegrid.net/), read in place from wherever ToneGrid is installed on the PiPedal machine; the app ships none of them and keeps no copy. `server/tonegrid.ts` looks for a `PLAY/Amps` folder in ToneGrid's resources in `toneGridDir` (when set), then the VST3 bundle in `/usr/local/lib/vst3` and `/usr/lib/vst3`, the application in `/usr/lib/tonegrid`, `/opt/tonegrid`, and each user's `~/.vst3`. It reads the version from the bundle's `moduleinfo.json`.

The server looks again every 10 seconds, and `/api/status` reports `curatedAvailable`, so the tab, and **Change amp** in the backing-track player, appear only while ToneGrid is there. Amps and captures get IDs from their category, folder and file names, so they stay the same across ToneGrid updates as long as ToneGrid keeps those names. Playing a capture copies only that file into the preview folder, as for any tone, because PiPedal loads models only from its own upload folders. Setting `curatedDir` replaces ToneGrid with a folder of your own in the same layout.

## ToneBank library

The **Library** tab lists ToneGrid's bundled preset banks next to `PLAY/Amps` inside the ToneGrid resources folder: **ToneBank** (`Presets/ToneBank/tonebank.json`, song presets) and **Classic Tones** (`Presets/ClassicTones/classic-tones.json`). The app reads those files in place and does not copy presets.

Each entry is a full ToneGrid rig in JSON (pedals, rack FX, amp and IR by content hash). **▶ Rig** rebuilds as much of it as PiPedal can play in the Play preset; see [Play tab](#play-tab). When **Change amp** led to the Library, ▶ Rig only swaps the amp capture.

Preset metadata often lists **TONE3000** URLs in `dependencies[].attribution` (and factory amps ship `.tonegrid-tone3000.json` with `url` and `tone_id`). The Library tab turns those into in-app links to open a tone in the downloader. User presets under `~/Documents/ToneGrid/Presets` (`.tonexrig`) are not scanned in v1.

`/api/status` reports `tonebankAvailable` when `tonebank.json` is readable. First load builds a SHA-256 index of every factory `.nam` file under `PLAY/Amps` so ToneBank hashes resolve reliably.

## Play tab

The **Play** tab edits the TONE3000 Play preset as a rig. `server/play.ts` reads the pedalboard over PiPedal's websocket and splits it by position: the hidden sample File Player, any number of blocks before the amp (`pre`), the amp (the last Neural Amp Modeler), any number of blocks after it (`post`), the TooB Cab IR (`cab`) and the hidden backing-track File Player. For every block it sends the plugin's control metadata from PiPedal's plugin list (range, units, logarithmic scale, toggles and enumerations), so the web page draws the controls as PiPedal does.

- **Adding, removing and moving** a block rebuilds the pedalboard with `updateCurrentPedalboard` and saves the preset.
- **Knobs** send `previewControl` while dragging and `setControl` plus `saveCurrentPreset` on release. On/off uses `setPedalboardItemEnable`.
- **Files** (a NAM capture, a cabinet IR or a convolution reverb impulse) are set with `setPatchProperty`. Files must be under PiPedal's upload folders, so ToneGrid pedal captures are copied to `NeuralAmpModels/.t3k-play/pedals/` and cabinet IRs to `CabIR/.t3k-play/`.

**Meters** show the rig's input (**IN**, on the wire between the guitar and the first block) and PiPedal's output (**OUT**, on the wire into the cabinet) like PiPedal's pedalboard view does. IN is the output of the hidden sample File Player (the status's `inputMeter`), which passes the guitar through and carries a sample or guitar track while one plays; without that player it is PiPedal's input (-2). `/api/play/meters?input=<id>` is a WebSocket, not an HTTP stream, because browsers allow only six HTTP/1.1 connections per site and a stream held by each Play tab left the app's other requests waiting or failing. For each connected page it opens its own PiPedal websocket, sends `hello`, subscribes to `addVuSubscription` for that block and the pedalboard's output (-3), and forwards each `onVuUpdate` (about 29 a second) as `{id, stereo, l, r}`, with peak levels where 1 is full scale. The page connects only while Play is shown in a foreground tab and PiPedal is on the Play preset, reconnects when `inputMeter` changes, and retries after 3 s if the connection drops. `web/src/components/VuMeter.tsx` draws the levels with PiPedal's scale (-35 to +6 dB, green up to -12 dB, yellow up to 0 dB, red above), and a peak marker that holds for 2 s and then falls 20 dB a second.

### Listening in the browser

**Listen here**, in the Play tab's header, plays the rig in the browser (a phone or laptop) instead of through the rig's speaker, about 0.3 s late. The USB output is muted meanwhile.

- **The tap.** PiPedal has no audio stream of its own, so the app brings a small LV2 plugin, `lv2/t3k-stream-tap` (URI `urn:t3k-pipedal:stream-tap`). `deploy/install.sh` builds it on the PiPedal machine, installs it in `/usr/local/lib/lv2/t3k-stream-tap.lv2/` and restarts PiPedal when it changed. The Play preset gets it as its last block, hidden from the chain and from Add plugin. It passes the audio through. While its `active` control is on, it copies the audio into a lock-free ring buffer, and a worker thread sends it as 16-bit PCM UDP datagrams (at most 256 frames each) to `127.0.0.1:<listenPort>` (47800). Its `mute` control silences its output, which is the rig's output.
- **The server.** `server/listen.ts` receives the datagrams and forwards them unchanged to each browser on the `/api/play/listen` WebSocket. It drops them for a browser that falls more than about 1.3 s behind. When the first browser connects it turns `active` and `mute` on with PiPedal's `previewControl`, which doesn't change the saved preset. A saved Play preset therefore always has the tap off, and so does a pedalboard reload. If no audio arrives for 2.5 s while someone listens (for example after a reload), it turns them on again. When the last browser stops it turns both off: at once after **Stop listening**, or 10 s after a dropped connection, so a reconnecting phone keeps the speaker quiet. At startup it turns a tap left on by a crash off. `POST /api/play/listen/stop` stops every listener, and the Play tab offers it as **Unmute speaker** while another browser listens.
- **The browser.** `web/src/listenWorklet.ts` creates the AudioContext in the click, which browsers require, and plays the datagrams in an AudioWorklet. The worklet buffers 0.25 s before it starts. It skips ahead when more than 0.6 s is waiting and plays silence when it runs dry, then buffers again. It resamples when the browser's output rate differs from PiPedal's, nudging the rate by up to 0.3 % to keep the buffer near 0.25 s despite the two clocks' drift. AudioWorklets need a secure page, so this works over the app's HTTPS (or on localhost). The volume slider is remembered in the browser.

`server/tonegridGear.ts` reads ToneGrid's `PLAY/Pedals/*/module.json` for its NAM pedals (each capture with label, file and SHA-256, and the pedal's picture) and `PLAY/Cabinets/catalog.json` for its cabinet IRs and the IR it recommends for each amp.

### Plugin pictures

PiPedal plugins with a picture are shown in a grid like the ToneGrid pedals when adding a block, and with the picture on their card; the rest are listed with PiPedal's type icon. `server/pluginImages.ts` takes the picture from `pluginImagesDir` (`<dataDir>/plugin-images`, so `/var/lib/t3k-downloader/plugin-images` when installed), where `plugin-images.json` maps plugin URIs to PNG, JPEG, WebP or SVG files in the same folder:

```json
{ "https://dusk-audio.github.io/plugins/tape-echo": "tape-echo-2.png" }
```

The file is read again when it changes, so adding a picture needs no restart. A plugin that isn't listed but has a MOD GUI shows its `modgui:thumbnail`, fetched from PiPedal's `/resources/_/thumbnail?ns=<uri>`. Pictures are served at `/api/play/plugins/<id>/image`, where the id is the plugin URI in base64url. The grid shows a picture up to 72 pixels high, so an upright picture (a pedal's face, or a section of a wide panel) works best.

Calf plugins are listed with the category icons of Calf's manual (`/usr/share/doc/calf/images/icons`: synthesizer, modulation, delay, dynamics, filters, distortion and tools) instead of PiPedal's type icons, with each plugin in the category the manual gives it. `server/calfIcons.ts` holds that list and serves the icons at `/api/play/icons/calf/<category>`. Without the manual they keep PiPedal's icons.

Loading a Library preset maps the ToneGrid rig to the Play preset:

| ToneGrid | Play preset |
| --- | --- |
| Pedals in `sound.layout` order whose model is a NAM capture (by SHA-256) | Neural Amp Modeler blocks before the amp, with the pedal's input and output levels |
| Algorithmic pedals (compressor, boost), graphic EQ | Not loaded; listed as not available |
| Amp (by SHA-256, through Curated amps) | The amp's capture, with `gainDb` and `volumeDb` as Input and Output |
| `fx.delay`, `fx.reverb`, `fx.chorus`, `fx.mod` (chorus or flanger) | TooB Delay, TooB Freeverb, TooB CE-2 Chorus, TooB BF-2 Flanger, in ToneGrid's order (modulation, delay, reverb) |
| `fx.compressor`, `fx.eq` | Not loaded; listed as not available |
| Cabinet (by SHA-256, or ToneGrid's recommendation for the amp) | The Cab IR's impulse file; the Cab IR's on/off state is kept |

**Save as preset…** copies the preview captures the rig uses to `NeuralAmpModels/.t3k-play/saved/`, points the blocks at the copies, and calls PiPedal's `saveCurrentPresetAs` in the current bank after the current preset. PiPedal stays on TONE3000 Play.

The **Pedalboards** tab lists those saved rigs, and under **PiPedal presets** the other presets in PiPedal's current bank, read from its saved bank file: not this app's own presets, nor those with the name of a saved rig. Their blocks are shown in signal order, with the last Neural Amp Modeler as the amp. **Load in PiPedal** switches PiPedal to the preset with `loadPreset`, unless the loaded preset has unsaved changes; the Play rig doesn't change.

## Backing tracks

The **Backing tracks** tab keeps a collection of YouTube backing tracks on the server and plays them through the preview preset's second File Player, after the Neural Amp Modeler. TooB File Player outputs its input plus its file, each with its own level, so the second player passes the amp sound through and adds the backing track unprocessed.

```mermaid
flowchart LR
  subgraph net["Internet"]
    YT["YouTube"]
  end
  subgraph box["PiPedal machine"]
    DL["t3k-downloader<br/>+ yt-dlp, ffmpeg"]
    TRK[("shared/audio/Tracks/Backing tracks<br/>track .flac")]
    subgraph preset["PiPedal preset: TONE3000 Play"]
      FP["TooB File Player<br/>(passes the guitar through)"]
      NAM["TooB Neural Amp Modeler<br/>(the capture)"]
      BT["TooB File Player<br/>(guitar + backing track)"]
    end
  end
  APP["Web app: Backing tracks"]
  MIDI["MIDI controller"]
  GTR["Guitar"] ==> IN["Audio interface input"] ==> FP ==> NAM ==> BT ==> OUT["Audio interface output"] ==> AMP["Amp or speaker"]
  TRK ==> BT
  APP -.->|"add link, play, pause, seek"| DL
  DL -.->|"download audio, thumbnail"| YT
  DL -.->|"cut Start to End, save"| TRK
  DL -.->|"websocket: load track, play,<br/>levels, MIDI bindings"| BT
  MIDI -.->|"Play / Pause, Back to start, Pause"| BT
```

1. **Adding:** the server reads the video id and an optional `t=` start from the link, gets the title from YouTube's oEmbed endpoint and caches the thumbnail. A single background queue then downloads the best audio stream with yt-dlp (kept, so editing Start or End doesn't download again) and cuts the part from Start to End with ffmpeg into a FLAC file, with the thumbnail as cover art.
2. **Playing:** the server switches to the preview preset as ▶ Rig does, adding the backing player if the preset is from an older version (the existing blocks and their settings are kept), loads the FLAC file and starts it. The tab polls the player's state, position and length once a second while it plays.
3. **Transport:** Play/Pause, Pause and Stop are the File Player's own trigger controls, and the position bar sets its `seek` property. Restart is Stop followed by Play once the file is cued.
4. **MIDI:** **Learn** asks PiPedal to report the next MIDI message, then stores it as a MIDI binding on the backing player's trigger in the preview preset and saves the preset. PiPedal handles the switch itself from then on, so it works without the app.

### Guitar theory

The **Guitar theory** card on the same tab runs in the browser, except for finding backing tracks for its songs. Its five views (Notes, Scales, CAGED, Triads and Songs), the scale patterns, CAGED shapes and templates, triads, fret spacing and song list are adapted from [radzionc/guitar](https://github.com/radzionc/guitar) (MIT, see [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)) and live in `web/src/theory/` and `web/src/components/theory/`. Long form, the full-scale overlay, interval labels and the track's key are this app's own additions.

Each view has a hash link such as `#/scales/pentatonic/e/minor`, `#/caged/chords/major/c` or `#/triads/4/c`. Opening one switches the app to the Backing tracks tab and opens the card there; while the card is open, the address follows the view with `history.replaceState`, so the browser history doesn't fill up. The current view, settings, open song topics and learned songs are kept in the browser's local storage, per device.

**Find backing track** on a song asks the server to search YouTube with `yt-dlp --flat-playlist "ytsearch6:<song> <artist> backing track"`, which lists videos without downloading anything. Picking one adds it to the collection as above, with the song's id stored on the track (`song` in `tracks.json`), and the tab plays it as soon as its status turns ready. A song shows the track that carries its id; picking another version moves the id to the new track.

## Record

The **Record** tab records two guitar parts over a backing track with PiPedal's own plugins. It keeps every guitar as a dry track and plays it back through its own Neural Amp Modeler, so amps can change after recording and nothing has to be rendered.

```mermaid
flowchart LR
  subgraph box["PiPedal machine"]
    APP["t3k-downloader<br/>(server/recorder.ts)"]
    TRK[("Tracks/.t3k-record<br/>guitar1-N.flac, guitar2-N.flac")]
    REC[("Audio Recordings<br/>rec-….wav")]
    subgraph preset["PiPedal preset: TONE3000 Record"]
      RI["TooB Record Input<br/>(dry input)"]
      subgraph split["Split, L/R mode"]
        P1["File Player: Guitar 1"] ==> N1["Neural Amp Modeler: Guitar 1 amp"]
        P2["File Player: Guitar 2"] ==> N2["Neural Amp Modeler: Guitar 2 amp"]
      end
      BT["File Player: Backing track"]
    end
  end
  GTR["Guitar"] ==> RI ==> P1
  RI ==> P2
  N1 ==> BT
  N2 ==> BT
  BT ==> OUT["Output"]
  RI -.->|"saves each pass"| REC
  REC -.->|"ffmpeg splice"| APP
  APP -.->|"new track"| TRK
  TRK -.-> P1
  TRK -.-> P2
  MIDI["MIDI footswitches"] -.->|"PiPedal MIDI listener"| APP
```

1. **The preset:** the server builds TONE3000 Record from scratch the first time and saves it in the current bank. The split runs in L/R mode, which with a mono input feeds the input to both chains and mixes them by the split's two volumes, used for the guitar levels and mutes. Each guitar player passes the input through only while its guitar is armed (`volIn` 0 dB, otherwise −40 dB, which is off), so you hear your guitar through the armed guitar's amp. Blocks are found by plugin and title, so blocks the user adds are kept, and missing ones are put back.
2. **A pass:** TooB File Player plays from the start of its file after a seek, so the three File Players don't seek. At the cursor 0 they're rewound with Stop. Elsewhere, each gets a copy of its track cut by ffmpeg to start at the cursor (prepared in the background when the cursor moves). Play or Record waits until all three are cued, then starts them and TooB Record Input in one burst of websocket messages, so they start in the same audio cycle or close to it. The recorder runs for the whole pass; punch-in and punch-out times are taken from the server clock relative to the start. While a take is open, the armed guitar's player mutes its file, so the old take isn't heard under the new one.
3. **Keeping a take:** on Stop, the server stops everything, waits until TooB Record Input has written its file (it reports the path in its `audioFile` property, which PiPedal stores in the pedalboard), and splices the punched parts into the guitar's track in one ffmpeg run. Every part is cut by sample number (`atrim start_sample/end_sample`, padded with `apad whole_len`), with 4 ms fades at the joins, so the track keeps its exact length and later parts stay in time. The capture part is taken from the recording shifted by the round-trip latency: (buffers + 1) × buffer size ÷ sample rate + 1.5 ms for the converters, from PiPedal's audio settings, unless set by hand. The new track gets a new file name, which makes PiPedal load it; the previous file is kept for one level of undo, and the pass's recording is deleted.
4. **Amps:** **Change amp** copies the chosen curated capture to `NeuralAmpModels/.t3k-record/`, so the ▶ Rig preview's cleanup can't remove it, and loads it into that guitar's Neural Amp Modeler.
5. **Footswitches:** the server keeps a websocket open to PiPedal with `listenForMidiEvent`, which reports every note-on and control change from PiPedal's MIDI input, and reconnects when PiPedal restarts. **Learn** stores the next message as the action's trigger and watches for a release (value 0) within 1.5 s, which marks a momentary switch: those act only on the press, latching switches on every message. Bindings are kept in `record-midi.json` and act only while PiPedal is on TONE3000 Record.

The session (backing track, cursor, armed guitar, tracks, takes, levels and the preset to return to) is kept in `record-session.json`, so a recording survives restarts and can be continued from any device.

## Search by sound

The **Search by sound** tab uses TONE3000's [search by audio](https://www.tone3000.com/blog/search-by-audio-tone2vec). Its Tone2Vec model describes how a recording sounds in 128 numbers, independent of the notes played, and TONE3000 returns the NAM A2 captures whose numbers are closest.

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as t3k-downloader
  participant T as TONE3000 API
  B->>S: get a riff (or pick a file)
  Note over B: decode, mix to mono,<br/>resample to 48 kHz, 24-bit WAV
  B->>S: POST /api/audio-search/embed (WAV)
  S->>T: POST /uploads
  S->>T: PUT the WAV to the upload URL
  S->>T: POST /embeddings
  T-->>S: Tone2Vec vector (128 numbers)
  S-->>B: vector
  B->>S: POST /api/audio-search/similar (vector, filters)
  S->>T: POST /models/similar
  T-->>S: up to 25 captures with their tones
  S-->>B: results: ▶ Rig, Install, Details
```

- **What to search with:** one of the six riffs from TONE3000's blog post, or your own recording of a guitar or bass on its own, 2 to 60 seconds. Amp, cab and effects in the recording count as part of the tone. TONE3000 stores every recording you upload, so each riff is uploaded only once per session.
- **Filters:** gear type, such as **Amp only** (TONE3000's Amp Only filter, captures without a cabinet, for playing through a real amp and speaker or a cab IR), and popular tones only (a TONE3000 trending score of at least 0.5, as TONE3000's Related Tones uses). Changing a filter searches again with the same vector, without uploading again. The app remembers both filters on each device.
- **Results:** each has a similarity score (1 is identical; TONE3000 says a capture's closest match by another creator scores about 0.88, and a random pair about 0.1), **▶ Rig**, **Install** for just that capture, and **Details** for the whole tone. For a riff, the app offers the DI clip TONE3000's demo plays its results through as the rig's sample.
- The riff list comes from `https://www.tone3000.com/labs/audio-search.json`, the data behind the blog post rather than a documented API. The server caches the list and the riff audio in its data directory.

## Creators

The **Creators** tab lists TONE3000 creators with public content, from TONE3000's `GET /users`. Search by username, or sort by most tones, downloads, favorites or models; TONE3000 returns ten creators per page, so **Load more** fetches the next ten.

Each creator has two shortcuts:

- **Tones** opens Search limited to that creator (`creators=<username>` on TONE3000's tone search), still filtered by format, architecture and gear, and combinable with a search term and sort order.
- **Search by sound** limits Search by sound to that creator's captures, for example to find the capture from a creator you trust that sounds closest to a riff.

The limit shows as an **Only @username** chip in Search and Search by sound; ✕ removes it, and Search by sound then searches again with the same recording. **More from this creator** in a tone's details does the same as Tones.

## Test play in the browser

The tone view also has TONE3000's own NAM web player ([neural-amp-modeler-wasm](https://github.com/tone-3000/neural-amp-modeler-wasm)), which runs the capture inside the browser on your phone or PC. PiPedal isn't involved.

- **Sample** plays one of TONE3000's 34 guitar and bass DI clips through the capture.
- **Plug in and play** and **Live rig** run your guitar through the capture live, using the phone or PC's audio interface. Live rig sets up the input, gain and output once for the whole page. Output selection needs Chrome or Edge.
- A **cab IR** can be added: TONE3000's demo cabs or any IR installed on PiPedal, with "None (real cab)" for playing into a real cabinet.
- It runs NAM A2 models, and needs HTTPS (or localhost), because browsers only allow audio worklets and guitar input on secure pages.

Compared with ▶ Rig, the browser player adds noticeably more latency, and you hear the phone or PC's output instead of your PiPedal rig.

## The installable app

The web app is a Progressive Web App: a manifest and icons let browsers install it with its own icon and window, and a service worker caches the app itself (page, scripts, styles and the NAM player's WebAssembly). The app then starts quickly, and when the PiPedal machine is off it shows its own "Cannot reach the downloader server" message. API calls are never cached, and a new version is picked up the next time the app opens while the server is reachable.

When the app runs as an installed app, TONE3000's sign-in popup can open in a separate browser tab. The callback page broadcasts the result to the app, and the app also checks the sign-in again when you switch back to it.

## Remote access

Through a Cloudflare Tunnel hostname, the whole app works away from home, including ▶ Rig: the browser sends commands to the server, and the server talks to PiPedal locally. The server trusts the `X-Forwarded-Proto` header from local proxies such as `cloudflared`, so the OAuth redirect address stays correct behind the tunnel.

The server also runs a small proxy for PiPedal's own web UI on `127.0.0.1:8096`. PiPedal's web client always connects to `ws://<host>:<port>/pipedal`, which browsers block on HTTPS pages. The proxy points PiPedal at the public hostname and injects a script that upgrades those connections to `wss://` and `https://`.

## Files and folders

| Path | What |
| --- | --- |
| `/opt/t3k-downloader` | The app |
| `/etc/t3k-downloader/config.json` | Configuration, including the publishable key |
| `/etc/t3k-downloader/cert.pem`, `key.pem` | Self-signed HTTPS certificate |
| `/var/lib/t3k-downloader/tokens.json` | Your TONE3000 sign-in |
| `/var/lib/t3k-downloader/pipedal-preview.json` | The current ▶ Rig preview and the preset to return to |
| `/var/lib/t3k-downloader/audio-search/` | Cached search riffs |
| `/var/pipedal/audio_uploads/NeuralAmpModels/<tone>/` | Installed NAM models, with `README.md` info cards |
| `/var/pipedal/audio_uploads/CabIR/<tone>/` | Installed IRs |
| `/var/pipedal/audio_uploads/tone3000_thumbnails/` | Tone images for PiPedal's info cards |
| `/var/pipedal/audio_uploads/NeuralAmpModels/.t3k-preview/` | ▶ Rig preview captures (the most recent 20) |
| `/var/pipedal/audio_uploads/shared/audio/Tracks/.t3k-samples/` | DI clips for ▶ Rig's sample mode |
| `/var/pipedal/audio_uploads/shared/audio/Tracks/Backing tracks/` | Backing tracks, cut and ready to play |
| `/var/lib/t3k-downloader/backing/` | The backing-track collection (`tracks.json`), downloaded audio and thumbnails |
| `/var/lib/t3k-downloader/record-session.json`, `record-midi.json` | The Record tab's session and footswitches |
| `/var/pipedal/audio_uploads/shared/audio/Tracks/.t3k-record/` | Record's dry guitar tracks (the current one and one undo level per guitar) |
| `/var/pipedal/audio_uploads/NeuralAmpModels/.t3k-record/` | The amps of Record's two guitars |
| `/var/pipedal/audio_uploads/shared/audio/Audio Recordings/` | TooB Record Input's recordings; Record deletes each pass's file after splicing it |
| `/usr/local/lib/lv2/t3k-stream-tap.lv2/` | The T3K Stream tap plugin for Play's Listen here, installed by `deploy/install.sh` |
| `/usr/local/lib/vst3/ToneGrid.vst3/` | ToneGrid, installed separately; Curated amps reads `Contents/Resources/PLAY/Amps`; Library reads `Contents/Resources/Presets/ToneBank/tonebank.json` |
