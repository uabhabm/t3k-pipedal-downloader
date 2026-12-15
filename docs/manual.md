# User manual

*[Svensk version](manual.sv.md)*

How to use the TONE3000 downloader with PiPedal: connecting the rig, trying NAM captures through your amp, finding tones in four different ways, and installing them. The examples use the rig this app was built for: PiPedal on an HP EliteBook with a **Laney L5-Studio** as both the USB audio interface and the amp.

For installation, see [Install on PiPedal](install-on-pipedal.md). For the technical background, see [How it works](how-it-works.md).

- [1. The rig and the audio path](#1-the-rig-and-the-audio-path)
- [2. Opening the app](#2-opening-the-app)
- [3. The app at a glance](#3-the-app-at-a-glance)
- [4. Trying a capture on your rig](#4-trying-a-capture-on-your-rig)
- [5. Cab or no cab](#5-cab-or-no-cab)
- [6. Finding tones](#6-finding-tones)
- [7. Installing captures](#7-installing-captures)
- [8. Tips and troubleshooting](#8-tips-and-troubleshooting)

## 1. The rig and the audio path

The Laney L5-Studio is two things at once: a USB audio interface for PiPedal, and the tube amp that drives your speaker cabinet. PiPedal gets the raw guitar over USB, runs it through the NAM capture, and sends the result back over USB. The L5-Studio's **Re-Amp Send** outputs that playback, and a patch cable takes it into the **FX Return**, straight into the power amp.

```mermaid
flowchart LR
  G["Guitar"] ==> IN
  subgraph L5["Laney L5-Studio"]
    IN["Front input<br/>HI or LO"] ==> RAW["USB channel 1<br/>raw DI"]
    IN -.-> PRE["Preamp<br/>muted by the FX Return plug"]
    RS["Re-Amp Send"] ==>|"patch cable"| FXR["FX Return<br/>FX loop switch at −10 dBu"]
    FXR ==> PA["Power amp"]
  end
  subgraph BOX["PiPedal machine (HP EliteBook)"]
    PP["PiPedal preset<br/>TooB File Player → TooB Neural Amp Modeler"]
    DL["t3k-downloader"]
  end
  RAW ==>|"USB"| PP
  PP ==>|"USB playback"| RS
  PA ==> CAB["Your speaker cabinet"]
  PH["Phone or PC<br/>the app"] -.->|"▶ Rig"| DL
  DL -.->|"download the capture"| T3K["TONE3000"]
  DL -.->|"load the capture"| PP
```

Thick arrows are audio; dashed arrows are commands and downloads.

**Settings for this rig:**

| Where | Setting | Why |
| --- | --- | --- |
| PiPedal audio settings | Audio device: the Laney L5-Studio | It is the interface. |
| PiPedal audio settings | Input: **channel 1 only** | USB channel 1 is the raw, untouched guitar. Channel 2 carries the Laney's own amp sound, which would double the processing or loop. |
| PiPedal audio settings | Output: **both channels** | Re-Amp Send carries the USB playback; sending to both channels covers whichever side it uses. |
| L5-Studio | Re-Amp Send → **FX Return** with a patch cable | A plug in FX Return mutes the Laney's preamp, so you hear the capture through the power amp only. |
| L5-Studio | FX loop switch at **−10 dBu**, not Bypass | Bypass takes the FX loop out of the path. −10 dBu adds the gain the instrument-level Re-Amp Send needs. Start with the volume low. |
| L5-Studio | Never patch Re-Amp Send into the **front input** | The front input feeds USB channel 1, so PiPedal's output would come straight back in: feedback. |
| L5-Studio (optional) | Phones Source: **USB** | Hear PiPedal's output in headphones for quiet practice. |

**What this means for captures:**

- The speaker cabinet is real, so **amp-only captures** are the natural choice, and PiPedal needs no cab IR. See [Cab or no cab](#5-cab-or-no-cab).
- Captures of a full amp already include a power amp, and through FX Return they also go through the Laney's power amp. At 5 W or 0.5 W this adds a little color, which is usually fine.
- With the guitar in the front input, a pedal capture can't go in front of the Laney's own preamp without looping. Chain it in PiPedal instead: a pedal capture first, then an amp capture (two Neural Amp Modeler blocks).

## 2. Opening the app

| From | Address |
| --- | --- |
| Home network | `https://pipedal.local:8095`, or `https://192.168.1.169:8095` |
| Anywhere | Your Cloudflare Tunnel hostname |
| Phone | The installed app (**T3K PiPedal** on the home screen) |

On the home network the browser warns about the self-signed certificate the first time; accept it once. Through the tunnel there is no warning, and that is also where the app can be installed on a phone: the browser menu's **Install app** or **Add to home screen**.

The first time, sign in to TONE3000: the app shows a code that you enter on tone3000.com from any phone or PC. The sign-in is stored on the PiPedal machine, so every phone and PC that opens the app is signed in as you.

To get a new version of the app on a phone, close the app fully (swipe it away in the app switcher) and open it again.

## 3. The app at a glance

![The app showing Trending NAM A2 tones](images/overview.png)

The top bar has **Browse TONE3000** (TONE3000's own catalog, see [6.5](#65-browse-tone3000)), **Live rig** (the browser player's input settings) and your TONE3000 account. Below it, the tabs:

| Tab | What it shows |
| --- | --- |
| Trending, Latest | What is popular or new on TONE3000 |
| Favorites, Downloaded, Created | Your own lists on TONE3000 |
| Search | Text search with filters, optionally limited to one creator |
| Search by sound | Captures that sound like a riff or your own recording |
| Creators | TONE3000 creators, with shortcuts to their tones |
| On PiPedal | Tones installed on PiPedal with this app |

The filters under the tabs choose **NAM** or **IR**, the NAM architecture (**A2** for PiPedal 2.0 and newer, which sounds better and uses less CPU, or the older **A1**), and the gear type, such as **Amp only**. Tap a tone to open its details.

## 4. Trying a capture on your rig

**▶ Rig** plays a capture through PiPedal and the Laney before you install anything. No audio is sent anywhere: the capture is downloaded to PiPedal, and your guitar stays in the rig.

### The preview preset

PiPedal has a preset of its own for this, **TONE3000 Preview**: TooB File Player followed by TooB Neural Amp Modeler, and nothing else.

1. When you press ▶ Rig, PiPedal switches from your current preset (here **Fender Clean**) to TONE3000 Preview. The app creates the preset in the current bank the first time, and repairs it if a block is missing or in the wrong order.
2. The capture is downloaded into a hidden preview folder and loaded into the Neural Amp Modeler.
3. **Stop and return to Fender Clean** switches PiPedal back to your preset.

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
5. Press **Stop and return to Fender Clean** when you are done, then **Install** the models you liked.

![Tone details with the PiPedal bar and ▶ Rig next to each model](images/tone-detail.png)

While a capture plays, the bar turns green and says what is playing, from which tone and in which preset. For amp-only captures it confirms that your guitar speaker is the cabinet:

![▶ Rig playing the Brit sample through an amp-only capture](images/rig-playing.png)

### Test play in the browser

The tone view also has **Test play** with TONE3000's NAM web player, under the PiPedal bar. It runs the capture inside the phone or PC and plays through its speaker or headphones, with a sample clip or with your guitar through the phone or PC's own audio interface (**Plug in and play**, set up under **Live rig**). It is handy away from the rig, but it has more latency than ▶ Rig, and you hear the device's speaker rather than the Laney. Its **Cab IR** choice only affects the browser player; choose **None (real cab)** when the browser player feeds a real guitar cabinet.

## 5. Cab or no cab

A capture is either of the amp alone, or of the amp and a miked speaker cabinet. TONE3000 calls these **Amp only** and **Amp + Cab** (formerly "full rig").

**In this rig, the cabinet should not be part of the capture.** The Laney's power amp drives a real speaker cabinet, and that cabinet is the cab. An Amp + Cab capture already contains a cabinet and a microphone, so through the Laney you hear two cabinets: the sound gets boxy, dark and mid-heavy. For the same reason the preview preset has no cab IR, and an IR block after the Neural Amp Modeler in your own presets should be bypassed.

| Output | Best captures | Cab IR in PiPedal |
| --- | --- | --- |
| Guitar amp and speaker, like the Laney and your cab | **Amp only** | None |
| Full-range speaker (FRFR) such as a Spark 2, PA or studio monitors | **Amp + Cab** | None |
| Full-range speaker or headphones, with an amp-only capture | Amp only | Yes, after the Neural Amp Modeler |

How the app helps:

- **Amp only** in the gear filter limits Trending, Search and Search by sound to amp-only captures. Search by sound remembers the filter on each device.
- Every result and tone shows its gear type as a chip, **Amp only** or **Amp + Cab**.
- While ▶ Rig plays, the bar says whether the capture fits a rig with a real cabinet, and warns if the current preset has a cab IR block after the Neural Amp Modeler.

## 6. Finding tones

### 6.1 Trending, Latest and your lists

**Trending** and **Latest** show what is popular and new on TONE3000. **Favorites**, **Downloaded** and **Created** are your own lists; they can be filtered by gear type and title. **☆ Favorite** in a tone's details adds it to Favorites, and the list is the same as on tone3000.com.

### 6.2 Search

![Search for "plexi" among amp-only NAM A2 captures](images/search.png)

Type a word, such as an amp model, and press **Search**. Combine it with the format, architecture and gear filters, and sort by best match, newest, most downloaded or trending. TONE3000 limits how often the API can search, so for long browsing sessions use [Browse TONE3000](#65-browse-tone3000) instead.

### 6.3 Search by sound

![Search by sound with TONE3000's results for the Sweet Child O' Mine riff](images/search-by-sound.png)

Search by sound finds captures that sound like a recording. TONE3000's Tone2Vec model listens to the tone, not the notes: the amp, cab and effects in the recording count as part of the sound.

1. Pick one of the six riffs from TONE3000's blog post (Ain't Talkin' 'bout Love, Sweet Child O' Mine, Master of Puppets, Walk, Sultans of Swing, We Will Rock You), or press **Upload a recording…** and choose 2 to 60 seconds of guitar or bass on its own, as WAV or MP3. The player under the riffs plays what you searched with.
2. TONE3000 returns up to 25 NAM A2 captures, closest first. The number is the similarity: 1 is identical. For comparison, TONE3000 says a capture's closest match by another creator typically scores about 0.88, and two random captures about 0.1.
3. Narrow the results with the gear type (**Amp only** for this rig) and **Popular tones only**. Changing a filter searches again right away, without uploading the recording again.
4. Every result has **▶ Rig**, **Install** (just that capture) and **Details** (the whole tone).

For a riff, the app also shows which of the test guitars TONE3000's demo plays its results through, with **Use it as the rig sample**. Then ▶ Rig plays the results through the same DI clip as on TONE3000's page.

TONE3000 keeps every recording you upload, so each riff is uploaded only once while the app is open.

### 6.4 Creators

![Creators sorted by most downloads](images/creators.png)

The **Creators** tab lists the people who publish on TONE3000. Search by username, or sort by most tones, downloads, favorites or models; the number you sort by is highlighted. **Load more** fetches ten more.

Each creator has two buttons:

- **Tones** opens Search with only that creator's tones. The format, architecture and gear filters still apply, and you can add a search word or change the sort order.
- **Search by sound** limits Search by sound to that creator's captures: for example, the capture from a creator you trust that sounds closest to a riff.

The limit shows as an **Only @username** chip, and **✕** removes it. **More from this creator** in a tone's details does the same as Tones.

![Search limited to @amalgamaudio](images/creator-tones.png)

### 6.5 Browse TONE3000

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

## 7. Installing captures

In a tone's details, tick the models you want (all are ticked to start with; **Select none** clears them, and **A2** and **A1** switch architecture) and press **Install N models to PiPedal**. Single results from Search by sound have their own **Install**.

- Downloads run in the background; the panel in the bottom right corner shows progress.
- NAM captures are installed into PiPedal's `NeuralAmpModels/<tone name>/` folder and IRs into `CabIR/<tone name>/`, with the same folder names, info card and image as PiPedal's built-in TONE3000 downloader.
- In PiPedal, load the capture in TooB Neural Amp Modeler's file browser, in any of your presets, and save the preset.

![On PiPedal: tones installed with this app](images/installed.png)

The **On PiPedal** tab lists the tones installed with this app, for the chosen format, with the number of files. Open a tone from here to try other models with ▶ Rig or install more of them. Tones you delete in PiPedal's file browser disappear from the list.

## 8. Tips and troubleshooting

| Problem | What to do |
| --- | --- |
| ▶ Rig says the preset has unsaved changes | Save the preset in PiPedal, or reload it to discard the changes, then press ▶ Rig again. |
| The bar says PiPedal isn't reachable | PiPedal's service isn't running, or the app runs on another machine than PiPedal. |
| No sound with ▶ Rig | Check the patch cable from Re-Amp Send to FX Return, the FX loop switch at −10 dBu, PiPedal's output on both channels, and the volume. |
| Howling or feedback | Re-Amp Send is connected to the front input, or PiPedal reads input channel 2. Use FX Return and input channel 1 only. |
| Boxy or dark sound through the Laney | The capture includes a cab, or a cab IR block is active after the Neural Amp Modeler. Use Amp only captures and bypass the IR. |
| Sample doesn't play | Install ffmpeg and set up PiPedal as the [install guide](install-on-pipedal.md#5-pipedal-settings-for--rig-sample-tracks) describes. |
| The app shows an old version | Close the app fully and open it again. |
| The app can't be reached at home | Check that the PiPedal machine is on the network. Its old Broadcom Wi-Fi only finds 5 GHz networks on channels 36 to 48, so keep the router's 2.4 GHz network on (channel 1, 6 or 11), or fix its 5 GHz channel at 36 to 48 instead of Auto. |

More troubleshooting is in the [install guide](install-on-pipedal.md#troubleshooting).
