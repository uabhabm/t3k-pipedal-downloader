# Bruksanvisning

*[English version](manual.md)*

TONE3000-nedladdaren är en följeslagare till [PiPedal](https://github.com/rerdavies/pipedal). Från mobilen eller datorn hittar du NAM-captures på [TONE3000](https://www.tone3000.com), lyssnar på dem genom din egen PiPedal-rigg och installerar dem du gillar.

Appen fungerar med vilken PiPedal-rigg som helst: alla ljudkort som PiPedal stöder, kopplade till en gitarrförstärkare, ett slutsteg, en fullregisterhögtalare eller hörlurar. Manualen använder en rigg som genomgående exempel, PiPedal på en HP EliteDesk-minidator med en **Laney IRT-Studio** (Ironheart Studio) som både ljudkort och förstärkare. Där exemplets inställningar dyker upp anpassar du dem efter ditt eget ljudkort och din förstärkning.

Installationen beskrivs i [Install on PiPedal](install-on-pipedal.md) och den tekniska bakgrunden i [How it works](how-it-works.md), båda på engelska. Knappar och flikar heter samma sak här som i appen, alltså på engelska.

- [1. Varför appen?](#1-varför-appen)
- [2. Din rigg och ljudvägen](#2-din-rigg-och-ljudvägen)
- [3. Öppna appen](#3-öppna-appen)
- [4. Appen i korthet](#4-appen-i-korthet)
- [5. Prova ett capture i riggen](#5-prova-ett-capture-i-riggen)
- [6. Kabinett eller inte](#6-kabinett-eller-inte)
- [7. Hitta toner](#7-hitta-toner)
- [8. Installera captures](#8-installera-captures)
- [9. Tips och felsökning](#9-tips-och-felsökning)

## 1. Varför appen?

TONE3000 har ett enormt bibliotek av NAM-captures, och de låter väldigt olika beroende på förstärkare, gain, kabinett och vilken rigg de spelas genom. Det enda säkra sättet att välja är att lyssna genom sin egen rigg. Att göra det för hand innebär att ladda ner ett capture, få över det till PiPedal, ladda det i en preset, spela, och börja om för nästa.

PiPedal kan själv ladda ner toner från TONE3000. Den här appen lägger till steget före: att hitta och provlyssna captures. Mobilen blir en fjärrkontroll, och ett capture spelar genom din förstärkare några sekunder efter att du tryckt, utan att dina egna presets rörs.

| Jag vill… | Använd |
| --- | --- |
| Höra ett capture genom min egen förstärkare och högtalare innan jag installerar det | **▶ Rig** ([5](#5-prova-ett-capture-i-riggen)) |
| Spela en låts hela rigg, med pedaler, förstärkare, effekter och kabinett, och justera varje ratt | **Play** och ▶ Rig i **Library** ([5](#play-fliken)) |
| Jämföra captures utan att ta upp gitarren | **▶ Rig** med **Sample**: 34 DI-inspelningar av gitarr och bas ([5](#gitarr-eller-testgitarr)) |
| Gå igenom ett stort paket snabbt | **▶ Rig** på varje modell i en ton, en efter en ([5](#steg-för-steg)) |
| Hitta tonen från en låt eller min egen inspelning | **Search by sound** ([7.3](#73-search-by-sound)) |
| Hitta captures från creators jag litar på, eller se vilka som är populära | **Creators** ([7.4](#74-creators)) |
| Hitta captures som passar min rigg, med eller utan kabinett | Filtret **Amp only** och kabinettråden ([6](#6-kabinett-eller-inte)) |
| Bläddra i hela TONE3000-katalogen och välja därifrån | **Browse TONE3000** ([7.5](#75-browse-tone3000)) |
| Installera i PiPedal med ett tryck, och se vad som är installerat | **Install** och **On PiPedal** ([8](#8-installera-captures)) |
| Prova ett capture när jag inte är vid riggen | **Test play** i webbläsaren ([5](#testspela-i-webbläsaren)) |
| Jamma till ett komp från YouTube och styra det med fotpedaler | **Backing tracks** ([7.7](#77-backing-tracks)) |
| Använda den från soffan eller hemifrån | Den installerbara appen och fjärråtkomst ([3](#3-öppna-appen)) |

## 2. Din rigg och ljudvägen

### 2.1 Så går ljudet

Oavsett rigg använder ▶ Rig PiPedal på samma sätt som du redan spelar genom den: gitarren går in i ljudkortet, genom PiPedal och ut till din förstärkning. Appen lägger bara till en preset med ett capture i. Inget ljud går till mobilen eller till TONE3000.

```mermaid
flowchart LR
  G["Gitarr"] ==> IN["Ljudkortets<br/>ingång"]
  subgraph BOX["PiPedal-datorn"]
    PP["PiPedal-preset: TONE3000 Play<br/>TooB File Player → pedaler → TooB Neural Amp Modeler → effekter → TooB Cab IR → TooB File Player (komp)"]
    DL["t3k-downloader"]
  end
  IN ==> PP ==> OUT["Ljudkortets<br/>utgång"] ==> AMP["Din förstärkning<br/>gitarrförstärkare, slutsteg, FRFR eller hörlurar"]
  PH["Mobil eller dator<br/>appen"] -.->|"▶ Rig"| DL
  DL -.->|"laddar ner capturet"| T3K["TONE3000"]
  DL -.->|"byter preset, laddar capturet"| PP
```

Tjocka pilar är ljud, streckade pilar är kommandon och nedladdningar.

I PiPedals ljudinställningar väljer du ljudkortet, ingångskanalen gitarren sitter på och utgångskanalerna som matar din förstärkning. Led aldrig PiPedals utsignal tillbaka till en ingång som PiPedal lyssnar på, då blir det rundgång.

### 2.2 Vanliga uppkopplingar

| Din förstärkning | Koppla ljudkortets utgång till | Captures som passar | Kabinett-IR i PiPedal |
| --- | --- | --- | --- |
| Gitarrförstärkare med FX-loop eller slutstegsingång | **FX Return** eller slutstegsingången, som går förbi förstärkarens eget försteg | **Amp only** | Ingen |
| Gitarrförstärkare utan FX-loop | Frontingången, på en ren inställning och med nedvriden utnivå. Förstärkarens försteg och tonkontroller färgar fortfarande ljudet | **Amp only**, eller **Pedal**-captures framför förstärkaren | Ingen |
| En förstärkare som också är ett USB-ljudkort | Dess re-amp- eller USB-retur, som i exemplet nedan | **Amp only** | Ingen |
| Fullregisterhögtalare (FRFR), PA, studiomonitorer eller hörlurar | Högtalaren eller hörlurarna | **Amp + Cab** | Ingen, eller en efter ett amp only-capture |

Varför valet av captures skiljer sig förklaras i [Kabinett eller inte](#6-kabinett-eller-inte).

### 2.3 Exempel: Laney IRT-Studio

I exempelriggen är ett Laney IRT-Studio-topp (Ironheart Studio) två saker på en gång: ett USB-ljudkort för PiPedal och rörförstärkaren som driver en Laney 1×12-kabinett. PiPedal körs på HP EliteDesk-minidatorn ovanpå förstärkaren och är ansluten via wifi, så att mobilappen når den från hela huset. En USB-MIDI-fotpedal på golvet, inkopplad i datorn, styr PiPedal via dess MIDI-bindningar.

![Exempelriggen: PiPedals minidator på ett Laney IRT-Studio-topp och en 1×12-kabinett, med gitarren i frontingången och en USB-MIDI-fotpedal på golvet](images/rig-front.jpg)

PiPedal får den rena gitarrsignalen över USB, kör den genom capturet och skickar tillbaka resultatet över USB. Förstärkarens **Re-Amp Send** ger ut det som spelas upp, och en kort patchkabel leder det till **FX Return**, rakt in i slutsteget. På baksidan:

![IRT-Studions baksida: USB-kabeln i USB I/O, och den röd-vita patchkabeln från Re-Amp Send i USB-sektionen till Return i FX-loopsektionen](images/rig-back.jpg)

- **USB I/O** (den svarta USB-kabeln) kopplar förstärkaren till PiPedal-datorn. Förstärkaren syns i Linux som ett vanligt USB-ljudkort (en Texas Instruments PCM2900C), så den behöver ingen drivrutin.
- **Re-Amp Send** i USB-sektionen är där den röd-vita patchkabeln börjar. Den ger ut det PiPedal spelar upp över USB.
- **Return** i FX-loopsektionen är patchkabelns andra ände. En kontakt här kopplar bort förstärkarens eget försteg, så högtalaren spelar bara PiPedals utsignal.
- **Phones** har en källomkopplare, **USB / Amp**, för tyst övning i hörlurar.
- **Loudspeaker** går till kabinettet. XLR-utgången **D.I.** används inte i den här riggen.

```mermaid
flowchart LR
  G["Gitarr"] ==> IN
  subgraph IRT["Laney IRT-Studio"]
    IN["Frontingång"] ==> RAW["USB-kanal 1<br/>ren DI"]
    IN -.-> PRE["Försteg<br/>tystas av kontakten i FX Return"]
    RS["Re-Amp Send"] ==>|"patchkabel"| FXR["FX Return<br/>FX-loopens omkopplare på −10 dBu"]
    FXR ==> PA["Slutsteg"]
  end
  subgraph BOX["PiPedal-datorn (HP EliteDesk-minidator)"]
    PP["PiPedal-preset<br/>TooB File Player → pedaler → TooB Neural Amp Modeler → effekter → TooB Cab IR (av) → TooB File Player (komp)"]
    DL["t3k-downloader"]
  end
  RAW ==>|"USB"| PP
  PP ==>|"USB-uppspelning"| RS
  PA ==> CAB["Laney 1×12-kabinett"]
  PH["Mobil eller dator<br/>appen"] -.->|"▶ Rig"| DL
  DL -.->|"laddar ner capturet"| T3K["TONE3000"]
  DL -.->|"laddar capturet"| PP
```

**Inställningar för exempelriggen:**

| Var | Inställning | Varför |
| --- | --- | --- |
| PiPedals ljudinställningar | Ljudenhet: Laneyns USB-krets (Burr-Brown, `hw:CODEC`) | Den är ljudkortet. |
| PiPedals ljudinställningar | Ingång: **bara kanal 1** (Left) | USB-kanal 1 är den rena, obehandlade gitarren. Kanal 2 (Right) innehåller förstärkarens eget bearbetade ljud, inklusive det som kommer in i FX Return, så lyssnar PiPedal på den tjuter riggen. |
| PiPedals ljudinställningar | Utgång: **båda kanalerna** (Left och Right) | Re-Amp Send ger ut USB-uppspelningen, och med båda kanalerna spelar det ingen roll vilken sida den använder. |
| PiPedals ljudinställningar | Buffert: **128 × 3** | Mindre buffertar knastrade på den här datorn. |
| IRT-Studio | Re-Amp Send → **FX Return** med en patchkabel | En kontakt i FX Return tystar Laneyns försteg, så du hör capturet genom slutsteget enbart. |
| IRT-Studio | FX-loopens omkopplare på **−10 dBu**, inte Bypass | Bypass kopplar bort FX-loopen helt. −10 dBu ger den förstärkning som den instrumentnivå Re-Amp Send har behöver. Börja med låg volym. |
| IRT-Studio | Koppla aldrig Re-Amp Send till **frontingången** | Frontingången går till USB-kanal 1, så PiPedals utsignal skulle komma rakt tillbaka in: rundgång. |
| IRT-Studio (valfritt) | Phones-källa: **USB** | Hör PiPedals utsignal i hörlurar när du övar tyst. |

**Vad det betyder för valet av captures i exempelriggen:**

- Högtalarkabinetten är på riktigt, så **amp only-captures** är det naturliga valet, och PiPedal behöver ingen kabinett-IR.
- Captures av en hel förstärkare innehåller redan ett slutsteg, och via FX Return går de dessutom genom Laneyns slutsteg. Det färgar ljudet lite, vilket oftast går bra.
- Med gitarren i frontingången kan ett pedal-capture inte läggas före Laneyns eget försteg utan rundgång. Kedja det i PiPedal i stället: först ett pedal-capture, sedan ett förstärkar-capture (två Neural Amp Modeler-block).

## 3. Öppna appen

| Från | Adress |
| --- | --- |
| Hemnätet | `https://<PiPedal-datorns namn>.local:8095`, eller PiPedal-datorns IP-adress med `:8095`. I exemplet: `https://pipedal.local:8095` |
| Var som helst | Din Cloudflare Tunnel-adress, om du har satt upp en ([installationsguiden](install-on-pipedal.md#6-optional-remote-access-with-cloudflare-tunnel)) |
| Mobilen | Den installerade appen (**T3K PiPedal** på hemskärmen) |

På hemnätet varnar webbläsaren för det självsignerade certifikatet första gången; godkänn det en gång. Via tunneln kommer ingen varning, och det är också där appen kan installeras i mobilen: **Installera app** eller **Lägg till på startskärmen** i webbläsarens meny.

Första gången loggar du in på TONE3000: appen visar en kod som du anger på tone3000.com från valfri mobil eller dator. Inloggningen sparas på PiPedal-datorn, så alla mobiler och datorer som öppnar appen är inloggade som du.

För att få en ny version av appen i mobilen stänger du appen helt (svep bort den i appväxlaren) och öppnar den igen.

## 4. Appen i korthet

![Appen visar Trending, NAM A2-toner](images/overview.png)

I toppraden finns **Browse TONE3000** (TONE3000:s egen katalog, se [7.5](#75-browse-tone3000)), **Live rig** (ingångsinställningar för webbläsarspelaren) och ditt TONE3000-konto. Under den finns flikarna:

| Flik | Vad den visar |
| --- | --- |
| Play | PiPedals preset TONE3000 Play som pedalbord: pedaler, förstärkare, effekter och kabinett, med sina rattar |
| Trending, Latest | Det som är populärt eller nytt på TONE3000 |
| Favorites, Downloaded, Created | Dina egna listor på TONE3000 |
| Search | Textsökning med filter, om du vill begränsad till en creator |
| Curated amps | ToneGrids handplockade förstärkar-captures, som lista eller hjul av förstärkarbilder (när ToneGrid är installerat) |
| Library | ToneGrids låtpresets (när ToneGrid är installerat); ▶ Rig laddar en låts rigg i Play |
| Backing tracks | Din samling komp från YouTube, spelade genom PiPedal tillsammans med gitarren |
| Record | Två gitarrspår inspelade över ett komp, var och ett genom sin egen förstärkare, med MIDI-fotpedaler |
| Search by sound | Captures som låter som ett riff eller din egen inspelning |
| Creators | TONE3000:s creators, med genvägar till deras toner |
| On PiPedal | Toner som installerats i PiPedal med den här appen |

Filtren under flikarna väljer **NAM** eller **IR**, NAM-arkitekturen (**A2** för PiPedal 2.0 och senare, som låter bättre och använder mindre CPU, eller äldre **A1**) och typ av utrustning, till exempel **Amp only**. Tryck på en ton för att öppna den.

## 5. Prova ett capture i riggen

**▶ Rig** spelar ett capture genom PiPedal och din rigg innan du installerar något. Inget ljud skickas någonstans: capturet laddas ner till PiPedal, och gitarren stannar i riggen.

### Förhandsboarden

PiPedal får en egen preset för det här, **TONE3000 Play**: en TooB File Player för testklippen, pedaler, förstärkaren (en TooB Neural Amp Modeler), effekter, en TooB Cab IR och en andra TooB File Player för [komp](#77-backing-tracks). ▶ Rig laddar capturet i förstärkaren, och [Play-fliken](#play-fliken) visar och justerar hela riggen. Tidigare versioner av appen kallade preseten **TONE3000 Preview**; den byter namn första gången.

1. När du trycker på ▶ Rig byter PiPedal från din nuvarande preset (i skärmbilderna **Fender Clean**) till TONE3000 Play. Appen skapar preseten i den aktuella banken första gången och reparerar den om ett block saknas eller ligger i fel ordning.
2. Capturet laddas ner till en dold förhandsmapp och laddas in i Neural Amp Modeler.
3. **Stop and return to …** byter tillbaka PiPedal till din preset.

Dina egna presets ändras aldrig. Har den aktuella preseten osparade ändringar ber appen dig spara dem i PiPedal först, eftersom de annars försvinner när preseten byts. Förhandsvisade captures installeras inte; de 20 senaste sparas, och **Install** behåller ett för gott.

### Gitarr eller testgitarr

**Rig input** väljer vad som spelas genom capturet:

- **Guitar:** du spelar live. File Player släpper igenom gitarren direkt till capturet.
- **Sample:** File Player spelar en av TONE3000:s DI-inspelningar genom capturet, så att du kan jämföra captures utan att ta upp gitarren. Gitarren mixas fortfarande in. Det finns 34 klipp: 28 gitarr (Brit, Celestial, Cream, Decapitated, Fast Thrash, Fear, Groove Thrash, Hammer Lead, Harmonics, Honky, Hotrod, Jazz Hop, Jazz Trot, John, Lunar, Mayer, Metalcore, Pluck, Pop Punk, Power, Power Thrash, Progression, Raid, Rotary, Slide Lead, Smooth, Stroke och Tomb) och 6 bas (Downtown, Drivin', Frogger, Garden, Rollin' och Smokin'). **Brit - Guitar** är förvalt.

Valet sparas på varje mobil och dator. Sample-läget kräver ffmpeg och en PiPedal-inställning på PiPedal-datorn, se [installationsguiden](install-on-pipedal.md#5-pipedal-settings-for--rig-sample-tracks).

### Steg för steg

1. Öppna en ton och välj **Guitar** eller **Sample** under **Rig input**.
2. Tryck på **▶ Rig** bredvid en modell. Toner med många modeller, som det här paketet med 28 modeller, har en knapp på varje modell.
3. Med Sample trycker du på **▶ Play sample**; du kan byta klipp när som helst.
4. Prova nästa modell med dess egen **▶ Rig**. PiPedal stannar i förhandsboarden.
5. Tryck på **Stop and return to …** när du är klar, och **Install** för de modeller du gillade.

![Tonvyn med PiPedal-raden och ▶ Rig bredvid varje modell](images/tone-detail.png)

Medan ett capture spelar blir raden grön och visar vad som spelas, från vilken ton och i vilken preset. För amp only-captures påminner den om att en gitarrhögtalare är kabinettet:

![▶ Rig spelar Brit-klippet genom ett amp only-capture](images/rig-playing.png)

Rattarna under är förhandsboardens Neural Amp Modeler, och de fungerar som i PiPedal: dra uppåt eller nedåt för att vrida (håll ner Skift för finare steg), eller tryck på värdet för att skriva in ett.

- **Input Gain** styr hur hårt gitarren eller klippet driver capturet. Höj för mer distorsion, sänk om ett capture förvränger mer än det borde.
- **Output Gain** jämnar ut nivån mellan starka och svaga captures, så att du jämför toner och inte volymer.
- **Noise Gate** tystar brus mellan tonerna, vilket high gain-captures behöver. **Off** är minimum.

PiPedal ändrar ljudet medan du drar, och inställningen sparas i förhandsboarden när du släpper, så den följer med till nästa capture du provar. Dina egna presets påverkas inte.

### Play-fliken

Fliken **Play**, först i raden, visar preseten TONE3000 Play som ett pedalbord, från vänster till höger: **Guitar**, pedalerna, förstärkaren, effekterna, kabinettet och **Out**. Det kan vara ingen, en eller så många pedaler och effekter som PiPedals CPU klarar; **+ Pedal** och **+ Effect** lägger till en. **Open TONE3000 Play** byter PiPedal till preseten om den står på en annan.

- **Din gitarr** börjar kedjan. Tryck på bilden för att byta till en bild av din egen gitarr (PNG, JPEG eller WebP); den sparas på PiPedal-datorn, så alla mobiler och datorer visar den.
- **Tryck på ett block** för att öppna dess reglage under bordet. Det är pluginets egna reglage, ritade som i PiPedal: dra en ratt uppåt eller nedåt (håll ner Skift för finare steg), eller tryck på värdet för att skriva in ett. PiPedal ändrar ljudet medan du drar, och preseten sparas när du släpper.
- **Den röda lysdioden** på ett block, eller reglaget i dess panel, slår på blocket eller kopplar förbi det.
- **Pedaler** är ToneGrids NAM-captures av pedaler, som BLUES OD, 808 OD eller CLASSIC FUZZ, var och en i ett Neural Amp Modeler-block, eller TooB-effekter. En ToneGrid-pedal har en **Capture**-lista med sina inspelade inställningar.
- **Effekter** efter förstärkaren är TooB-plugins som följer med PiPedal: CE-2 Chorus, BF-2 Flanger, Delay, Freeverb, Convolution Reverb och Tuner.
- **← och →** flyttar en pedal eller effekt inom sin grupp, och **Remove** tar bort den.
- **Förstärkaren** visar ToneGrids bild av den när den är en curated amp. **Change amp** öppnar Curated amps; ▶ Rig där, eller på vilken TONE3000-ton som helst, byter bara förstärkaren och behåller resten av riggen.
- **Kabinettet** är en TooB Cab IR med en egen impulsrespons, vald bland ToneGrids kabinett-IR:er eller PiPedals CabIR-mapp. Det börjar avslaget, eftersom högtalaren i en gitarrförstärkare redan är kabinettet ([6](#6-kabinett-eller-inte)). Slå på det för hörlurar eller en fullregisterhögtalare.

**▶ Rig i Library** laddar en ToneGrid-låtpresets hela rigg i TONE3000 Play och öppnar Play-fliken: dess NAM-pedaler, förstärkaren med presetens gain och volym, dess delay, chorus, flanger och reverb som TooB-effekter, och dess kabinett-IR. Det som saknar motsvarighet i PiPedal (kompressorer, EQ och ToneGrids egna algoritmiska pedaler), listas under raden som **Not available in PiPedal**. Kabinettet behåller sitt på- eller av-läge.

**Save as preset…** sparar riggen som en ny preset i PiPedals aktuella bank, efter den aktuella preseten, med egna kopior av capturen så att den fortsätter fungera när gamla förhandsvisningar rensas. Därefter är den en vanlig PiPedal-preset; TONE3000 Play förblir kladdblocket som ▶ Rig laddar in i.

### Testspela i webbläsaren

Tonvyn har också **Test play** med TONE3000:s NAM-spelare för webben, under PiPedal-raden. Den kör capturet i mobilen eller datorn och spelar genom dess högtalare eller hörlurar, med ett testklipp eller med gitarren via mobilens eller datorns eget ljudkort (**Plug in and play**, som ställs in under **Live rig**). Den är praktisk när du inte är vid riggen, men har mer fördröjning än ▶ Rig, och du hör enheten i stället för din rigg. Dess **Cab IR**-val påverkar bara webbläsarspelaren; välj **None (real cab)** när webbläsarspelaren matar en riktig gitarrkabinett.

## 6. Kabinett eller inte

Ett capture är antingen av förstärkaren ensam, eller av förstärkaren och en mikad högtalarkabinett. TONE3000 kallar dem **Amp only** och **Amp + Cab** (tidigare "full rig"). Vilket som låter rätt beror på vad PiPedal matar:

| Utgång | Bäst lämpade captures | Kabinett-IR i PiPedal |
| --- | --- | --- |
| Gitarrförstärkare och högtalare, eller slutsteg och gitarrkabinett | **Amp only** | Ingen |
| Fullregisterhögtalare (FRFR) som Spark 2, PA eller studiomonitorer | **Amp + Cab** | Ingen |
| Fullregisterhögtalare eller hörlurar, med ett amp only-capture | Amp only | Ja, efter Neural Amp Modeler |

**Genom en riktig gitarrkabinett ska kabinettet inte ingå i capturet.** Gitarrhögtalaren är redan kabinettet. Ett Amp + Cab-capture innehåller också en kabinett och en mikrofon, så du hör två kabinetter: ljudet blir burkigt, mörkt och mellanregistertungt. Av samma skäl börjar kabinettet i Play-preseten avslaget, och ett IR-block efter Neural Amp Modeler i dina egna presets bör kopplas förbi.

I exempelriggen driver Laneyns slutsteg en riktig kabinett, så där används **Amp only**-captures och ingen kabinett-IR. Genom en fullregisterhögtalare är det tvärtom: capturet eller en IR måste stå för kabinettet.

Så hjälper appen till:

- **Amp only** i utrustningsfiltret begränsar Trending, Search och Search by sound till amp only-captures. Search by sound kommer ihåg filtret på varje enhet.
- Varje resultat och ton visar sin typ som en etikett, **Amp only** eller **Amp + Cab**.
- Medan ▶ Rig spelar säger raden om capturet passar en rigg som slutar i en gitarrhögtalare, och varnar om den aktuella preseten har ett kabinett-IR-block efter Neural Amp Modeler.

## 7. Hitta toner

### 7.1 Trending, Latest och dina listor

**Trending** och **Latest** visar det som är populärt och nytt på TONE3000. **Favorites**, **Downloaded** och **Created** är dina egna listor; de kan filtreras på typ och titel. **☆ Favorite** i en tons vy lägger till den i Favorites, och listan är densamma som på tone3000.com.

### 7.2 Search

![Sökning på "plexi" bland amp only-captures i NAM A2](images/search.png)

Skriv ett ord, till exempel en förstärkarmodell, och tryck på **Search**. Kombinera med filtren för format, arkitektur och typ, och sortera på bästa träff, nyast, mest nedladdad eller trending. TONE3000 begränsar hur ofta API:et får söka, så för längre bläddrande är [Browse TONE3000](#75-browse-tone3000) bättre.

### 7.3 Search by sound

![Search by sound med TONE3000:s resultat för Sweet Child O' Mine-riffet](images/search-by-sound.png)

Search by sound hittar captures som låter som en inspelning. TONE3000:s modell Tone2Vec lyssnar på tonen, inte på tonerna du spelar: förstärkare, kabinett och effekter i inspelningen räknas som en del av ljudet.

1. Välj ett av de sex riffen från TONE3000:s blogginlägg (Ain't Talkin' 'bout Love, Sweet Child O' Mine, Master of Puppets, Walk, Sultans of Swing, We Will Rock You), eller tryck på **Upload a recording…** och välj 2 till 60 sekunder gitarr eller bas ensam, som WAV eller MP3. Spelaren under riffen spelar det du sökte med.
2. TONE3000 ger upp till 25 NAM A2-captures, närmast först. Siffran är likheten: 1 är identiskt. Som jämförelse säger TONE3000 att ett captures närmaste träff från en annan creator brukar ligga runt 0,88, och två slumpvisa captures runt 0,1.
3. Begränsa resultaten med typen (**Amp only** för en rigg med gitarrhögtalare) och **Popular tones only**. När du ändrar ett filter söks det om direkt, utan att inspelningen laddas upp igen.
4. Varje resultat har **▶ Rig**, **Install** (bara det capturet) och **Details** (hela tonen).

För ett riff visar appen också vilken testgitarr TONE3000:s demo spelar resultaten genom, med **Use it as the rig sample**. Då spelar ▶ Rig resultaten genom samma DI-klipp som på TONE3000:s sida.

TONE3000 sparar varje inspelning du laddar upp, så varje riff laddas bara upp en gång medan appen är öppen.

### 7.4 Creators

![Creators sorterade på flest nedladdningar](images/creators.png)

Fliken **Creators** listar de som publicerar på TONE3000. Sök på användarnamn, eller sortera på flest toner, nedladdningar, favoriter eller modeller; siffran du sorterar på är markerad. **Load more** hämtar tio till.

Varje creator har två knappar:

- **Tones** öppnar Search med bara den creatorns toner. Filtren för format, arkitektur och typ gäller fortfarande, och du kan lägga till ett sökord eller byta sortering.
- **Search by sound** begränsar Search by sound till den creatorns captures, till exempel för att hitta det capture från en creator du litar på som låter mest som ett riff.

Begränsningen visas som etiketten **Only @användarnamn**, och **✕** tar bort den. **More from this creator** i en tons vy gör samma sak som Tones.

![Search begränsad till @amalgamaudio](images/creator-tones.png)

### 7.5 Browse TONE3000

**Browse TONE3000** öppnar TONE3000:s egen katalog i ett popupfönster, med deras fullständiga sökning, filter, creator-sidor och demospelare. Appen och TONE3000 samarbetar så här:

```mermaid
sequenceDiagram
  participant A as Appen
  participant T as tone3000.com (popup)
  participant S as t3k-downloader på PiPedal
  A->>T: Öppnar katalogen, filtrerad på NAM eller IR och A2 eller A1
  Note over T: Logga in vid behov, bläddra, prova toner i TONE3000:s demospelare
  T->>S: Du väljer en ton: TONE3000 skickar tillbaka dig till nedladdaren med tonens id
  S-->>A: Popupen rapporterar tonen och stängs
  A->>A: Tonen öppnas i appens tonvy
  Note over A: ▶ Rig, Test play och Install fungerar som för alla andra toner
```

Popupen har egna knappar för bakåt, framåt och stäng. Stänger du den utan att välja en ton händer ingenting. I den installerade appen på en mobil kan TONE3000 öppnas i en separat webbläsarflik i stället för en popup; tonen öppnas ändå i appen när du väljer den, och annars växlar du tillbaka till appen.

### 7.6 Curated amps

Fliken **Curated amps** väljer förstärkare ur de 300 captures som följer med [ToneGrid](https://www.tonegrid.net/), en gratis gitarrapp, i stället för från TONE3000. Den behöver ingen sökning på TONE3000 och går därför snabbt när du jämför förstärkare. Fliken visas bara när ToneGrid är installerat på PiPedal-datorn, och **From ToneGrid** bredvid **List** och **Wheel** visar dess version.

1. Välj kategori högst upp: **Clean**, **Edge**, **Crunch**, **Lead** eller **High Gain**.
2. Listan visar varje förstärkare i kategorin en gång, med en liten bild och hur många captures den har. Tryck på en förstärkare för att öppna den.
3. En öppen förstärkare visar sina captures, till exempel **Crunch Classic**, **Crunch Light** och **Crunch Pushed**. Staplarna visar varje captures gaininställning.
4. **▶ Rig** spelar ett capture genom PiPedal, med gitarren eller ett testspår, precis som i [5](#5-prova-ett-capture-i-riggen), och den gröna rutan ovanför listan har samma rattar för Input Gain, Output Gain och Noise Gate. Medan ett komp spelar byter ▶ Rig bara capture: kompet fortsätter och inget testspår startar.

**Wheel**, bredvid **List**, visar i stället förstärkarna som ett hjul med stora bilder: svep, scrolla med mushjulet, använd **‹** och **›** eller piltangenterna, eller tryck på en förstärkare. Förstärkaren i mitten är den valda.

Medan ett capture härifrån spelas i PiPedal laddar en annan förstärkare som du öppnar (eller vrider fram på hjulet) samma inställning, och ett tryck på en annan inställning laddar den, så att du kan bläddra mellan förstärkare medan du spelar. **Install all on PiPedal** kopierar förstärkarens captures till `NeuralAmpModels/<förstärkarens namn>` så att du kan använda dem i egna presets.

Appen läser dessa captures där ToneGrid installerade dem och har ingen egen kopia; bara capturet du spelar, och de du installerar, kopieras till PiPedals mappar. Hur du installerar ToneGrid står i [Install on PiPedal](install-on-pipedal.md#curated-amp-library).

### 7.7 Backing tracks

Fliken **Backing tracks** spelar komp från YouTube genom PiPedal medan du spelar. Gitarren går genom Neural Amp Modeler, och kompet blandas in efter den, obehandlat, så att det når högtalaren som det spelades in.

**Lägga till ett spår**

1. Klistra in en YouTube-länk under **Add a backing track**.
2. Vill du bara använda en del av videon anger du **Start** och **End**, till exempel Start `1:35` för att hoppa över ett långt intro. Tider skrivs som `95`, `1:35` eller `1m35s`. En länk med en tid i, som `https://youtu.be/…?t=95`, fyller i Start. Tomt End spelar till videons slut.
3. Tryck på **Add**. Spåret dyker upp i samlingen med sin YouTube-bild medan servern laddar ner ljudet (**Downloading NN%**) och klipper ut din del (**Cutting…**).

Samlingen sparas på servern, så alla mobiler och datorer ser samma spår. Samma video kan läggas till flera gånger med olika delar, till exempel versen och solot. **Edit** ändrar titel, Start och End (spåret klipps om från den sparade nedladdningen), **Retry** försöker igen med en misslyckad nedladdning och **Remove** tar bort spåret.

**Spela**

- Tryck på ett spårs bild för att spela det. PiPedal byter till preseten **TONE3000 Play**, som med ▶ Rig, och spåret spelar från sin Start.
- Capturet i Neural Amp Modeler ligger kvar. Raden **Amp** i spelaren visar vilket gitarren spelar genom, till exempel **Marshall JCM800** · Crunch Pushed, även när det laddades i PiPedals egna vyer, och **bypassed** när Neural Amp Modeler är avstängd. **Change amp** öppnar Curated amps: välj ett capture med ▶ Rig där så går appen tillbaka till kompet med den nya förstärkaren, medan spåret fortsätter spela. **← Back to backing track**, eller **✓ Playing** på capturet som redan är laddat, går tillbaka utan att byta. Tills du trycker ▶ Rig laddas inga förstärkare när du öppnar dem. ▶ Rig i en ton byter också förstärkare.
- Spelaren högst upp har en positionslist (dra i den för att hoppa), **Restart**, **Play/Pause** och **Stop** (tillbaka till början, pausat). På en dator spelar eller pausar mellanslag, R startar om och S stoppar.
- **Track** och **Guitar** ställer nivån på kompet och gitarren i mixen; −40 dB är av. Precis som Neural Amp Modelers rattar sparas de i förhandsboarden när du släpper.
- **Stop and return to …** i den gröna rutan byter tillbaka PiPedal till din egen preset.

När PiPedal inte går att nå, till exempel när appen körs på en annan dator, spelas spåren i webbläsaren i stället, utan gitarren.

**Gitarrteori**

Kortet **Guitar theory** ovanför spåren visar skalor, ackordformer och treklanger på en gitarrhals i standardstämning, att spela med till spåret. Det är stängt från början; tryck på det för att öppna det. Knapparna överst växlar mellan fem vyer, och kortet kommer ihåg var du var på varje mobil och dator. Vyerna följer [radzionc/guitar](https://github.com/radzionc/guitar). Grundtonerna är blå; prickarna visar tonnamn om inte vyn säger något annat.

- **Notes:** alla toner på lösa strängar och de första 15 banden. Höjda toner (#) är ringar, så att stamtonerna syns tydligt.
- **Scales:** välj **Root note** (grundton), **Full scale**, **Pentatonic** eller **Blues**, och **Major** (dur) eller **Minor** (moll).
  - Den första halsen visar hela skalan. Under rubriken finns en länk till parallellskalan med samma toner (till exempel E-moll- och G-dur-pentatonisk). Bluesskalan är mollpentatoniken plus blue note, som ritas lila-blå.
  - Under den kommer skalans fem mönster, en hals för varje. I mollpentatoniken börjar mönster 1 på grundtonen. Durpentatoniken använder parallellmollens mönster, så G-durs mönster 1 är E-molls mönster 1 och börjar på E. Den fullständiga skalan och bluesskalan har också fem mönster.
  - **Long form** (bara pentatonik) byter mönstren mot fem former med tre toner per sträng, som börjar där mönstret med samma nummer börjar och glider uppåt genom nästa.
  - **Show the full scale** (pentatonik och blues) lägger till resten av dur- eller mollskalan som ringar: 2 och ♭6 i moll, 4 och 7 i dur.
  - **Intervals** visar skalsteg (1, ♭3, 4, 5, ♭7 och så vidare) i stället för tonnamn.
  - När titeln på spåret som spelas anger en tonart, som "Slow Blues in A" eller "Jam in E minor", ställer **Use the track's key** in den. En blues utan dur eller moll i titeln räknas som moll.
- **CAGED:** **Chords** (ackord) eller **Arpeggios** (arpeggion), i **Major** eller **Minor**. **All five forms** visar de öppna C-, A-, G-, E- och D-formerna som alla ackord på halsen bygger på. Väljer du en av dem, till exempel **C template**, visas det ackordet sex gånger uppför halsen i stället: för C-dur öppet C, sedan C som barréackord i "A form", "G form", "E form", "D form" och "C form". Med **Arpeggios** visar samma sex lägen arpeggiot för varje form.
- **Triads:** välj en durskala och en av dess sju treklanger (I, ii, iii, IV, V, vi, vii°). Skalans fem mönster visas med treklangens toner i blått. Siffrorna räknar skalsteg från treklangens grundton, så treklangen är 1, 3 och 5.
- **Songs:** låtar att lära sig, ordnade efter gitarrteoriområde, från pentatonik i E-moll till septimackord. Tryck på ett område för att öppna det och bocka för låtarna du kan spela; bockarna sparas på den mobilen eller datorn. **Show on the fretboard** öppnar vyn som hör till.
  - **Find backing track** bredvid en låt söker på YouTube från servern och visar de första träffarna, med **Watch** för att kolla en på YouTube först. Du kan ändra sökorden. **Add and play** lägger till videon bland dina backing tracks som en inklistrad länk och spelar den genom PiPedal, mixad med gitarren, så snart den är nedladdad.
  - Sedan visar låten **▶ Play**, eller hur långt nedladdningen har kommit. **Other versions** söker igen; den du väljer ersätter den förra för låten, och den gamla ligger kvar i samlingen tills du tar bort den. Kopplingen mellan låt och spår sparas med samlingen, så alla mobiler och datorer ser den.

På mobilen sveper du en hals i sidled för att se hela.

Varje vy har en egen adress som du kan bokmärka eller skicka till någon. Öppnar du en kommer du direkt till vyn på fliken Backing tracks:

| Adressen slutar med | Visar |
| --- | --- |
| `#/notes` | Alla toner |
| `#/scales/pentatonic/e/minor` | E-moll-pentatonisk. Typen är `full`, `pentatonic` eller `blues`; höjda toner skrivs `c-sharp` |
| `#/caged/chords/major` | De fem durackordformerna; `arpeggios` och `minor` fungerar likadant |
| `#/caged/chords/major/c` | C-dur-mallen; sista delen är `c`, `a`, `g`, `e` eller `d` |
| `#/triads/4/c` | IV-treklangen (F-dur) i C-dur; siffran är 1 till 7 |
| `#/songs` | Låtlistan |

**MIDI-fotpedaler**

Med en MIDI-kontroller ansluten till PiPedal kan du styra spåret från golvet. Öppna **MIDI footswitches**, tryck på **Learn** vid en funktion och tryck sedan på pedalen eller knappen inom 15 sekunder:

| Funktion | Vad pedalen gör |
| --- | --- |
| Play / Pause | Startar, pausar och fortsätter spåret |
| Back to start | Hoppar till spårets Start och väntar där, pausat. Tryck på Play / Pause för att starta igen |
| Pause | Pausar bara, så två tryck startar aldrig spåret |

Både noter och control changes (CC) fungerar, på vilken MIDI-kanal som helst. En pedal gör en sak: lär du in den för en annan funktion flyttas den dit, och **Clear** tar bort den. Pedalerna sparas i förhandsboarden som vanliga MIDI-bindningar i PiPedal, så de fungerar så länge PiPedal är i den preseten, även med appen stängd. PiPedal måste ha kontrollern vald under **Settings → MIDI Input**.

Nedladdningen kräver yt-dlp och ffmpeg på PiPedal-datorn; fliken visar hur du installerar dem om de saknas, och [installationsguiden](install-on-pipedal.md#backing-tracks) har detaljerna. Ladda bara ner spår du har rätt att använda, för din egen övning.

### 7.8 Record

Fliken **Record** spelar in två gitarrstämmor över ett komp, som RECORD-sidan i ToneGrid, men byggd med PiPedals egna plugins. Varje gitarr spelas in **torrt**, direkt från ingången, och spelas upp genom en egen Neural Amp Modeler. Därför kan du byta förstärkare på en gitarr efter inspelningen, och du hör alltid förstärkaren du spelar genom.

PiPedal får en egen preset för detta, **TONE3000 Record**, som appen skapar i aktuell bank första gången:

> TooB Record Input → split (Gitarr 1: File Player → Neural Amp Modeler | Gitarr 2: File Player → Neural Amp Modeler) → File Player för kompet

Din gitarr går in i den aktiva gitarrens spår, så du hör den genom den gitarrens förstärkare, mixad med det som redan är inspelat på båda gitarrerna och kompet. TooB Record Input spelar in den torra signalen under varje genomspelning. Dina egna presets ändras inte, och du kan lägga till block i inspelningspreseten, till exempel en kabinett-IR efter en förstärkare; appen behåller dem.

**Kom igång**

1. Välj ett komp ur din [samling](#77-backing-tracks) och tryck **Start recording**. Båda gitarrerna börjar tomma, med förstärkarna från din förra inspelning, eller det capture du senast spelade med ▶ Rig.
2. Tryck **Open in PiPedal**. PiPedal byter till TONE3000 Record. Har aktuell preset osparade ändringar, spara eller ladda om den i PiPedal först.
3. **Done: back to …** byter tillbaka PiPedal till preseten du hade. Inspelningen sparas; **Open in PiPedal** fortsätter den senare, även från en annan telefon eller dator. **New recording…** börjar om med ett annat komp; finns det tagningar säger den att de raderas, och **Cancel** behåller inspelningen.

**De tre knapparna**

| Knapp | Tangent | Fotpedal | Vad den gör |
| --- | --- | --- | --- |
| **▶ Play** / **■ Stop** | Mellanslag | Play / Stop | Spelar kompet och båda gitarrerna från markören. Stop avslutar en pågående tagning och sparar den |
| **⏺ Record** / **⏹ End take** | R | Record | Stoppad: spelar från markören och spelar in den aktiva gitarren direkt. Spelar: punch in härifrån. Spelar in: avslutar tagningen och fortsätter spela |
| **Guitar 1 / Guitar 2** | G | Guitar 1 / 2 | Aktiverar den andra gitarren: du spelar genom dess förstärkare och Record spelar in den. Under en tagning avslutas tagningen först |

Tidslinjen visar kompet och båda gitarrernas tagningar. Klicka eller dra i den för att flytta markören (orange) när det är stoppat; **⏮** eller Home-tangenten flyttar den till början. Under uppspelning är den vita linjen spelhuvudet, och ett rött block växer under tagningen som spelas in. En tagning ersätter det gitarren hade i den delen av låten; resten av spåret är som förut.

Som standard går Stop tillbaka till markören, så Play upprepar det du just spelade in. Bocka ur det under **Recording settings** så stannar markören där du stoppade och Play fortsätter därifrån, som paus.

**Gitarrer och mix**

- Varje gitarrad visar gitarrens förstärkare. **Change amp** öppnar Curated amps för den gitarren: ▶ Rig på ett capture laddar det i gitarrens förstärkare och går tillbaka till Record. Gitarrens torra spår är detsamma, så den nya förstärkaren spelar allt som redan är inspelat.
- Reglagen ställer varje gitarrs nivå och kompets nivå; **M** tystar en gitarr.
- **🗑** längst till höger i en gitarrs fält i tidslinjen raderar allt som är inspelat på den gitarren, efter en fråga. **Undo** ångrar gitarrens senaste tagning eller radering; tryck igen så görs den om.
- En ny tagning ersätter bara den del du spelade in över; resten av gitarrens spår ligger kvar.
- **Dry track** laddar ner gitarrens torra spår som FLAC-fil, lika långt som kompet, för att re-ampa eller mixa någon annanstans.
- Rattarna nedanför är den aktiva gitarrens Neural Amp Modeler, som i [5](#5-prova-ett-capture-i-riggen).

**Fotpedaler**

För att spela in med händerna på gitarren, koppla en MIDI-kontroller som M-VAVE Chocolate till PiPedal och välj den under **Settings → MIDI Input** i PiPedal. Öppna sedan **MIDI footswitches** på Record-fliken, tryck **Learn** vid Play / Stop, Record eller Guitar 1 / 2, och trampa på pedalen inom 15 sekunder. Appen skiljer en momentan pedal, som skickar ett värde när den trycks ner och 0 när den släpps, från en låsande, och reagerar en gång per tryck. Noter och control changes (CC) fungerar, på vilken kanal som helst; Program Change gör det inte.

Appen lyssnar själv på PiPedals MIDI-ingång, så pedalerna fungerar så länge PiPedal är på TONE3000 Record, även med appen stängd. I andra presets gör de ingenting här.

**Timing**

Ljudet tar några millisekunder genom ljudkortet och PiPedals buffertar, så en tagning flyttas med fördröjningen fram och tillbaka för att hamna i takt med det du hörde. Appen räknar ut den från PiPedals ljudinställningar (12 ms vid 48 kHz med 3 buffertar à 128 samples). Om dina tagningar spelas upp lite sent eller tidigt mot kompet, ställ **Latency compensation** under **Recording settings**: höj om de är sena, sänk om de är tidiga.

## 8. Installera captures

I en tons vy kryssar du i de modeller du vill ha (alla är ikryssade från början; **Select none** avmarkerar dem, och **A2** och **A1** byter arkitektur) och trycker på **Install N models to PiPedal**. Enskilda resultat i Search by sound har en egen **Install**.

- Nedladdningarna körs i bakgrunden; panelen i nedre högra hörnet visar förloppet.
- NAM-captures installeras i PiPedals mapp `NeuralAmpModels/<tonens namn>/` och IR:er i `CabIR/<tonens namn>/`, med samma mappnamn, infokort och bild som PiPedals inbyggda TONE3000-nedladdare använder.
- I PiPedal laddar du capturet i TooB Neural Amp Modelers filbläddrare, i vilken preset som helst, och sparar preseten.

![On PiPedal: toner installerade med den här appen](images/installed.png)

Fliken **On PiPedal** listar tonerna som installerats med den här appen, för valt format, med antalet filer. Öppna en ton härifrån för att prova andra modeller med ▶ Rig eller installera fler. Toner du tar bort i PiPedals filbläddrare försvinner från listan.

## 9. Tips och felsökning

| Problem | Gör så här |
| --- | --- |
| ▶ Rig säger att preseten har osparade ändringar | Spara preseten i PiPedal, eller ladda om den för att slänga ändringarna, och tryck på ▶ Rig igen. |
| Raden säger att PiPedal inte går att nå | PiPedals tjänst körs inte, eller appen körs på en annan dator än PiPedal. |
| Inget ljud med ▶ Rig | Kontrollera PiPedals ljudenhet och kanaler, kabeln till din förstärkning och volymen. I exempelriggen: patchkabeln från Re-Amp Send till FX Return, FX-loopens omkopplare på −10 dBu och PiPedals utgång på båda kanalerna. |
| Tjut eller rundgång | PiPedals utsignal når en ingång som PiPedal lyssnar på. I exempelriggen: Re-Amp Send i frontingången, eller att PiPedal läser ingångskanal 2. |
| Burkigt eller mörkt ljud genom en gitarrförstärkare | Capturet innehåller en kabinett, eller ett kabinett-IR-block är aktivt efter Neural Amp Modeler. Använd Amp only-captures och koppla förbi IR:en. |
| Tunt, fräsigt ljud genom fullregisterhögtalare eller hörlurar | Ett amp only-capture utan kabinett. Använd ett Amp + Cab-capture, eller lägg till en kabinett-IR efter Neural Amp Modeler. |
| Sample spelar inte | Installera ffmpeg och ställ in PiPedal enligt [installationsguiden](install-on-pipedal.md#5-pipedal-settings-for--rig-sample-tracks). |
| Tagningar i Record spelas upp sent eller tidigt | Ställ **Latency compensation** under **Recording settings** på Record-fliken: högre om sena, lägre om tidiga. |
| Fotpedalerna i Record gör ingenting | PiPedal måste vara på TONE3000 Record och ha kontrollern vald under **Settings → MIDI Input**. Pedalen måste skicka CC eller noter. |
| Appen visar en gammal version | Stäng appen helt och öppna den igen. |
| Appen går inte att nå hemma | Kontrollera att PiPedal-datorn är ansluten till nätverket. Äldre wifi-kort ser inte alltid alla 5 GHz-kanaler: exemplets Broadcom-kort hittar bara nät på kanal 36 till 48, så låt routerns 2,4 GHz-nät vara på, eller lås 5 GHz-kanalen i stället för Auto. |

Mer felsökning finns i [installationsguiden](install-on-pipedal.md#troubleshooting) (på engelska).
