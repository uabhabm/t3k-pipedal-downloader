# User manual

*[Svensk version](manual.sv.md)*

The TONE3000 downloader is a companion app for [PiPedal](https://github.com/rerdavies/pipedal). From your phone or PC you find NAM captures on [TONE3000](https://www.tone3000.com), hear them through your own PiPedal rig, and install the ones you like.

The app works with any PiPedal rig: any audio interface PiPedal supports, into a guitar amp, a power amp, a full-range speaker or headphones. This manual uses one rig as a running example, PiPedal on an HP EliteDesk mini PC with a **Laney IRT-Studio** (Ironheart Studio) as both audio interface and amp. Where the example's settings appear, adapt them to your own interface and amplification.

For installation, see [Install on PiPedal](install-on-pipedal.md). For the technical background, see [How it works](how-it-works.md).

- [1. Why use this app](#1-why-use-this-app)
- [2. Your rig and the audio path](#2-your-rig-and-the-audio-path)
- [3. Opening the app](#3-opening-the-app)
- [4. The app at a glance](#4-the-app-at-a-glance)
- [5. Trying a capture on your rig](#5-trying-a-capture-on-your-rig)
- [6. Cab or no cab](#6-cab-or-no-cab)
- [7. Finding tones](#7-finding-tones)
- [8. Installing captures](#8-installing-captures)
- [9. Tips and troubleshooting](#9-tips-and-troubleshooting)

## 1. Why use this app

TONE3000 has a huge library of NAM captures, and they sound very different depending on the amp, the gain, the cabinet and the rig they are played through. The only reliable way to choose is to listen through your own rig. Doing that by hand means downloading a capture, getting it onto PiPedal, loading it into a preset, playing, and starting over for the next one.

PiPedal can download TONE3000 tones itself. This app adds the part before that: finding and auditioning captures. Your phone becomes the remote control, and a capture plays through your amp a few seconds after you tap it, without touching your own presets.

| I want to… | Use |
| --- | --- |
| Hear a capture through my own amp and speaker before I install it | **▶ Rig** ([5](#5-trying-a-capture-on-your-rig)) |
| Compare captures without picking up the guitar | **▶ Rig** with a **Sample**: 34 DI recordings of guitar and bass ([5](#guitar-or-a-test-guitar)) |
| Go through a large pack quickly | **▶ Rig** on every model of a tone, one after the other ([5](#step-by-step)) |
| Find the tone of a song or of my own recording | **Search by sound** ([7.3](#73-search-by-sound)) |
| Find captures from creators I trust, or see who is popular | **Creators** ([7.4](#74-creators)) |
| Find captures that suit my rig, with or without a cabinet | The **Amp only** filter and the cab advice ([6](#6-cab-or-no-cab)) |
| Browse the whole TONE3000 catalog and pick from there | **Browse TONE3000** ([7.5](#75-browse-tone3000)) |
| Install with one tap into PiPedal, and see what is installed | **Install** and **On PiPedal** ([8](#8-installing-captures)) |
| Try a capture away from the rig | **Test play** in the browser ([5](#test-play-in-the-browser)) |
| Use it from the sofa or away from home | The installable app and remote access ([3](#3-opening-the-app)) |

## 2. Your rig and the audio path

### 2.1 How audio flows

Whatever the rig, ▶ Rig uses PiPedal the way you already play through it: the guitar goes into your audio interface, through PiPedal, and out to your amplification. The app only adds a preset with a capture in it. No audio goes to the phone or to TONE3000.

```mermaid
flowchart LR
  G["Guitar"] ==> IN["Audio interface<br/>input"]
  subgraph BOX["PiPedal machine"]
    PP["PiPedal preset: TONE3000 Preview<br/>TooB File Player → TooB Neural Amp Modeler"]
    DL["t3k-downloader"]
  end
  IN ==> PP ==> OUT["Audio interface<br/>output"] ==> AMP["Your amplification<br/>guitar amp, power amp, FRFR or headphones"]
  PH["Phone or PC<br/>the app"] -.->|"▶ Rig"| DL
  DL -.->|"download the capture"| T3K["TONE3000"]
  DL -.->|"switch preset, load the capture"| PP
```

Thick arrows are audio; dashed arrows are commands and downloads.

In PiPedal's audio settings, choose your audio interface, the input channel your guitar is on, and the output channels that feed your amplification. Never route PiPedal's output back into an input PiPedal listens to, or you get feedback.

### 2.2 Common setups

| Your amplification | Connect the interface output to | Captures that fit | Cab IR in PiPedal |
| --- | --- | --- | --- |
| Guitar amp with an FX loop or power amp input | The **FX Return** or power amp input, which skips the amp's own preamp | **Amp only** | None |
| Guitar amp without an FX loop | The front input, on a clean setting with the output level turned down. The amp's preamp and tone controls still color the sound | **Amp only**, or **Pedal** captures in front of your amp | None |
| An amp that is also a USB audio interface | Its re-amp or USB return, as in the example below | **Amp only** | None |
| Full-range speaker (FRFR), PA, studio monitors or headphones | The speaker or headphones | **Amp + Cab** | None, or one after an amp-only capture |

Why the captures differ is explained in [Cab or no cab](#6-cab-or-no-cab).

### 2.3 Example: Laney IRT-Studio

In the example rig, a Laney IRT-Studio (Ironheart Studio) head is two things at once: a USB audio interface for PiPedal, and the tube amp that drives a Laney 1×12 cabinet. PiPedal runs on the HP EliteDesk mini PC on top of the amp, connected over Wi-Fi, so the phone app reaches it from anywhere in the house. A USB MIDI footswitch on the floor, plugged into the PC, controls PiPedal through its MIDI bindings.

![The example rig: PiPedal's mini PC on a Laney IRT-Studio head and 1×12 cabinet, with the guitar in the front input and a USB MIDI footswitch on the floor](images/rig-front.jpg)

PiPedal gets the raw guitar over USB, runs it through the capture, and sends the result back over USB. The amp's **Re-Amp Send** outputs that playback, and a short patch cable takes it into the **FX Return**, straight into the power amp. On the back panel:

![The IRT-Studio's back panel: the USB cable in USB I/O, and the red and white patch cable from Re-Amp Send in the USB section to Return in the FX loop section](images/rig-back.jpg)

- **USB I/O** (the black USB cable) connects the amp to the PiPedal PC. The amp shows up in Linux as a standard USB audio device (a Texas Instruments PCM2900C codec), so it needs no driver.
- **Re-Amp Send** in the USB section is the start of the red and white patch cable. It carries what PiPedal plays back over USB.
- **Return** in the FX loop section is the other end of the patch cable. A plug here cuts the amp's own preamp, so the speaker plays only PiPedal's output.
- **Phones** has a **USB / Amp** source switch for quiet practice through headphones.
- **Loudspeaker** goes to the cabinet. The **D.I.** XLR output is not used in this rig.

```mermaid
flowchart LR
  G["Guitar"] ==> IN
  subgraph IRT["Laney IRT-Studio"]
    IN["Front input"] ==> RAW["USB channel 1<br/>raw DI"]
    IN -.-> PRE["Preamp<br/>muted by the FX Return plug"]
    RS["Re-Amp Send"] ==>|"patch cable"| FXR["FX Return<br/>FX loop switch at −10 dBu"]
    FXR ==> PA["Power amp"]
  end
  subgraph BOX["PiPedal machine (HP EliteDesk mini PC)"]
    PP["PiPedal preset<br/>TooB File Player → TooB Neural Amp Modeler"]
    DL["t3k-downloader"]
  end
  RAW ==>|"USB"| PP
  PP ==>|"USB playback"| RS
  PA ==> CAB["Laney 1×12 cabinet"]
  PH["Phone or PC<br/>the app"] -.->|"▶ Rig"| DL
  DL -.->|"download the capture"| T3K["TONE3000"]
  DL -.->|"load the capture"| PP
```

**Settings for the example rig:**

| Where | Setting | Why |
| --- | --- | --- |
| PiPedal audio settings | Audio device: the Laney's USB codec (Burr-Brown, `hw:CODEC`) | It is the interface. |
| PiPedal audio settings | Input: **channel 1 only** (Left) | USB channel 1 is the raw, untouched guitar. Channel 2 (Right) carries the amp's own processed sound, including what comes into FX Return, so listening to it makes the rig howl. |
| PiPedal audio settings | Output: **both channels** (Left and Right) | Re-Amp Send carries the USB playback; sending to both channels covers whichever side it uses. |
| PiPedal audio settings | Buffer: **128 × 3** | Smaller buffers crackled on this PC. |
| IRT-Studio | Re-Amp Send → **FX Return** with a patch cable | A plug in FX Return mutes the Laney's preamp, so you hear the capture through the power amp only. |
| IRT-Studio | FX loop switch at **−10 dBu**, not Bypass | Bypass takes the FX loop out of the path. −10 dBu adds the gain the instrument-level Re-Amp Send needs. Start with the volume low. |
| IRT-Studio | Never patch Re-Amp Send into the **front input** | The front input feeds USB channel 1, so PiPedal's output would come straight back in: feedback. |
| IRT-Studio (optional) | Phones source: **USB** | Hear PiPedal's output in headphones for quiet practice. |

**What this means for captures in the example rig:**

- The speaker cabinet is real, so **amp-only captures** are the natural choice, and PiPedal needs no cab IR.
- Captures of a full amp already include a power amp, and through FX Return they also go through the Laney's power amp. That adds a little color, which is usually fine.
- With the guitar in the front input, a pedal capture can't go in front of the Laney's own preamp without looping. Chain it in PiPedal instead: a pedal capture first, then an amp capture (two Neural Amp Modeler blocks).

## 3. Opening the app

| From | Address |
| --- | --- |
| Home network | `https://<PiPedal host name>.local:8095`, or the PiPedal machine's IP address with `:8095`. In the example: `https://pipedal.local:8095` |
| Anywhere | Your Cloudflare Tunnel hostname, if you set one up ([install guide](install-on-pipedal.md#6-optional-remote-access-with-cloudflare-tunnel)) |
| Phone | The installed app (**T3K PiPedal** on the home screen) |

On the home network the browser warns about the self-signed certificate the first time; accept it once. Through the tunnel there is no warning, and that is also where the app can be installed on a phone: the browser menu's **Install app** or **Add to home screen**.

The first time, sign in to TONE3000: the app shows a code that you enter on tone3000.com from any phone or PC. The sign-in is stored on the PiPedal machine, so every phone and PC that opens the app is signed in as you.

To get a new version of the app on a phone, close the app fully (swipe it away in the app switcher) and open it again.

## 4. The app at a glance

![The app showing Trending NAM A2 tones](images/overview.png)

The top bar has **Browse TONE3000** (TONE3000's own catalog, see [7.5](#75-browse-tone3000)), **Live rig** (the browser player's input settings) and your TONE3000 account. Below it, the tabs:

| Tab | What it shows |
| --- | --- |
| Trending, Latest | What is popular or new on TONE3000 |
| Favorites, Downloaded, Created | Your own lists on TONE3000 |
| Search | Text search with filters, optionally limited to one creator |
| Search by sound | Captures that sound like a riff or your own recording |
| Creators | TONE3000 creators, with shortcuts to their tones |
| On PiPedal | Tones installed on PiPedal with this app |

The filters under the tabs choose **NAM** or **IR**, the NAM architecture (**A2** for PiPedal 2.0 and newer, which sounds better and uses less CPU, or the older **A1**), and the gear type, such as **Amp only**. Tap a tone to open its details.

## 5. Trying a capture on your rig

**▶ Rig** plays a capture through PiPedal and your rig before you install anything. No audio is sent anywhere: the capture is downloaded to PiPedal, and your guitar stays in the rig.

### The preview preset

PiPedal gets a preset of its own for this, **TONE3000 Preview**: TooB File Player followed by TooB Neural Amp Modeler, and nothing else.

1. When you press ▶ Rig, PiPedal switches from your current preset (in the screenshots, **Fender Clean**) to TONE3000 Preview. The app creates the preset in the current bank the first time, and repairs it if a block is missing or in the wrong order.
2. The capture is downloaded into a hidden preview folder and loaded into the Neural Amp Modeler.
3. **Stop and return to …** switches PiPedal back to your preset.

Your own presets are never changed. If the current preset has unsaved changes, the app asks you to save them in PiPedal first, because switching presets would lose them. Preview captures aren't installed; the 20 most recent are kept, and **Install** keeps one for good.

### Guitar or a test guitar

**Rig input** chooses what plays through the capture:

- **Guitar:** you play live. The File Player passes your guitar straight through to the capture.
- **Sample:** the File Player plays one of TONE3000's DI recordings through the capture, so you can compare captures without picking up the guitar. Your guitar is still mixed in. There are 34 clips: 28 guitar (Brit, Celestial, Cream, Decapitated, Fast Thrash, Fear, Groove Thrash, Hammer Lead, Harmonics, Honky, Hotrod, Jazz Hop, Jazz Trot, John, Lunar, Mayer, Metalcore, Pluck, Pop Punk, Power, Power Thrash, Progression, Raid, Rotary, Slide Lead, Smooth, Stroke and Tomb) and 6 bass (Downtown, Drivin', Frogger, Garden, Rollin' and Smokin'). **Brit - Guitar** is the default.

The choice is remembered on each phone or PC. Sample mode needs ffmpeg and a PiPedal setting on the PiPedal machine; see the [install guide](install-on-pipedal.md#5-pipedal-settings-for--rig-sample-tracks).

### Step by step

1. Open a tone and choose **Guitar** or **Sample** under **Rig input**.
2. Press **▶ Rig** next to a model. Tones with many models, like this 28-model pack, have a button on every model.
3. With Sample, press **▶ Play sample**; change the clip at any time.
4. Try the next model with its own **▶ Rig**. PiPedal stays in the preview preset.
5. Press **Stop and return to …** when you are done, then **Install** the models you liked.

![Tone details with the PiPedal bar and ▶ Rig next to each model](images/tone-detail.png)

While a capture plays, the bar turns green and says what is playing, from which tone and in which preset. For amp-only captures it reminds you that a guitar speaker is the cabinet:

![▶ Rig playing the Brit sample through an amp-only capture](images/rig-playing.png)

The knobs below are the preview preset's Neural Amp Modeler, and they work like those in PiPedal: drag up or down to turn one (hold Shift for finer steps), or tap the value to type one.

- **Input Gain** sets how hard your guitar or the sample drives the capture. Raise it for more breakup, lower it if a capture distorts more than it should.
- **Output Gain** matches the level of loud and quiet captures, so you compare tones and not volumes.
- **Noise Gate** silences hiss between notes, which high-gain captures need. **Off** is the minimum.

PiPedal changes the sound while you drag, and the setting is saved in the preview preset when you let go, so it carries over to the next capture you try. Your own presets are not affected.

### Test play in the browser

The tone view also has **Test play** with TONE3000's NAM web player, under the PiPedal bar. It runs the capture inside the phone or PC and plays through its speaker or headphones, with a sample clip or with your guitar through the phone or PC's own audio interface (**Plug in and play**, set up under **Live rig**). It is handy away from the rig, but it has more latency than ▶ Rig, and you hear the device rather than your rig. Its **Cab IR** choice only affects the browser player; choose **None (real cab)** when the browser player feeds a real guitar cabinet.

## 6. Cab or no cab

A capture is either of the amp alone, or of the amp and a miked speaker cabinet. TONE3000 calls these **Amp only** and **Amp + Cab** (formerly "full rig"). Which one sounds right depends on what PiPedal feeds:

| Output | Best captures | Cab IR in PiPedal |
| --- | --- | --- |
| Guitar amp and speaker, or a power amp and guitar cabinet | **Amp only** | None |
| Full-range speaker (FRFR) such as a Spark 2, PA or studio monitors | **Amp + Cab** | None |
| Full-range speaker or headphones, with an amp-only capture | Amp only | Yes, after the Neural Amp Modeler |

**Through a real guitar cabinet, the cabinet should not be part of the capture.** The guitar speaker already is the cabinet. An Amp + Cab capture contains a cabinet and a microphone too, so you hear two cabinets: the sound gets boxy, dark and mid-heavy. For the same reason the preview preset has no cab IR, and an IR block after the Neural Amp Modeler in your own presets should be bypassed.

In the example rig, the Laney's power amp drives a real cabinet, so it uses **Amp only** captures and no cab IR. Through a full-range speaker it is the other way round: the capture or an IR has to supply the cabinet.

How the app helps:

- **Amp only** in the gear filter limits Trending, Search and Search by sound to amp-only captures. Search by sound remembers the filter on each device.
- Every result and tone shows its gear type as a chip, **Amp only** or **Amp + Cab**.
- While ▶ Rig plays, the bar says whether the capture fits a rig that ends in a guitar speaker, and warns if the current preset has a cab IR block after the Neural Amp Modeler.

## 7. Finding tones

### 7.1 Trending, Latest and your lists

**Trending** and **Latest** show what is popular and new on TONE3000. **Favorites**, **Downloaded** and **Created** are your own lists; they can be filtered by gear type and title. **☆ Favorite** in a tone's details adds it to Favorites, and the list is the same as on tone3000.com.

### 7.2 Search

![Search for "plexi" among amp-only NAM A2 captures](images/search.png)

Type a word, such as an amp model, and press **Search**. Combine it with the format, architecture and gear filters, and sort by best match, newest, most downloaded or trending. TONE3000 limits how often the API can search, so for long browsing sessions use [Browse TONE3000](#75-browse-tone3000) instead.

### 7.3 Search by sound

![Search by sound with TONE3000's results for the Sweet Child O' Mine riff](images/search-by-sound.png)

Search by sound finds captures that sound like a recording. TONE3000's Tone2Vec model listens to the tone, not the notes: the amp, cab and effects in the recording count as part of the sound.

1. Pick one of the six riffs from TONE3000's blog post (Ain't Talkin' 'bout Love, Sweet Child O' Mine, Master of Puppets, Walk, Sultans of Swing, We Will Rock You), or press **Upload a recording…** and choose 2 to 60 seconds of guitar or bass on its own, as WAV or MP3. The player under the riffs plays what you searched with.
2. TONE3000 returns up to 25 NAM A2 captures, closest first. The number is the similarity: 1 is identical. For comparison, TONE3000 says a capture's closest match by another creator typically scores about 0.88, and two random captures about 0.1.
3. Narrow the results with the gear type (**Amp only** for a rig with a guitar speaker) and **Popular tones only**. Changing a filter searches again right away, without uploading the recording again.
4. Every result has **▶ Rig**, **Install** (just that capture) and **Details** (the whole tone).

For a riff, the app also shows which of the test guitars TONE3000's demo plays its results through, with **Use it as the rig sample**. Then ▶ Rig plays the results through the same DI clip as on TONE3000's page.

TONE3000 keeps every recording you upload, so each riff is uploaded only once while the app is open.

### 7.4 Creators

![Creators sorted by most downloads](images/creators.png)

The **Creators** tab lists the people who publish on TONE3000. Search by username, or sort by most tones, downloads, favorites or models; the number you sort by is highlighted. **Load more** fetches ten more.

Each creator has two buttons:

- **Tones** opens Search with only that creator's tones. The format, architecture and gear filters still apply, and you can add a search word or change the sort order.
- **Search by sound** limits Search by sound to that creator's captures: for example, the capture from a creator you trust that sounds closest to a riff.

The limit shows as an **Only @username** chip, and **✕** removes it. **More from this creator** in a tone's details does the same as Tones.

![Search limited to @amalgamaudio](images/creator-tones.png)

### 7.5 Browse TONE3000

**Browse TONE3000** opens TONE3000's own catalog in a popup, with its full search, filters, creator pages and demo players. The app and TONE3000 work together like this:

```mermaid
sequenceDiagram
  participant A as The app
  participant T as tone3000.com (popup)
  participant S as t3k-downloader on PiPedal
  A->>T: Open the catalog, filtered to NAM or IR and A2 or A1
  Note over T: Sign in if needed, browse, try tones in TONE3000's demo players
  T->>S: You pick a tone: TONE3000 redirects to the downloader with the tone's id
  S-->>A: The popup reports the tone and closes
  A->>A: The tone opens in the app's tone view
  Note over A: ▶ Rig, Test play and Install work as for any other tone
```

The popup has its own back, forward and close buttons. Closing it without picking a tone changes nothing. In the installed app on a phone, TONE3000 may open in a separate browser tab instead of a popup; the tone still opens in the app when you pick it, and if not, switch back to the app.

## 8. Installing captures

In a tone's details, tick the models you want (all are ticked to start with; **Select none** clears them, and **A2** and **A1** switch architecture) and press **Install N models to PiPedal**. Single results from Search by sound have their own **Install**.

- Downloads run in the background; the panel in the bottom right corner shows progress.
- NAM captures are installed into PiPedal's `NeuralAmpModels/<tone name>/` folder and IRs into `CabIR/<tone name>/`, with the same folder names, info card and image as PiPedal's built-in TONE3000 downloader.
- In PiPedal, load the capture in TooB Neural Amp Modeler's file browser, in any of your presets, and save the preset.

![On PiPedal: tones installed with this app](images/installed.png)

The **On PiPedal** tab lists the tones installed with this app, for the chosen format, with the number of files. Open a tone from here to try other models with ▶ Rig or install more of them. Tones you delete in PiPedal's file browser disappear from the list.

## 9. Tips and troubleshooting

| Problem | What to do |
| --- | --- |
| ▶ Rig says the preset has unsaved changes | Save the preset in PiPedal, or reload it to discard the changes, then press ▶ Rig again. |
| The bar says PiPedal isn't reachable | PiPedal's service isn't running, or the app runs on another machine than PiPedal. |
| No sound with ▶ Rig | Check PiPedal's audio device and channels, the cable to your amplification and the volume. In the example rig: the patch cable from Re-Amp Send to FX Return, the FX loop switch at −10 dBu and PiPedal's output on both channels. |
| Howling or feedback | PiPedal's output reaches an input PiPedal listens to. In the example rig: Re-Amp Send in the front input, or PiPedal reading input channel 2. |
| Boxy or dark sound through a guitar amp | The capture includes a cab, or a cab IR block is active after the Neural Amp Modeler. Use Amp only captures and bypass the IR. |
| Thin, fizzy sound through a full-range speaker or headphones | An amp-only capture with no cabinet. Use an Amp + Cab capture, or add a cab IR after the Neural Amp Modeler. |
| Sample doesn't play | Install ffmpeg and set up PiPedal as the [install guide](install-on-pipedal.md#5-pipedal-settings-for--rig-sample-tracks) describes. |
| The app shows an old version | Close the app fully and open it again. |
| The app can't be reached at home | Check that the PiPedal machine is on the network. Older Wi-Fi cards may not see every 5 GHz channel: the example's Broadcom card only finds networks on channels 36 to 48, so keep the router's 2.4 GHz network on, or fix its 5 GHz channel instead of Auto. |

More troubleshooting is in the [install guide](install-on-pipedal.md#troubleshooting).
