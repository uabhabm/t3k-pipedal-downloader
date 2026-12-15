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
| Jämföra captures utan att ta upp gitarren | **▶ Rig** med **Sample**: 34 DI-inspelningar av gitarr och bas ([5](#gitarr-eller-testgitarr)) |
| Gå igenom ett stort paket snabbt | **▶ Rig** på varje modell i en ton, en efter en ([5](#steg-för-steg)) |
| Hitta tonen från en låt eller min egen inspelning | **Search by sound** ([7.3](#73-search-by-sound)) |
| Hitta captures från creators jag litar på, eller se vilka som är populära | **Creators** ([7.4](#74-creators)) |
| Hitta captures som passar min rigg, med eller utan kabinett | Filtret **Amp only** och kabinettråden ([6](#6-kabinett-eller-inte)) |
| Bläddra i hela TONE3000-katalogen och välja därifrån | **Browse TONE3000** ([7.5](#75-browse-tone3000)) |
| Installera i PiPedal med ett tryck, och se vad som är installerat | **Install** och **On PiPedal** ([8](#8-installera-captures)) |
| Prova ett capture när jag inte är vid riggen | **Test play** i webbläsaren ([5](#testspela-i-webbläsaren)) |
| Använda den från soffan eller hemifrån | Den installerbara appen och fjärråtkomst ([3](#3-öppna-appen)) |

## 2. Din rigg och ljudvägen

### 2.1 Så går ljudet

Oavsett rigg använder ▶ Rig PiPedal på samma sätt som du redan spelar genom den: gitarren går in i ljudkortet, genom PiPedal och ut till din förstärkning. Appen lägger bara till en preset med ett capture i. Inget ljud går till mobilen eller till TONE3000.

```mermaid
flowchart LR
  G["Gitarr"] ==> IN["Ljudkortets<br/>ingång"]
  subgraph BOX["PiPedal-datorn"]
    PP["PiPedal-preset: TONE3000 Preview<br/>TooB File Player → TooB Neural Amp Modeler"]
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
    PP["PiPedal-preset<br/>TooB File Player → TooB Neural Amp Modeler"]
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
| Trending, Latest | Det som är populärt eller nytt på TONE3000 |
| Favorites, Downloaded, Created | Dina egna listor på TONE3000 |
| Search | Textsökning med filter, om du vill begränsad till en creator |
| Search by sound | Captures som låter som ett riff eller din egen inspelning |
| Creators | TONE3000:s creators, med genvägar till deras toner |
| On PiPedal | Toner som installerats i PiPedal med den här appen |

Filtren under flikarna väljer **NAM** eller **IR**, NAM-arkitekturen (**A2** för PiPedal 2.0 och senare, som låter bättre och använder mindre CPU, eller äldre **A1**) och typ av utrustning, till exempel **Amp only**. Tryck på en ton för att öppna den.

## 5. Prova ett capture i riggen

**▶ Rig** spelar ett capture genom PiPedal och din rigg innan du installerar något. Inget ljud skickas någonstans: capturet laddas ner till PiPedal, och gitarren stannar i riggen.

### Förhandsboarden

PiPedal får en egen preset för det här, **TONE3000 Preview**: TooB File Player följd av TooB Neural Amp Modeler, inget annat.

1. När du trycker på ▶ Rig byter PiPedal från din nuvarande preset (i skärmbilderna **Fender Clean**) till TONE3000 Preview. Appen skapar preseten i den aktuella banken första gången och reparerar den om ett block saknas eller ligger i fel ordning.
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

### Testspela i webbläsaren

Tonvyn har också **Test play** med TONE3000:s NAM-spelare för webben, under PiPedal-raden. Den kör capturet i mobilen eller datorn och spelar genom dess högtalare eller hörlurar, med ett testklipp eller med gitarren via mobilens eller datorns eget ljudkort (**Plug in and play**, som ställs in under **Live rig**). Den är praktisk när du inte är vid riggen, men har mer fördröjning än ▶ Rig, och du hör enheten i stället för din rigg. Dess **Cab IR**-val påverkar bara webbläsarspelaren; välj **None (real cab)** när webbläsarspelaren matar en riktig gitarrkabinett.

## 6. Kabinett eller inte

Ett capture är antingen av förstärkaren ensam, eller av förstärkaren och en mikad högtalarkabinett. TONE3000 kallar dem **Amp only** och **Amp + Cab** (tidigare "full rig"). Vilket som låter rätt beror på vad PiPedal matar:

| Utgång | Bäst lämpade captures | Kabinett-IR i PiPedal |
| --- | --- | --- |
| Gitarrförstärkare och högtalare, eller slutsteg och gitarrkabinett | **Amp only** | Ingen |
| Fullregisterhögtalare (FRFR) som Spark 2, PA eller studiomonitorer | **Amp + Cab** | Ingen |
| Fullregisterhögtalare eller hörlurar, med ett amp only-capture | Amp only | Ja, efter Neural Amp Modeler |

**Genom en riktig gitarrkabinett ska kabinettet inte ingå i capturet.** Gitarrhögtalaren är redan kabinettet. Ett Amp + Cab-capture innehåller också en kabinett och en mikrofon, så du hör två kabinetter: ljudet blir burkigt, mörkt och mellanregistertungt. Av samma skäl har förhandsboarden ingen kabinett-IR, och ett IR-block efter Neural Amp Modeler i dina egna presets bör kopplas förbi.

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
| Appen visar en gammal version | Stäng appen helt och öppna den igen. |
| Appen går inte att nå hemma | Kontrollera att PiPedal-datorn är ansluten till nätverket. Äldre wifi-kort ser inte alltid alla 5 GHz-kanaler: exemplets Broadcom-kort hittar bara nät på kanal 36 till 48, så låt routerns 2,4 GHz-nät vara på, eller lås 5 GHz-kanalen i stället för Auto. |

Mer felsökning finns i [installationsguiden](install-on-pipedal.md#troubleshooting) (på engelska).
