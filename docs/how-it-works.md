# How it works

- [Overview](#overview)
- [Signing in](#signing-in)
- [Browsing and installing](#browsing-and-installing)
- [Rig preview: playing a capture through your rig](#rig-preview-playing-a-capture-through-your-rig)
- [Search by sound](#search-by-sound)
- [Creators](#creators)
- [Test play in the browser](#test-play-in-the-browser)
- [The installable app](#the-installable-app)
- [Remote access](#remote-access)
- [Files and folders](#files-and-folders)

## Overview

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
2. switches PiPedal to its own preset, **TONE3000 Preview** (TooB File Player → TooB Neural Amp Modeler). It creates the preset in the current bank the first time, and repairs it if its blocks are missing or out of order;
3. downloads the capture into `NeuralAmpModels/.t3k-preview/` (the most recent 20 are kept) and loads it into the preset's Neural Amp Modeler;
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
    subgraph preset["PiPedal preset: TONE3000 Preview"]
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

Thick arrows are audio; dashed arrows are commands and downloads.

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
    subgraph preset["PiPedal preset: TONE3000 Preview"]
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

The preview preset has no cab IR. If PiPedal feeds a guitar amp and speaker, the speaker is the cabinet, so amp-only captures sound most natural; the app says so under the bar, and warns about captures that include a cabinet and about cab IR blocks after the NAM. Through a full-range (FRFR) speaker or headphones, captures that include a cabinet sound right, while amp-only captures need a cab IR.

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
