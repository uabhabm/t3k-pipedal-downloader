# Bruksanvisning

*[English version](manual.md)*

Så använder du TONE3000-nedladdaren med PiPedal: hur riggen kopplas, hur du provar NAM-captures genom förstärkaren, fyra sätt att hitta toner och hur du installerar dem. Exemplen utgår från riggen appen byggdes för: PiPedal på en HP EliteBook med en **Laney L5-Studio** som både USB-ljudkort och förstärkare.

Installationen beskrivs i [Install on PiPedal](install-on-pipedal.md) och den tekniska bakgrunden i [How it works](how-it-works.md), båda på engelska. Knappar och flikar heter samma sak här som i appen, alltså på engelska.

- [1. Riggen och ljudvägen](#1-riggen-och-ljudvägen)
- [2. Öppna appen](#2-öppna-appen)
- [3. Appen i korthet](#3-appen-i-korthet)
- [4. Prova ett capture i riggen](#4-prova-ett-capture-i-riggen)
- [5. Kabinett eller inte](#5-kabinett-eller-inte)
- [6. Hitta toner](#6-hitta-toner)
- [7. Installera captures](#7-installera-captures)
- [8. Tips och felsökning](#8-tips-och-felsökning)

## 1. Riggen och ljudvägen

Laney L5-Studio är två saker på en gång: ett USB-ljudkort för PiPedal och rörförstärkaren som driver din högtalarkabinett. PiPedal får den rena gitarrsignalen över USB, kör den genom NAM-capturet och skickar tillbaka resultatet över USB. L5-Studions **Re-Amp Send** ger ut det som spelas upp, och en patchkabel leder det till **FX Return**, rakt in i slutsteget.

```mermaid
flowchart LR
  G["Gitarr"] ==> IN
  subgraph L5["Laney L5-Studio"]
    IN["Frontingång<br/>HI eller LO"] ==> RAW["USB-kanal 1<br/>ren DI"]
    IN -.-> PRE["Försteg<br/>tystas av kontakten i FX Return"]
    RS["Re-Amp Send"] ==>|"patchkabel"| FXR["FX Return<br/>FX-loopens omkopplare på −10 dBu"]
    FXR ==> PA["Slutsteg"]
  end
  subgraph BOX["PiPedal-datorn (HP EliteBook)"]
    PP["PiPedal-preset<br/>TooB File Player → TooB Neural Amp Modeler"]
    DL["t3k-downloader"]
  end
  RAW ==>|"USB"| PP
  PP ==>|"USB-uppspelning"| RS
  PA ==> CAB["Din högtalarkabinett"]
  PH["Mobil eller dator<br/>appen"] -.->|"▶ Rig"| DL
  DL -.->|"laddar ner capturet"| T3K["TONE3000"]
  DL -.->|"laddar capturet"| PP
```

Tjocka pilar är ljud, streckade pilar är kommandon och nedladdningar.

**Inställningar för den här riggen:**

| Var | Inställning | Varför |
| --- | --- | --- |
| PiPedals ljudinställningar | Ljudenhet: Laney L5-Studio | Den är ljudkortet. |
| PiPedals ljudinställningar | Ingång: **bara kanal 1** | USB-kanal 1 är den rena, obehandlade gitarren. Kanal 2 innehåller Laneyns eget förstärkarljud, vilket ger dubbel behandling eller rundgång. |
| PiPedals ljudinställningar | Utgång: **båda kanalerna** | Re-Amp Send ger ut USB-uppspelningen, och med båda kanalerna spelar det ingen roll vilken sida den använder. |
| L5-Studio | Re-Amp Send → **FX Return** med en patchkabel | En kontakt i FX Return tystar Laneyns försteg, så du hör capturet genom slutsteget enbart. |
| L5-Studio | FX-loopens omkopplare på **−10 dBu**, inte Bypass | Bypass kopplar bort FX-loopen helt. −10 dBu ger den förstärkning som den instrumentnivå Re-Amp Send har behöver. Börja med låg volym. |
| L5-Studio | Koppla aldrig Re-Amp Send till **frontingången** | Frontingången går till USB-kanal 1, så PiPedals utsignal skulle komma rakt tillbaka in: rundgång. |
| L5-Studio (valfritt) | Phones Source: **USB** | Hör PiPedals utsignal i hörlurar när du övar tyst. |

**Vad det betyder för valet av captures:**

- Högtalarkabinetten är på riktigt, så **amp only-captures** är det naturliga valet, och PiPedal behöver ingen kabinett-IR. Se [Kabinett eller inte](#5-kabinett-eller-inte).
- Captures av en hel förstärkare innehåller redan ett slutsteg, och via FX Return går de dessutom genom Laneyns slutsteg. På 5 W eller 0,5 W färgar det ljudet lite, vilket oftast går bra.
- Med gitarren i frontingången kan ett pedal-capture inte läggas före Laneyns eget försteg utan rundgång. Kedja det i PiPedal i stället: först ett pedal-capture, sedan ett förstärkar-capture (två Neural Amp Modeler-block).

## 2. Öppna appen

| Från | Adress |
| --- | --- |
| Hemnätet | `https://pipedal.local:8095` eller `https://192.168.1.169:8095` |
| Var som helst | Din Cloudflare Tunnel-adress |
| Mobilen | Den installerade appen (**T3K PiPedal** på hemskärmen) |

På hemnätet varnar webbläsaren för det självsignerade certifikatet första gången; godkänn det en gång. Via tunneln kommer ingen varning, och det är också där appen kan installeras i mobilen: **Installera app** eller **Lägg till på startskärmen** i webbläsarens meny.

Första gången loggar du in på TONE3000: appen visar en kod som du anger på tone3000.com från valfri mobil eller dator. Inloggningen sparas på PiPedal-datorn, så alla mobiler och datorer som öppnar appen är inloggade som du.

För att få en ny version av appen i mobilen stänger du appen helt (svep bort den i appväxlaren) och öppnar den igen.

## 3. Appen i korthet

![Appen visar Trending, NAM A2-toner](images/overview.png)

I toppraden finns **Browse TONE3000** (TONE3000:s egen katalog, se [6.5](#65-browse-tone3000)), **Live rig** (ingångsinställningar för webbläsarspelaren) och ditt TONE3000-konto. Under den finns flikarna:

| Flik | Vad den visar |
| --- | --- |
| Trending, Latest | Det som är populärt eller nytt på TONE3000 |
| Favorites, Downloaded, Created | Dina egna listor på TONE3000 |
| Search | Textsökning med filter, om du vill begränsad till en creator |
| Search by sound | Captures som låter som ett riff eller din egen inspelning |
| Creators | TONE3000:s creators, med genvägar till deras toner |
| On PiPedal | Toner som installerats i PiPedal med den här appen |

Filtren under flikarna väljer **NAM** eller **IR**, NAM-arkitekturen (**A2** för PiPedal 2.0 och senare, som låter bättre och använder mindre CPU, eller äldre **A1**) och typ av utrustning, till exempel **Amp only**. Tryck på en ton för att öppna den.

## 4. Prova ett capture i riggen

**▶ Rig** spelar ett capture genom PiPedal och Laneyn innan du installerar något. Inget ljud skickas någonstans: capturet laddas ner till PiPedal, och gitarren stannar i riggen.

### Förhandsboarden

PiPedal har en egen preset för det här, **TONE3000 Preview**: TooB File Player följd av TooB Neural Amp Modeler, inget annat.

1. När du trycker på ▶ Rig byter PiPedal från din nuvarande preset (här **Fender Clean**) till TONE3000 Preview. Appen skapar preseten i den aktuella banken första gången och reparerar den om ett block saknas eller ligger i fel ordning.
2. Capturet laddas ner till en dold förhandsmapp och laddas in i Neural Amp Modeler.
3. **Stop and return to Fender Clean** byter tillbaka PiPedal till din preset.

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
5. Tryck på **Stop and return to Fender Clean** när du är klar, och **Install** för de modeller du gillade.

![Tonvyn med PiPedal-raden och ▶ Rig bredvid varje modell](images/tone-detail.png)

Medan ett capture spelar blir raden grön och visar vad som spelas, från vilken ton och i vilken preset. För amp only-captures bekräftar den att din gitarrhögtalare är kabinettet:

![▶ Rig spelar Brit-klippet genom ett amp only-capture](images/rig-playing.png)

### Testspela i webbläsaren

Tonvyn har också **Test play** med TONE3000:s NAM-spelare för webben, under PiPedal-raden. Den kör capturet i mobilen eller datorn och spelar genom dess högtalare eller hörlurar, med ett testklipp eller med gitarren via mobilens eller datorns eget ljudkort (**Plug in and play**, som ställs in under **Live rig**). Den är praktisk när du inte är vid riggen, men har mer fördröjning än ▶ Rig, och du hör enhetens högtalare i stället för Laneyn. Dess **Cab IR**-val påverkar bara webbläsarspelaren; välj **None (real cab)** när webbläsarspelaren matar en riktig gitarrkabinett.

## 5. Kabinett eller inte

Ett capture är antingen av förstärkaren ensam, eller av förstärkaren och en mikad högtalarkabinett. TONE3000 kallar dem **Amp only** och **Amp + Cab** (tidigare "full rig").

**I den här riggen ska kabinettet inte ingå i capturet.** Laneyns slutsteg driver en riktig högtalarkabinett, och den kabinetten är kabinettet. Ett Amp + Cab-capture innehåller redan en kabinett och en mikrofon, så genom Laneyn hör du två kabinetter: ljudet blir burkigt, mörkt och mellanregistertungt. Av samma skäl har förhandsboarden ingen kabinett-IR, och ett IR-block efter Neural Amp Modeler i dina egna presets bör kopplas förbi.

| Utgång | Bäst lämpade captures | Kabinett-IR i PiPedal |
| --- | --- | --- |
| Gitarrförstärkare och högtalare, som Laneyn och din kabinett | **Amp only** | Ingen |
| Fullregisterhögtalare (FRFR) som Spark 2, PA eller studiomonitorer | **Amp + Cab** | Ingen |
| Fullregisterhögtalare eller hörlurar, med ett amp only-capture | Amp only | Ja, efter Neural Amp Modeler |

Så hjälper appen till:

- **Amp only** i utrustningsfiltret begränsar Trending, Search och Search by sound till amp only-captures. Search by sound kommer ihåg filtret på varje enhet.
- Varje resultat och ton visar sin typ som en etikett, **Amp only** eller **Amp + Cab**.
- Medan ▶ Rig spelar säger raden om capturet passar en rigg med riktig kabinett, och varnar om den aktuella preseten har ett kabinett-IR-block efter Neural Amp Modeler.

## 6. Hitta toner

### 6.1 Trending, Latest och dina listor

**Trending** och **Latest** visar det som är populärt och nytt på TONE3000. **Favorites**, **Downloaded** och **Created** är dina egna listor; de kan filtreras på typ och titel. **☆ Favorite** i en tons vy lägger till den i Favorites, och listan är densamma som på tone3000.com.

### 6.2 Search

![Sökning på "plexi" bland amp only-captures i NAM A2](images/search.png)

Skriv ett ord, till exempel en förstärkarmodell, och tryck på **Search**. Kombinera med filtren för format, arkitektur och typ, och sortera på bästa träff, nyast, mest nedladdad eller trending. TONE3000 begränsar hur ofta API:et får söka, så för längre bläddrande är [Browse TONE3000](#65-browse-tone3000) bättre.

### 6.3 Search by sound

![Search by sound med TONE3000:s resultat för Sweet Child O' Mine-riffet](images/search-by-sound.png)

Search by sound hittar captures som låter som en inspelning. TONE3000:s modell Tone2Vec lyssnar på tonen, inte på tonerna du spelar: förstärkare, kabinett och effekter i inspelningen räknas som en del av ljudet.

1. Välj ett av de sex riffen från TONE3000:s blogginlägg (Ain't Talkin' 'bout Love, Sweet Child O' Mine, Master of Puppets, Walk, Sultans of Swing, We Will Rock You), eller tryck på **Upload a recording…** och välj 2 till 60 sekunder gitarr eller bas ensam, som WAV eller MP3. Spelaren under riffen spelar det du sökte med.
2. TONE3000 ger upp till 25 NAM A2-captures, närmast först. Siffran är likheten: 1 är identiskt. Som jämförelse säger TONE3000 att ett captures närmaste träff från en annan creator brukar ligga runt 0,88, och två slumpvisa captures runt 0,1.
3. Begränsa resultaten med typen (**Amp only** för den här riggen) och **Popular tones only**. När du ändrar ett filter söks det om direkt, utan att inspelningen laddas upp igen.
4. Varje resultat har **▶ Rig**, **Install** (bara det capturet) och **Details** (hela tonen).

För ett riff visar appen också vilken testgitarr TONE3000:s demo spelar resultaten genom, med **Use it as the rig sample**. Då spelar ▶ Rig resultaten genom samma DI-klipp som på TONE3000:s sida.

TONE3000 sparar varje inspelning du laddar upp, så varje riff laddas bara upp en gång medan appen är öppen.

### 6.4 Creators

![Creators sorterade på flest nedladdningar](images/creators.png)

Fliken **Creators** listar de som publicerar på TONE3000. Sök på användarnamn, eller sortera på flest toner, nedladdningar, favoriter eller modeller; siffran du sorterar på är markerad. **Load more** hämtar tio till.

Varje creator har två knappar:

- **Tones** öppnar Search med bara den creatorns toner. Filtren för format, arkitektur och typ gäller fortfarande, och du kan lägga till ett sökord eller byta sortering.
- **Search by sound** begränsar Search by sound till den creatorns captures, till exempel för att hitta det capture från en creator du litar på som låter mest som ett riff.

Begränsningen visas som etiketten **Only @användarnamn**, och **✕** tar bort den. **More from this creator** i en tons vy gör samma sak som Tones.

![Search begränsad till @amalgamaudio](images/creator-tones.png)

### 6.5 Browse TONE3000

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

## 7. Installera captures

I en tons vy kryssar du i de modeller du vill ha (alla är ikryssade från början; **Select none** avmarkerar dem, och **A2** och **A1** byter arkitektur) och trycker på **Install N models to PiPedal**. Enskilda resultat i Search by sound har en egen **Install**.

- Nedladdningarna körs i bakgrunden; panelen i nedre högra hörnet visar förloppet.
- NAM-captures installeras i PiPedals mapp `NeuralAmpModels/<tonens namn>/` och IR:er i `CabIR/<tonens namn>/`, med samma mappnamn, infokort och bild som PiPedals inbyggda TONE3000-nedladdare använder.
- I PiPedal laddar du capturet i TooB Neural Amp Modelers filbläddrare, i vilken preset som helst, och sparar preseten.

![On PiPedal: toner installerade med den här appen](images/installed.png)

Fliken **On PiPedal** listar tonerna som installerats med den här appen, för valt format, med antalet filer. Öppna en ton härifrån för att prova andra modeller med ▶ Rig eller installera fler. Toner du tar bort i PiPedals filbläddrare försvinner från listan.

## 8. Tips och felsökning

| Problem | Gör så här |
| --- | --- |
| ▶ Rig säger att preseten har osparade ändringar | Spara preseten i PiPedal, eller ladda om den för att slänga ändringarna, och tryck på ▶ Rig igen. |
| Raden säger att PiPedal inte går att nå | PiPedals tjänst körs inte, eller appen körs på en annan dator än PiPedal. |
| Inget ljud med ▶ Rig | Kontrollera patchkabeln från Re-Amp Send till FX Return, FX-loopens omkopplare på −10 dBu, PiPedals utgång på båda kanalerna och volymen. |
| Tjut eller rundgång | Re-Amp Send sitter i frontingången, eller PiPedal läser ingångskanal 2. Använd FX Return och bara ingångskanal 1. |
| Burkigt eller mörkt ljud genom Laneyn | Capturet innehåller en kabinett, eller ett kabinett-IR-block är aktivt efter Neural Amp Modeler. Använd Amp only-captures och koppla förbi IR:en. |
| Sample spelar inte | Installera ffmpeg och ställ in PiPedal enligt [installationsguiden](install-on-pipedal.md#5-pipedal-settings-for--rig-sample-tracks). |
| Appen visar en gammal version | Stäng appen helt och öppna den igen. |
| Appen går inte att nå hemma | Kontrollera att PiPedal-datorn är ansluten till nätverket. Dess gamla Broadcom-wifi hittar bara 5 GHz-nät på kanal 36 till 48, så låt routerns 2,4 GHz-nät vara på (kanal 1, 6 eller 11), eller lås 5 GHz-kanalen till 36–48 i stället för Auto. |

Mer felsökning finns i [installationsguiden](install-on-pipedal.md#troubleshooting) (på engelska).
