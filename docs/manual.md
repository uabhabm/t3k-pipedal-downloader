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
| Play a song's whole rig, with pedals, amp, effects and cabinet, and adjust every knob | **Play** and ▶ Rig in the **Library** ([5](#the-play-tab)) |
| Compare captures without picking up the guitar | **▶ Rig** with a **Sample**: 34 DI recordings of guitar and bass ([5](#guitar-or-a-test-guitar)) |
| Go through a large pack quickly | **▶ Rig** on every model of a tone, one after the other ([5](#step-by-step)) |
| Find the tone of a song or of my own recording | **Search by sound** ([7.3](#73-search-by-sound)) |
| Find captures from creators I trust, or see who is popular | **Creators** ([7.4](#74-creators)) |
| Find captures that suit my rig, with or without a cabinet | The **Amp only** filter and the cab advice ([6](#6-cab-or-no-cab)) |
| Browse the whole TONE3000 catalog and pick from there | **Browse TONE3000** ([7.5](#75-browse-tone3000)) |
| Install with one tap into PiPedal, and see what is installed | **Install** and **On PiPedal** ([8](#8-installing-captures)) |
| Try a capture away from the rig | **Test play** in the browser ([5](#test-play-in-the-browser)) |
| Jam along with a backing track from YouTube, with footswitch control | **Backing tracks** ([7.7](#77-backing-tracks)) |
| Use it from the sofa or away from home | The installable app and remote access ([3](#3-opening-the-app)) |

## 2. Your rig and the audio path

### 2.1 How audio flows

Whatever the rig, ▶ Rig uses PiPedal the way you already play through it: the guitar goes into your audio interface, through PiPedal, and out to your amplification. The app only adds a preset with a capture in it. No audio goes to the phone or to TONE3000.

```mermaid
flowchart LR
  G["Guitar"] ==> IN["Audio interface<br/>input"]
  subgraph BOX["PiPedal machine"]
    PP["PiPedal preset: TONE3000 Play<br/>TooB File Player → pedals → TooB Neural Amp Modeler → effects → TooB Cab IR → TooB File Player (backing track)"]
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
    PP["PiPedal preset<br/>TooB File Player → pedals → TooB Neural Amp Modeler → effects → TooB Cab IR (off) → TooB File Player (backing track)"]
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
| Play | PiPedal's TONE3000 Play preset as a pedal board: pedals, amp, effects and cabinet, with their knobs |
| Trending, Latest | What is popular or new on TONE3000 |
| Favorites, Downloaded, Created | Your own lists on TONE3000 |
| Search | Text search with filters, optionally limited to one creator |
| Curated amps | ToneGrid's hand-picked amp captures, as a list or a wheel of amp pictures (when ToneGrid is installed) |
| Library | ToneGrid's song presets (when ToneGrid is installed); ▶ Rig loads a song's rig into Play |
| Backing tracks | Your collection of YouTube backing tracks, played through PiPedal with your guitar |
| Record | Two guitar tracks recorded over a backing track, each through its own amp, with MIDI footswitches |
| Search by sound | Captures that sound like a riff or your own recording |
| Creators | TONE3000 creators, with shortcuts to their tones |
| On PiPedal | Tones installed on PiPedal with this app |

The filters under the tabs choose **NAM** or **IR**, the NAM architecture (**A2** for PiPedal 2.0 and newer, which sounds better and uses less CPU, or the older **A1**), and the gear type, such as **Amp only**. Tap a tone to open its details.

## 5. Trying a capture on your rig

**▶ Rig** plays a capture through PiPedal and your rig before you install anything. No audio is sent anywhere: the capture is downloaded to PiPedal, and your guitar stays in the rig.

### The preview preset

PiPedal gets a preset of its own for this, **TONE3000 Play**: a TooB File Player for the sample tracks, any pedals, the amp (a TooB Neural Amp Modeler), any effects, a TooB Cab IR, and a second TooB File Player for [backing tracks](#77-backing-tracks). ▶ Rig loads the capture into the amp, and the [Play tab](#the-play-tab) shows and adjusts the whole rig. Earlier versions of the app called the preset **TONE3000 Preview**; it is renamed the first time.

1. When you press ▶ Rig, PiPedal switches from your current preset (in the screenshots, **Fender Clean**) to TONE3000 Play. The app creates the preset in the current bank the first time, and repairs it if a block is missing or in the wrong order.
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

### The Play tab

The **Play** tab, first in the row, shows the TONE3000 Play preset as a pedal board, from left to right: **Guitar**, the pedals, the amp, the effects, the cabinet and **Out**. There can be none, one or as many pedals and effects as PiPedal's CPU handles; **+ Pedal** and **+ Effect** add one. **Open TONE3000 Play** switches PiPedal to the preset if it is on another one.

- **Your guitar** starts the chain. Tap the picture to replace it with one of your own guitar (PNG, JPEG or WebP); it is stored on the PiPedal machine, so every phone and PC shows it.
- **Tap a block** to open its controls under the board. They are the plugin's own controls, drawn as in PiPedal: drag a dial up or down (hold Shift for finer steps), or tap the value to type one. PiPedal changes the sound while you drag, and the preset is saved when you let go.
- **The red LED** on a block, or the switch in its panel, turns it on or bypasses it.
- **Pedals** are ToneGrid's NAM pedal captures, such as BLUES OD, 808 OD or CLASSIC FUZZ, each in a Neural Amp Modeler block, or TooB effects. A ToneGrid pedal has a **Capture** list with its recorded settings.
- **Effects** after the amp are TooB plugins that come with PiPedal: CE-2 Chorus, BF-2 Flanger, Delay, Freeverb, Convolution Reverb and Tuner.
- **← and →** move a pedal or effect within its group, and **Remove** takes it out.
- **The amp** shows ToneGrid's picture of it when it is a curated amp. **Change amp** opens Curated amps; ▶ Rig there, or on any TONE3000 tone, replaces only the amp and keeps the rest of the rig.
- **The cabinet** is a TooB Cab IR with its own impulse response, chosen from ToneGrid's cabinet IRs or PiPedal's CabIR folder. It starts switched off, because through a guitar amp's speaker that speaker is the cabinet ([6](#6-cab-or-no-cab)). Turn it on for headphones or a full-range speaker.

**▶ Rig in the Library** loads a ToneGrid song preset's whole rig into TONE3000 Play and opens the Play tab: its NAM pedals, the amp with the preset's gain and volume, its delay, chorus, flanger and reverb as TooB effects, and its cabinet IR. What has no PiPedal counterpart (compressors, EQs and ToneGrid's own algorithmic pedals), is listed under the bar as **Not available in PiPedal**. The cabinet keeps its on or off setting.

**Save as preset…** saves the rig as a new preset in PiPedal's current bank, after the current preset, with its own copies of the captures so it keeps working when old previews are cleaned out. From then on it is an ordinary PiPedal preset; TONE3000 Play stays the scratch pad that ▶ Rig loads into.

### Test play in the browser

The tone view also has **Test play** with TONE3000's NAM web player, under the PiPedal bar. It runs the capture inside the phone or PC and plays through its speaker or headphones, with a sample clip or with your guitar through the phone or PC's own audio interface (**Plug in and play**, set up under **Live rig**). It is handy away from the rig, but it has more latency than ▶ Rig, and you hear the device rather than your rig. Its **Cab IR** choice only affects the browser player; choose **None (real cab)** when the browser player feeds a real guitar cabinet.

## 6. Cab or no cab

A capture is either of the amp alone, or of the amp and a miked speaker cabinet. TONE3000 calls these **Amp only** and **Amp + Cab** (formerly "full rig"). Which one sounds right depends on what PiPedal feeds:

| Output | Best captures | Cab IR in PiPedal |
| --- | --- | --- |
| Guitar amp and speaker, or a power amp and guitar cabinet | **Amp only** | None |
| Full-range speaker (FRFR) such as a Spark 2, PA or studio monitors | **Amp + Cab** | None |
| Full-range speaker or headphones, with an amp-only capture | Amp only | Yes, after the Neural Amp Modeler |

**Through a real guitar cabinet, the cabinet should not be part of the capture.** The guitar speaker already is the cabinet. An Amp + Cab capture contains a cabinet and a microphone too, so you hear two cabinets: the sound gets boxy, dark and mid-heavy. For the same reason the cabinet in the Play preset starts switched off, and an IR block after the Neural Amp Modeler in your own presets should be bypassed.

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

### 7.6 Curated amps

The **Curated amps** tab picks amps from the 300 captures that come with [ToneGrid](https://www.tonegrid.net/), a free guitar app, instead of from TONE3000. It needs no TONE3000 search, so it is quick for comparing amps. The tab only appears when ToneGrid is installed on the PiPedal machine, and **From ToneGrid** next to **List** and **Wheel** shows its version.

1. Choose a category at the top: **Clean**, **Edge**, **Crunch**, **Lead** or **High Gain**.
2. The list shows each amp of the category once, with a small picture and how many captures it has. Tap an amp to open it.
3. An open amp shows its captures, such as **Crunch Classic**, **Crunch Light** and **Crunch Pushed**. The bars show each capture's gain setting.
4. **▶ Rig** plays a capture through PiPedal, with your guitar or a sample track, exactly as in [5](#5-trying-a-capture-on-your-rig), and the green bar above the list has the same Input Gain, Output Gain and Noise Gate knobs. While a backing track plays, ▶ Rig changes only the capture: the backing track keeps playing and no sample track starts.

**Wheel**, next to **List**, shows the amps as a wheel of large pictures instead: swipe it, scroll it with the mouse wheel, use **‹** and **›** or the arrow keys, or tap an amp. The amp in the middle is the selected one.

While a curated capture plays on PiPedal, opening another amp (or turning the wheel to it) loads the same setting of that amp, and tapping another setting loads that one, so you can flip through amps while you play. **Install all on PiPedal** copies the amp's captures to `NeuralAmpModels/<amp name>` for use in your own presets.

The app reads the captures where ToneGrid installed them and doesn't keep its own copy; only the capture you play, and the ones you install, are copied into PiPedal's folders. See [Install on PiPedal](install-on-pipedal.md#curated-amp-library) for installing ToneGrid.

### 7.7 Backing tracks

The **Backing tracks** tab plays backing tracks from YouTube through PiPedal while you play. Your guitar goes through the Neural Amp Modeler, and the backing track is mixed in after it, unprocessed, so it reaches the speaker as it was recorded.

**Adding a track**

1. Paste a YouTube link under **Add a backing track**.
2. To use only part of the video, set **Start** and **End**, for example Start `1:35` to skip a long intro. Write times as `95`, `1:35` or `1m35s`. A link with a time in it, such as `https://youtu.be/…?t=95`, fills in Start. An empty End plays to the end of the video.
3. Press **Add**. The track appears in the collection with its YouTube picture while the server downloads the audio (**Downloading NN%**) and cuts out your part (**Cutting…**).

The collection is stored on the server, so every phone and PC sees the same tracks. The same video can be added more than once with different parts, such as the verse and the solo. **Edit** changes the title, Start and End (the track is cut again from the saved download), **Retry** tries a failed download again, and **Remove** deletes the track.

**Playing**

- Tap a track's picture to play it. PiPedal switches to the **TONE3000 Play** preset, as with ▶ Rig, and the track plays from its Start.
- The capture in the Neural Amp Modeler stays loaded. The **Amp** line in the player shows which one your guitar plays through, such as **Marshall JCM800** · Crunch Pushed, also when it was loaded in PiPedal's own screens, and **bypassed** when the Neural Amp Modeler is switched off. **Change amp** opens Curated amps: pick a capture with ▶ Rig there and the app returns to the backing track with the new amp, while the track keeps playing. **← Back to backing track**, or **✓ Playing** on the capture already loaded, returns without changing it. Until you press ▶ Rig, opening amps doesn't load them. ▶ Rig on any tone also changes the amp.
- The player at the top has a position bar (drag it to jump), **Restart**, **Play/Pause** and **Stop** (back to the start, paused). On a computer, Space plays or pauses, R restarts and S stops.
- **Track** and **Guitar** set the levels of the backing track and your guitar in the mix; −40 dB is off. Like the Neural Amp Modeler's knobs, they are saved in the preview preset when you let go.
- **Stop and return to …** in the green bar switches PiPedal back to your own preset.

When PiPedal isn't reachable, for example when the app runs on another machine, tracks play in the browser instead, without your guitar.

**Guitar theory**

The **Guitar theory** card above the tracks shows scales, chord shapes and triads on a guitar neck in standard tuning, to play along with the track. It is closed to start with; tap it to open it. The buttons at the top switch between five views, and the card remembers where you were on each phone or PC. The views follow [radzionc/guitar](https://github.com/radzionc/guitar). Roots are blue; the dots carry note names unless the view says otherwise.

- **Notes:** every note on the open strings and the first 15 frets. Sharps are rings, so the natural notes stand out.
- **Scales:** pick the **Root note**, **Full scale**, **Pentatonic** or **Blues**, and **Major** or **Minor**.
  - The first neck shows the whole scale. Below the title, a link switches to the relative scale with the same notes (E minor pentatonic and G major pentatonic, for example). The blues scale is the minor pentatonic plus the blue note, drawn in purple-blue.
  - Under it come the scale's five patterns, one neck each. For the minor pentatonic, pattern 1 starts on the root. The major pentatonic uses the relative minor's patterns, so G major's pattern 1 is E minor's pattern 1 and starts on E. The full scale and the blues scale have five patterns too.
  - **Long form** (pentatonic only) replaces the patterns with five shapes of three notes per string, which start where the same-numbered pattern starts and slide up through the next ones.
  - **Show the full scale** (pentatonic and blues) adds the rest of the major or minor scale as rings: 2 and ♭6 in minor, 4 and 7 in major.
  - **Intervals** labels the dots with scale degrees (1, ♭3, 4, 5, ♭7 and so on) instead of note names.
  - When the playing track's title names a key, such as "Slow Blues in A" or "Jam in E minor", **Use the track's key** sets it. A blues without a major or minor in the title counts as minor.
- **CAGED:** **Chords** or **Arpeggios**, in **Major** or **Minor**. **All five forms** shows the open C, A, G, E and D shapes that every chord on the neck is built from. Picking one of them, such as **C template**, shows that chord six times up the neck instead: for C major chords, the open C, then C as an "A form", "G form", "E form", "D form" and "C form" barre chord. With **Arpeggios**, the same six positions show the arpeggio of each form.
- **Triads:** pick a major scale and one of its seven triads (I, ii, iii, IV, V, vi, vii°). The five patterns of the scale are shown with the triad's notes in blue. The numbers count scale degrees from the triad's root, so the triad is 1, 3 and 5.
- **Songs:** songs to learn, grouped by guitar theory topic, from the pentatonic in E minor to seventh chords. Tap a topic to open it, and tick the songs you can play; the ticks stay on that phone or PC. **Show on the fretboard** opens the matching view.
  - **Find backing track** next to a song searches YouTube from the server and lists the first results, with **Watch** to check one on YouTube first. You can change the search words. **Add and play** adds the video to your backing tracks like a pasted link, and plays it through PiPedal, mixed with your guitar, as soon as it has downloaded.
  - From then on the song shows **▶ Play**, or how far the download has come. **Other versions** searches again; the one you pick replaces it for that song, and the old one stays in your collection until you remove it. The link between song and track is stored with the collection, so every phone and PC sees it.

On a phone, swipe a neck sideways to see all of it.

Each view has its own address, which you can bookmark or send to someone. Opening one goes straight to the view on the Backing tracks tab:

| Address ending | Shows |
| --- | --- |
| `#/notes` | Every note |
| `#/scales/pentatonic/e/minor` | The E minor pentatonic. The type is `full`, `pentatonic` or `blues`; sharps are written `c-sharp` |
| `#/caged/chords/major` | The five major chord forms; `arpeggios` and `minor` work the same way |
| `#/caged/chords/major/c` | The C major template; the last part is `c`, `a`, `g`, `e` or `d` |
| `#/triads/4/c` | The IV triad (F major) in C major; the number is 1 to 7 |
| `#/songs` | The song list |

**MIDI footswitches**

With a MIDI controller connected to PiPedal, you can control the track from the floor. Open **MIDI footswitches**, press **Learn** next to an action, then press the pedal or button within 15 seconds:

| Action | What the switch does |
| --- | --- |
| Play / Pause | Starts, pauses and resumes the track |
| Back to start | Jumps to the track's Start and waits there, paused. Press Play / Pause to start again |
| Pause | Only pauses, so pressing it twice never starts the track |

Notes and control changes (CC) both work, on any MIDI channel. A switch does one action: learning it for another action moves it there, and **Clear** removes it. The switches are saved in the preview preset as ordinary PiPedal MIDI bindings, so they keep working while PiPedal is in that preset, even with the app closed. PiPedal must have the controller selected under **Settings → MIDI Input**.

Downloading needs yt-dlp and ffmpeg on the PiPedal machine; the tab shows how to install them when they are missing, and the [install guide](install-on-pipedal.md#backing-tracks) has the details. Download only tracks you have the right to use, for your own practice.

### 7.8 Record

The **Record** tab records two guitar parts over a backing track, like the RECORD page in ToneGrid, but built from PiPedal's own plugins. Each guitar is recorded **dry**, straight from the input, and played back through its own Neural Amp Modeler. So you can change a guitar's amp after recording it, and you always hear the amp you play through.

PiPedal gets a preset for this, **TONE3000 Record**, which the app creates in the current bank the first time:

> TooB Record Input → split (Guitar 1: File Player → Neural Amp Modeler | Guitar 2: File Player → Neural Amp Modeler) → File Player for the backing track

Your guitar goes into the armed guitar's lane, so you hear it through that guitar's amp, mixed with what is already recorded on both guitars and the backing track. TooB Record Input records the dry input during each pass. Your own presets are not changed, and you can add blocks to the record preset, such as a cab IR after an amp, which the app keeps.

**Starting**

1. Choose a backing track from your [collection](#77-backing-tracks) and press **Start recording**. Both guitars start empty, with the amps of your previous recording, or the capture you last played with ▶ Rig.
2. Press **Open in PiPedal**. PiPedal switches to TONE3000 Record. If the current preset has unsaved changes, save or reload it in PiPedal first.
3. **Done: back to …** returns PiPedal to the preset you had. The recording is kept; **Open in PiPedal** continues it later, also from another phone or PC. **New recording…** starts over with another backing track; when there are takes, it says that they will be deleted, and **Cancel** keeps the recording.

**The three buttons**

| Button | Key | Footswitch | What it does |
| --- | --- | --- | --- |
| **▶ Play** / **■ Stop** | Space | Play / Stop | Plays the backing track and both guitars from the cursor. Stop ends a take being recorded and saves it |
| **⏺ Record** / **⏹ End take** | R | Record | Stopped: plays from the cursor and records the armed guitar at once. Playing: punches in from here. Recording: ends the take and keeps playing |
| **Guitar 1 / Guitar 2** | G | Guitar 1 / 2 | Arms the other guitar: you play through its amp and Record records it. During a take, the take ends first |

The timeline shows the backing track and the takes of both guitars. Click or drag in it to place the cursor (orange) while stopped; **⏮** or the Home key moves it to the start. While playing, the white line is the playhead and a red block grows under the take being recorded. A take replaces what the guitar had in that part of the song; the rest of its track stays as it was.

By default, Stop returns to the cursor, so Play repeats the part you just recorded. Untick this under **Recording settings** to have Stop leave the cursor where you stopped, so Play continues from there, like pause.

**Guitars and mix**

- Each guitar row shows its amp. **Change amp** opens Curated amps for that guitar: ▶ Rig on a capture loads it into the guitar's amp and returns to the Record tab. The guitar's dry track stays the same, so the new amp plays everything already recorded.
- The sliders set each guitar's level and the backing track's level; **M** mutes a guitar.
- **🗑** at the right end of a guitar's lane in the timeline deletes everything recorded on that guitar, after asking. **Undo** takes back the guitar's last take or delete; pressed again, it redoes it.
- A new take replaces only the part you recorded over; the rest of the guitar's track stays.
- **Dry track** downloads the guitar's dry track as a FLAC file, as long as the backing track, to re-amp it or mix it elsewhere.
- The knobs below are the armed guitar's Neural Amp Modeler, like those in [5](#5-trying-a-capture-on-your-rig).

**Footswitches**

To record hands-free, connect a MIDI controller such as an M-VAVE Chocolate to PiPedal and select it under **Settings → MIDI Input** in PiPedal. Then open **MIDI footswitches** on the Record tab, press **Learn** next to Play / Stop, Record or Guitar 1 / 2, and press the footswitch within 15 seconds. The app tells a momentary switch, which sends a value when pressed and 0 when released, from a latching one, and reacts to each press once. Notes and control changes (CC) work, on any channel; Program Change doesn't.

The app listens to PiPedal's MIDI input itself, so the footswitches work while PiPedal is on TONE3000 Record, also with the app closed. In other presets they do nothing here.

**Timing**

Audio takes a few milliseconds through the interface and PiPedal's buffers, so a take is shifted by the round-trip latency to line up with what you heard. The app works it out from PiPedal's audio settings (12 ms at 48 kHz with 3 buffers of 128 samples). If your takes play back slightly late or early compared with the backing track, set **Latency compensation** under **Recording settings**: raise it if they are late, lower it if they are early.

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
| Record's takes play back late or early | Set **Latency compensation** under **Recording settings** on the Record tab: higher if late, lower if early. |
| Record's footswitches do nothing | PiPedal must be on TONE3000 Record, and have the controller selected under **Settings → MIDI Input**. The switch must send CC or notes. |
| The app shows an old version | Close the app fully and open it again. |
| The app can't be reached at home | Check that the PiPedal machine is on the network. Older Wi-Fi cards may not see every 5 GHz channel: the example's Broadcom card only finds networks on channels 36 to 48, so keep the router's 2.4 GHz network on, or fix its 5 GHz channel instead of Auto. |

More troubleshooting is in the [install guide](install-on-pipedal.md#troubleshooting).
