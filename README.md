# TONE3000 downloader for PiPedal

A web app that runs on your [PiPedal](https://github.com/rerdavies/pipedal) machine and connects it to [TONE3000](https://www.tone3000.com), the community library of NAM captures and cab IRs. Browse and search TONE3000 from your phone or PC, try a capture through your real rig on PiPedal, and install it into PiPedal's folders with one click.

- **Browse and install.** Trending, Latest, Favorites, Downloaded, Created and Search tabs, filtered by NAM or IR and by gear type, plus TONE3000's own catalog browser. Pick the models you want and they are installed in the background into the same folders, with the same names and info cards, as PiPedal's built-in TONE3000 downloader uses.
- **▶ Rig: play a capture through your rig before you install it.** PiPedal switches to a preset of its own, loads the capture into TooB Neural Amp Modeler and switches back to your preset when you stop. Play your guitar through it, or one of TONE3000's DI clips.
- **Search by sound.** Pick a riff or upload a few seconds of guitar, and TONE3000's Tone2Vec finds the captures that sound closest. Each result can be played on the rig or installed straight away.
- **Creators.** Find TONE3000 creators by username or by most tones, downloads, favorites or models, then list their tones or search by sound among their captures only.
- **Test play in the browser** with TONE3000's NAM web player, using a DI clip or your guitar through the phone or PC's audio interface.
- **Installable app (PWA)** with its own icon and window, and **remote access** through a Cloudflare Tunnel.

Your TONE3000 sign-in stays on the PiPedal machine; the browser only talks to the downloader.

## Documentation

- [User manual](docs/manual.md): why use the app, connecting your PiPedal rig (with a Laney IRT-Studio as a worked example, photos included), trying captures with ▶ Rig, cab or no cab, searching by text, sound and creator, Browse TONE3000, and installing. Also [in Swedish](docs/manual.sv.md).
- [Install on PiPedal](docs/install-on-pipedal.md): requirements, installation, PiPedal settings, remote access, updating and troubleshooting.
- [How it works](docs/how-it-works.md): architecture, the ▶ Rig signal path, search by sound, and where files go.

## Quick install

On the PiPedal machine, with PiPedal 2.x installed:

1. Install Node.js (18.17 or newer), ffmpeg, and a C compiler with the LV2 headers. TooB File Player needs ffmpeg to play ▶ Rig's sample tracks, and the install builds the small T3K Stream tap plugin for Play's **Listen here**:

   ```bash
   sudo apt install nodejs npm ffmpeg build-essential lv2-dev
   ```

2. Allow PiPedal's TooB File Player to raise its thread priority. Without this, sample tracks never finish loading:

   ```bash
   sudo mkdir -p /etc/systemd/system/pipedald.service.d
   printf '[Service]\nLimitNICE=-20\n' | sudo tee /etc/systemd/system/pipedald.service.d/nice.conf
   sudo systemctl daemon-reload && sudo systemctl restart pipedald
   ```

3. Download `t3k-downloader.tgz` from the [latest release](https://github.com/uabhabm/t3k-pipedal-downloader/releases/latest) and copy it to the PiPedal machine.
4. Install it:

   ```bash
   tar -xzf t3k-downloader.tgz
   cd t3k-downloader && sudo bash deploy/install.sh
   ```

5. Add your TONE3000 publishable key (`t3k_pub_…`, from [TONE3000 settings](https://www.tone3000.com/settings)) to `/etc/t3k-downloader/config.json`, then run `sudo systemctl restart t3k-downloader`.
6. Open `https://<pipedal-host>.local:8095/`, accept the self-signed certificate and sign in with a TONE3000 sign-in code.

ffmpeg and step 2 are only needed for ▶ Rig's sample tracks (**Rig input: Sample**); playing your guitar through a capture works without them. The first install, and any install that changes the Stream tap plugin, restarts PiPedal so it finds the plugin, which interrupts the sound for a few seconds. The [install guide](docs/install-on-pipedal.md) covers each step and building from source.

## Development

```bash
npm install
$env:T3K_PUBLISHABLE_KEY="t3k_pub_..."     # bash: export T3K_PUBLISHABLE_KEY=t3k_pub_...
npm run dev
```

`npm run dev` starts the API server on port 8095 and the Vite dev server at <http://localhost:5173>, which proxies `/api` and `/callback`. When `/var/pipedal/audio_uploads` doesn't exist (for example on Windows), files go to `./data/audio_uploads`. For the popup sign-in in development, register `http://localhost:5173/callback` as a redirect URI.

`npm run build` builds the web app into `dist/web` and the server into `dist/server`. Pushing a tag such as `v0.2.0` makes GitHub Actions build `t3k-downloader.tgz` and attach it to a release.

## Configuration

Settings come from environment variables or a JSON file (`config.json` in the working directory, or the path in `T3K_CONFIG`; the installed service uses `/etc/t3k-downloader/config.json`). Environment variables win.

| Setting | Env var | Default |
| --- | --- | --- |
| `publishableKey` | `T3K_PUBLISHABLE_KEY` | (required) |
| `port` | `PORT` | `8095` |
| `host` | `HOST` | `0.0.0.0` |
| `redirectUri` | `T3K_REDIRECT_URI` | derived from the request host |
| `uploadsDir` | `PIPEDAL_UPLOADS_DIR` | `/var/pipedal/audio_uploads` |
| `dataDir` | `T3K_DATA_DIR` | `./data` |
| `namSubdir` / `irSubdir` | | `NeuralAmpModels` / `CabIR` |
| `requestsPerMinute` | | `90` |
| `tlsCert` / `tlsKey` | `T3K_TLS_CERT` / `T3K_TLS_KEY` | (HTTP when unset) |
| `pipedalUrl` | `PIPEDAL_WS_URL` | `ws://127.0.0.1:<port>/pipedal`, with PiPedal's port from `/var/pipedal/config/service.conf` (80 or 81) |
| `pipedalProxyPort` / `pipedalProxyHost` | `PIPEDAL_PROXY_PORT` / `PIPEDAL_PROXY_HOST` | `8096` / `127.0.0.1` (port `0` disables the PiPedal UI proxy) |
| `listenPort` | `T3K_LISTEN_PORT` | `47800`: the UDP port on 127.0.0.1 where PiPedal's T3K Stream tap sends Play's audio for **Listen here** |
| `toneGridDir` | `T3K_TONEGRID_DIR` | Empty: ToneGrid is looked for in `/usr/local/lib/vst3`, `/usr/lib/vst3`, `/usr/lib/tonegrid`, `/opt/tonegrid` and `~/.vst3` (its amps fill the Curated amps tab; see [Install on PiPedal](docs/install-on-pipedal.md#curated-amp-library)) |
| `curatedDir` | `T3K_CURATED_DIR` | Empty: use ToneGrid's amps (or `./jam/PLAY/Amps` in development). Set it to use your own amp library folder instead |
| `pluginImagesDir` | `T3K_PLUGIN_IMAGES_DIR` | `<dataDir>/plugin-images`: pictures of PiPedal plugins for the Play tab (see [How it works](docs/how-it-works.md#plugin-pictures)) |
| `ytDlpPath` / `ffmpegPath` | `T3K_YTDLP` / `T3K_FFMPEG` | `yt-dlp` / `ffmpeg` on the `PATH` (for the Backing tracks tab, and ffmpeg for the Record tab; see [Install on PiPedal](docs/install-on-pipedal.md#backing-tracks)) |

## Security

Like PiPedal itself, the web UI has no login of its own. Anyone who can reach port 8095 can browse with your TONE3000 session, install models and switch PiPedal's presets. Keep it on your home network, or put it behind Cloudflare Access (see the install guide). Set `host` to `127.0.0.1` if only a local reverse proxy should reach it.

## Layout

```
server/            Express backend (TypeScript)
  auth.ts          Device-code and PKCE redirect sign-in flows
  t3kClient.ts     Token storage and refresh, rate-limited authenticated fetch
  downloader.ts    Download queue; writes into PiPedal's folders; library index
  audition.ts      Model file proxy (with cache) and installed-IR listing for the browser player
  pipedal.ts       PiPedal websocket client: the TONE3000 Play preset behind ▶ Rig
  play.ts          Play tab: the Play preset's pedals, amp, effects and cabinet; Library rigs; save as preset
  tonegridGear.ts  ToneGrid's NAM pedal captures and cabinet IRs
  audioSearch.ts   Search by sound: upload, Tone2Vec embedding, similar models
  pipedalProxy.ts  Serves PiPedal's web UI through an HTTPS tunnel hostname
  readme.ts        PiPedal-compatible README.md generator
  safeFilename.ts  PiPedal's filename encoding
web/               React UI (Vite), PWA manifest, icons and service worker
deploy/            systemd unit, install script, example config
.github/workflows/ Build, and release packaging on version tags
```

## TONE3000 terms

This is an independent integration built on the [TONE3000 API](https://www.tone3000.com/api). Read the API terms before you publish or distribute it: independent developers must follow TONE3000's design requirements and cross-promotion guidelines. The UI follows the required layout (partnership splash, tone cards with image, gear, format and creator, and a persistent Browse TONE3000 button) and shows the TONE3000 name as text; use the official logo assets if you distribute it.

## Acknowledgements

- [PiPedal](https://github.com/rerdavies/pipedal) and [ToobAmp](https://github.com/rerdavies/ToobAmp) by Robin Davies (MIT). The filename encoding and the tone info cards mirror PiPedal's own TONE3000 downloader, so files land where PiPedal expects them.
- [neural-amp-modeler-wasm](https://github.com/tone-3000/neural-amp-modeler-wasm), TONE3000's NAM web player and DI clips.
- [radzionc/guitar](https://github.com/radzionc/guitar) by Radzion Chachura (MIT): the guitar theory views on the Backing tracks tab, with their scale patterns, CAGED shapes, triads and song list. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE)
