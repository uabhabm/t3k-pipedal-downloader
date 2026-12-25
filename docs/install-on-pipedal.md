# Install on PiPedal

The downloader runs as a systemd service on the same machine as PiPedal, next to it on its own port (8095). It works on the systems PiPedal supports: Raspberry Pi OS and Ubuntu, on a Raspberry Pi or a PC.

- [1. Requirements](#1-requirements)
- [2. Get a TONE3000 API key](#2-get-a-tone3000-api-key)
- [3. Install](#3-install)
- [4. Configure and sign in](#4-configure-and-sign-in)
- [5. PiPedal settings for ▶ Rig sample tracks](#5-pipedal-settings-for--rig-sample-tracks)
- [6. Optional: remote access with Cloudflare Tunnel](#6-optional-remote-access-with-cloudflare-tunnel)
- [7. Optional: install as an app](#7-optional-install-as-an-app)
- [Update](#update) · [Uninstall](#uninstall) · [Troubleshooting](#troubleshooting) · [Build from source](#build-from-source)

## 1. Requirements

- **PiPedal 2.x**, installed and running. The install script checks for PiPedal's service account, `pipedal_d`. NAM A2 captures need PiPedal 2.0 or newer.
- **Node.js 18.17 or newer, with npm.** Check with `node --version`.
  - Raspberry Pi OS Bookworm, Ubuntu 24.04 and newer: `sudo apt install nodejs npm`.
  - Older systems, such as Ubuntu 22.04, ship an older Node.js. Install a current one from NodeSource:

    ```bash
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt install -y nodejs
    ```

- **Internet access** on the PiPedal machine during installation (npm installs two small runtime packages, Express and ws) and while you use the app.
- **ffmpeg** and a **PiPedal service setting**, only for ▶ Rig's sample tracks: `sudo apt install ffmpeg`, and `LimitNICE` as [step 5](#5-pipedal-settings-for--rig-sample-tracks) shows. The install script reminds you if either is missing.
- **yt-dlp** and ffmpeg, only for the Backing tracks tab; see [Backing tracks](#backing-tracks).

## 2. Get a TONE3000 API key

1. Sign in at TONE3000 and open [Settings → API Keys](https://www.tone3000.com/settings). Generate a key.
2. Copy the **publishable key** (`t3k_pub_…`). You don't need the secret key (`t3k_cs_…`); never put it in the config.
3. Optional: the popup sign-in and **Browse TONE3000** need a redirect URI. Add the address you open the app on, followed by `/callback`, for example `https://pipedal.local:8095/callback`. If you register no redirect URIs, TONE3000 accepts any. Sign-in with a code needs no redirect URI.

## 3. Install

### From a release

1. Download `t3k-downloader.tgz` from the repository's [latest release](https://github.com/uabhabm/t3k-pipedal-downloader/releases/latest). The repository is private, so download it in a browser where you are signed in to GitHub.
2. Copy it to the PiPedal machine, for example from a PC:

   ```bash
   scp t3k-downloader.tgz <user>@<pipedal-host>.local:
   ```

   If the repository is public, you can instead download it on the PiPedal machine itself:

   ```bash
   curl -LO https://github.com/uabhabm/t3k-pipedal-downloader/releases/latest/download/t3k-downloader.tgz
   ```

3. On the PiPedal machine, unpack it and run the install script:

   ```bash
   tar -xzf t3k-downloader.tgz
   cd t3k-downloader && sudo bash deploy/install.sh
   ```

The install script:

- copies the app to `/opt/t3k-downloader` and installs its runtime packages;
- creates `/etc/t3k-downloader/config.json` from the example, unless it already exists;
- creates a self-signed HTTPS certificate in `/etc/t3k-downloader/`, unless one exists. Browsers only allow the NAM player and guitar input on HTTPS pages;
- creates the data directory `/var/lib/t3k-downloader`, where your TONE3000 sign-in is stored (`tokens.json`, readable only by the service);
- installs and starts the `t3k-downloader` service. It runs as `pipedal_d`, so the files it installs belong to PiPedal and show up in PiPedal's file browser right away.

## 4. Configure and sign in

1. Add your publishable key:

   ```bash
   sudo nano /etc/t3k-downloader/config.json        # set "publishableKey": "t3k_pub_..."
   sudo systemctl restart t3k-downloader
   ```

   The other settings are listed in the [README](../README.md#configuration). The defaults suit a standard PiPedal installation.

2. Open `https://<pipedal-host>.local:8095/` on a phone or PC on the same network, for example `https://pipedal.local:8095/`. The browser warns about the self-signed certificate once; accept it to continue.
3. Choose **Continue with a sign-in code**, open the address shown on any phone or PC, sign in to TONE3000 and enter the code. The app signs in on its own when you approve.

You can now browse, install, and use ▶ Rig and **Search by sound**.

## 5. PiPedal settings for ▶ Rig sample tracks

▶ Rig with **Rig input: Guitar** works without changes. To play TONE3000's DI clips through a capture (**Rig input: Sample**), PiPedal's TooB File Player needs two things:

1. **ffmpeg**, which it uses to decode audio files:

   ```bash
   sudo apt install ffmpeg
   ```

2. **Permission to raise thread priority.** In PiPedal 2.0.111, TooB File Player's loader thread quits silently when it isn't allowed to change its priority, and the player then never finishes loading any file. Allow it:

   ```bash
   sudo mkdir -p /etc/systemd/system/pipedald.service.d
   printf '[Service]\nLimitNICE=-20\n' | sudo tee /etc/systemd/system/pipedald.service.d/nice.conf
   sudo systemctl daemon-reload && sudo systemctl restart pipedald
   ```

The first time you press ▶ Rig, the app creates a preset called **TONE3000 Play** in PiPedal's current bank (TooB File Player → TooB Neural Amp Modeler → TooB Cab IR, switched off → TooB File Player, the last one for backing tracks); the **Play** tab adds pedals and effects to it. A **TONE3000 Preview** preset from an older version is renamed. Your own presets are never changed. See [How it works](how-it-works.md#rig-preview-playing-a-capture-through-your-rig) for the signal path.

If PiPedal feeds a guitar amp and speaker, amp-only captures sound most natural: the speaker is the cabinet. Captures that include a cabinet (amp + cab, full rig) suit a full-range (FRFR) speaker or headphones.

### Curated amp library

The **Curated amps** tab shows the 300 amp captures that come with [ToneGrid](https://www.tonegrid.net/), a free guitar app. The app doesn't ship or copy them: it reads them where ToneGrid is installed, and the tab only appears when ToneGrid is installed on the PiPedal machine. ToneGrid for Linux runs on 64-bit Intel and AMD (x86_64) only, so a Raspberry Pi can't use this tab.

Get the Linux ZIP from [tonegrid.net/download](https://www.tonegrid.net/download/), and install its VST3 bundle system-wide. This is the manual method from ToneGrid's README, into the system VST3 folder instead of `~/.vst3`, so the app's service account can read it. It needs no extra packages:

```bash
cd /tmp
curl -LO https://github.com/tonegrid/tonegrid-downloads/releases/download/ToneGrid-Beta/ToneGrid-1.1.891-linux-x86_64.zip
python3 -m zipfile -e ToneGrid-1.1.891-linux-x86_64.zip .
sudo mkdir -p /usr/local/lib/vst3
sudo cp -r ToneGrid-1.1.891-linux-x86_64/ToneGrid.vst3 /usr/local/lib/vst3/
sudo chmod -R a+rX /usr/local/lib/vst3/ToneGrid.vst3
rm -rf ToneGrid-1.1.891-linux-x86_64 ToneGrid-1.1.891-linux-x86_64.zip
```

The link names the version on the download page at the time of writing; take the current one from that page. To update, replace the folder the same way. To remove ToneGrid, delete `/usr/local/lib/vst3/ToneGrid.vst3`; the tab disappears.

The app also finds ToneGrid installed by its own installer (the `tonegrid` or `tonegrid-vst3` package, in `/usr/lib/tonegrid` or `/usr/lib/vst3`), copied to a user's `~/.vst3` (that home folder must be readable by `pipedal_d`), or unpacked in `/opt/tonegrid`. For another place, set `toneGridDir` in the config or `T3K_TONEGRID_DIR`. The installer's packages pull in about 140 desktop libraries for ToneGrid's own window, which the app doesn't need.

The app looks for ToneGrid again every few seconds, so installing, updating or removing it needs no restart. To use your own library instead, set `curatedDir` (or `T3K_CURATED_DIR`) to a folder with the same layout: one folder per category (`01 - Clean`, `02 - Edge`, ...), and in it one folder per amp with its `.nam` captures and a `thumbnail.png`.

With the same VST3 bundle installed, the **Library** tab reads ToneGrid's song presets from `Contents/Resources/Presets/ToneBank/tonebank.json`. **▶ Rig** loads a preset's NAM pedals, amp, effects and cabinet IR into the Play tab, using ToneGrid's pedal captures (`PLAY/Pedals`) and cabinet IRs (`PLAY/Cabinets`). See [How it works](how-it-works.md#play-tab).

### Backing tracks

The **Backing tracks** tab downloads the audio of YouTube videos with [yt-dlp](https://github.com/yt-dlp/yt-dlp) and cuts it with ffmpeg. Install both on the PiPedal machine:

```bash
sudo apt install ffmpeg
sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
sudo chmod a+rx /usr/local/bin/yt-dlp
```

Use the standalone yt-dlp from GitHub rather than the distribution's package: YouTube changes often, and old versions stop working. Update it with `sudo yt-dlp -U`. yt-dlp needs a JavaScript runtime for YouTube, and the app gives it the Node.js it runs on. The tab shows these commands too when a tool is missing; no restart is needed after installing them.

Tracks are saved as FLAC in `/var/pipedal/audio_uploads/shared/audio/Tracks/Backing tracks`, so they also show up in TooB File Player's file browser. Thumbnails and the downloaded audio are kept in `/var/lib/t3k-downloader/backing`. Download only what you have the right to use, for your own practice.

## 6. Optional: remote access with Cloudflare Tunnel

The app works through a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) public hostname, with HTTPS from Cloudflare, so you can use it away from home. ▶ Rig works remotely too, because the server talks to PiPedal locally.

1. Install `cloudflared` on the PiPedal machine and create a tunnel in the Cloudflare Zero Trust dashboard.
2. Add a public hostname, for example `pipedal.example.com`, pointing to `https://localhost:8095` with **No TLS Verify** turned on (the certificate is self-signed). Or point it to `http://localhost:8095` if you run the downloader without TLS.
3. **Protect the hostname with a Cloudflare Access application** before you use it, for example an Allow policy for your own email address. The app has no login of its own.
4. For the popup sign-in, register `https://<hostname>/callback` as a redirect URI on TONE3000. Use the punycode form for non-ASCII domains. Sign-in with a code needs nothing.

PiPedal's own web UI can get a second hostname through the downloader's built-in proxy on `127.0.0.1:8096`, for example `pipedal-ui.example.com` → `http://localhost:8096`. PiPedal's client always connects to `ws://<host>:<port>/pipedal`, which browsers block on HTTPS pages, so the proxy points PiPedal at the public hostname and upgrades those connections to `wss://`. Protect this hostname with Cloudflare Access too: PiPedal has no login, and its settings include Wi-Fi, updates and shutdown. On your home network, keep using PiPedal directly.

## 7. Optional: install as an app

The web UI is an installable app (PWA) with its own icon and window:

- **Chrome or Edge:** use the install icon in the address bar, or **Install app** in the menu. On Android, choose **Add to Home screen**.
- **iPhone:** in Safari, tap Share, then **Add to Home Screen**.

Browsers only install apps from a trusted HTTPS address. The Cloudflare Tunnel hostname works as it is. On your home network the self-signed certificate isn't trusted, so either install from the tunnel hostname, or import `/etc/t3k-downloader/cert.pem` as a trusted certificate authority on the device.

In the installed app, sign in with a code; the popup may open in a separate browser tab.

## Update

Download the new `t3k-downloader.tgz` and run the same commands as for the install:

```bash
rm -rf t3k-downloader
tar -xzf t3k-downloader.tgz
cd t3k-downloader && sudo bash deploy/install.sh
```

Your config, certificate, sign-in and installed models are kept.

## Uninstall

```bash
sudo systemctl disable --now t3k-downloader
sudo rm /etc/systemd/system/t3k-downloader.service
sudo systemctl daemon-reload
sudo rm -rf /opt/t3k-downloader /etc/t3k-downloader /var/lib/t3k-downloader
```

This leaves everything in PiPedal's folders. Remove what you no longer want:

- installed tones: `/var/pipedal/audio_uploads/NeuralAmpModels/<tone>` and `/var/pipedal/audio_uploads/CabIR/<tone>`, also from PiPedal's file browser;
- ▶ Rig's preview captures: `/var/pipedal/audio_uploads/NeuralAmpModels/.t3k-preview`;
- the Play tab's pedal captures and cabinet IRs: `/var/pipedal/audio_uploads/NeuralAmpModels/.t3k-play` and `/var/pipedal/audio_uploads/CabIR/.t3k-play` (presets saved with **Save as preset…** use `.t3k-play/saved`);
- the DI clips: `/var/pipedal/audio_uploads/shared/audio/Tracks/.t3k-samples`;
- backing tracks: `/var/pipedal/audio_uploads/shared/audio/Tracks/Backing tracks`;
- the **TONE3000 Play** preset, in PiPedal.

## Troubleshooting

The service log shows what the server does: `journalctl -u t3k-downloader -f`.

| Message or symptom | What to do |
| --- | --- |
| "PiPedal's preset … has unsaved changes" | ▶ Rig switches presets, which would lose your edits. Save the preset in PiPedal, or reload it to discard the changes, then press ▶ Rig again. |
| "TooB File Player never finished loading the sample track" | Allow thread priority for `pipedald` ([step 5](#5-pipedal-settings-for--rig-sample-tracks)). |
| "TooB File Player couldn't load the sample track" | Install ffmpeg: `sudo apt install ffmpeg`. |
| A backing track stops with a yt-dlp error | Update yt-dlp: `sudo yt-dlp -U`. Private, removed and age-restricted videos can't be downloaded. |
| "PiPedal isn't reachable from this server" | The downloader must run on the PiPedal machine. Check that `pipedald` runs, and set `pipedalUrl` if PiPedal uses an unusual port. |
| "The server can't write to /var/pipedal/audio_uploads" | The service must run as `pipedal_d`; reinstall with `deploy/install.sh`. |
| No sound from Test play in the browser, or no guitar input | Open the app over HTTPS (`https://…:8095`) and accept the certificate. Guitar input needs microphone permission. |
| Popup sign-in fails with a redirect URI error | Register the exact `/callback` address you use on TONE3000 ([step 2](#2-get-a-tone3000-api-key)), or sign in with a code. |
| ▶ Rig plays, but the sound is boxy or dark through a guitar amp | The capture includes a cabinet, so you hear two. Prefer amp-only captures, and bypass cab IR blocks after the NAM. |

## Build from source

Instead of a release, you can build it yourself, on the PiPedal machine or on a PC:

```bash
git clone https://github.com/uabhabm/t3k-pipedal-downloader.git t3k-downloader
cd t3k-downloader
npm install
npm run build
sudo bash deploy/install.sh        # on the PiPedal machine
```

While the repository is private, `git clone` asks for your GitHub user name and a [personal access token](https://github.com/settings/tokens) with read access to the repository instead of a password.

If you build on a PC, copy `dist/`, `package.json`, `package-lock.json` and `deploy/` to the PiPedal machine and run `sudo bash deploy/install.sh` there.
