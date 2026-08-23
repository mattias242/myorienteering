# Krav

Varje krav refereras från feature-filerna i `features/`. Ett krav är formulerat som
orienterarens behov, inte som en teknisk lösning.

## Spegling av data

**KRAV-1.** Systemet hämtar aldrig data från Eventor eller WinSplits när en användare klickar.
All visning sker ur den lokala spegeln. Skäl: Eventors villkor kräver att data mellanlagras,
all API-trafik loggas hos dem och klubbnyckeln kan stängas av vid för stora trafikmängder.
Synk sker som eget jobb, med cursors (`fromModifyDate` respektive `since`) för att bara hämta
det som ändrats.

**KRAV-2.** Om-synk av samma data skapar inga dubbletter. Ett resultat identifieras av
(race, klass, person) och skrivs över vid ny hämtning. Skäl: synken kommer köras om varje gång
någon trycker på knappen, och efter en tävling laddas resultat ofta upp i flera omgångar.

**KRAV-3.** Sträcktider lagras rått som de levereras — kumulativa sekunder från start.
Sträcktiden för en enskild sträcka härleds vid läsning. Skäl: rådata förblir sanning och kan
omtolkas när analysalgoritmen ändras, utan ny synk.

**KRAV-4.** Resultat kan komma från tre källor: Eventor, WinSplits och en lokal IOF XML-fil
(export från MeOS eller OLA). Källan lagras per resultat. Skäl: klubbträningar och KM laddas
ofta aldrig upp till Eventor eller WinSplits, men är precis de lopp man springer flest av.
Verifierat exempel: `../meos-receipt/resultat_export.xml`.

## Analys

**KRAV-5.** Tidsförlust per sträcka beräknas enligt WinSplits publicerade algoritm, så att våra
siffror går att jämföra med det orienterare redan är vana vid:
prestationsindex per sträcka = medel(25 % snabbaste sträcktiderna) / löparens sträcktid;
normalprestation = median av löparens prestationsindex; förväntad tid = medel(25 % bästa) /
normalprestation; bom när avvikelsen överstiger **både** en tröskel i sekunder och en i procent
(default 20 s och 20 %).

**KRAV-6.** Normalprestationen beräknas som **oviktad** median, medan WinSplits viktar med
sträcklängd. Skäl: sträcklängder per sträcka finns inte i den data vi kan hämta (endast total
banlängd). Avvikelsen är medveten, dokumenterad och mäts mot WinSplits eget facit i
korsvalideringen. Åtgärdas när kontrollkoordinater blir tillgängliga.

**KRAV-7.** I klasser med för litet underlag redovisas ingen bomanalys, i stället för en
opålitlig sådan. Med få löpare blir "25 % snabbaste" en enda löpare och måttet brus.
Gräns: minst 3 löpare i jämförelseunderlaget per sträcka (`MIN_UNDERLAG` i `lib/analys.js`).

**KRAV-8.** Löpare med felstämpling eller avbrott ingår inte i underlaget för "25 % snabbaste",
men analyseras själva på de sträckor där de har giltiga tider. Skäl: en löpare som brutit har
ofta rimliga tider fram till avbrottet, och de är värda att analysera.

**KRAV-9.** Analysen valideras mot WinSplits egen bomanalys via deras
`PUT /classes/csv`-endpoint på minst fem verkliga klasser av olika storlek. Skäl: testsviten
bevisar att koden gör vad vi tror — korsvalideringen prövar om vi trott rätt saker.

## Orienterarens vy

**KRAV-10.** Startsidan visar kommande tävlingar man är anmäld till och de senaste resultaten
med bomsammanfattning, utan att användaren behöver välja tävling först. Skäl: det är de två
frågor man har flest gånger per säsong.

**KRAV-11.** Tävlingsvyn visar sträcktidstabellen med samma informationsinnehåll som WinSplits
(sträcktid, kumulativ tid, placering per sträcka, snabbaste tid markerad, bommar markerade,
felfri tid) och fungerar på mobilskärm. Trösklarna för bom går att ändra i vyn.

**KRAV-12.** Man kan följa 5–10 konkurrenter eller vänner. Systemet föreslår kandidater ur de
klasser man själv sprungit, rangordnade efter antal gemensamma starter och tidsnärhet.
Skäl: man vet oftast vilka man vill jämföra sig med, men inte deras person-id.

**KRAV-13.** Jämförelse mot en följd konkurrent visar både faktiskt resultat och resultat räknat
på felfri tid. Skäl: "vem är snabbast när ingen bommar" är en annan och ofta mer användbar fråga
än vem som vann.

**KRAV-14.** Träningsinsikter härleds ur mönster över flera lopp och redovisas alltid med sitt
belägg (till exempel "7 av 11 bommar låg på sträcka 1–3"). Skäl: ett råd utan underlag går inte
att värdera, och orienteraren ska kunna avfärda det.

**KRAV-21.** Från sträcktidstabellen tar jag mig vidare till klassens officiella resultatlista
i Eventor och till klassens rutter i Livelox, utan att leta upp tävlingen på nytt. Skäl:
analysen säger var jag tappade tid men inte var i skogen det hände, och att öppna ett annat
system och söka fram samma tävling en gång till är steget man i praktiken hoppar över.

Länkarna visas bara för lopp med källan Eventor. Ett lopp som lästs in ur en IOF-fil finns
inte där, och `lib/iof.js` skriver dessutom in filens eventId i samma nummerrymd som Eventors
(KRAV-4) — länken skulle alltså peka på någon annans tävling.

Livelox-länken byggs blint: att i förväg fråga om de har rutter för klassen vore ett anrop
vid visning (KRAV-1). Eventor gör likadant på sin egen resultatlista. Länkarna lämnar ingen
referrer, eftersom våra egna adresser bär person-id (KRAV-15).

**KRAV-22.** Jag väljer konkurrenter genom att se dem, inte genom att läsa en lista, och
jag kan avgränsa till sprint, medel eller lång. Diagrammet ställer motståndarens **grundfart**
(felfri tid mot min) mot hur mycket hen **själv tappar på bommar**, med antalet gemensamma
starter som bubbelstorlek. Skäl: en resultatlista blandar ihop två helt olika motståndare —
den som är snabbare än jag och den som bara bommade mindre. Den förstas försprång måste jag
träna bort, den andras kan jag ta igen genom att gå rent, och det avgör vem det är meningsfullt
att jämföra sig med. Distansen avgör samma sak: sprintkonkurrenter och långdistanskonkurrenter
är sällan samma personer.

Distansen hämtas ur `WRSInfo` i Eventors kalender, inte per tävling — ett anrop täcker ett helt
datumintervall (KRAV-1). Lopp utan känd distans, som PreO och klubbträningar ur fil, får ingen
distans och faller bort när man filtrerar i stället för att gissas in i fel fack.

**KRAV-23.** Stafetterna finns i spegeln som lag och sträckor, inte bara som tomma
tävlingar. Skäl: en klubbstafett är för många den enda tävlingen på hela året man springer
för någon annan än sig själv, och i dag är den osynlig — en medlem som bara sprungit stafett
finns inte ens som profil. Ett lag identifieras av tävling, klass och lagnamn; lagnamnet
och inte klubben, eftersom kombinationslag över klubbgränser är vanliga
("Centrum OK / … / Stenungsunds OK 2"). Samma löpare kan springa flera sträckor i samma lag
— fyrasträckorsstafetter körs regelmässigt av två löpare saxat — och spegeln måste rymma det
utan att den ena skriver över den andra (KRAV-2).

**KRAV-24.** Stafett analyseras på sträckans totaltid, aldrig per kontrollsträcka. Skäl:
stafettbanor är gafflade, och gafflingsgrupperna är små — på en uppmätt DM-stafett hade nio
löpare på samma sträcka sju olika kontrollmängder, med som mest två löpare i en grupp. En
bomanalys på det underlaget vore inte osäker utan påhittad, och samma princip gäller som i
KRAV-7. Sträckans totaltid är däremot jämförbar: gafflingsvarianterna är konstruerade för att
vara lika långa.

**KRAV-25.** Klubben ser sin egen sammansättning: hur många som är aktiva över åren, hur
åldrarna fördelar sig, vilka som är nya och vilka som slutat synas, och vad klubben faktiskt
springer. Skäl: det är styrelsens frågor, inte löparens, och ingen av dem går att svara på i
en vy som utgår från en enskild person. Återväxten syns först när åldrarna ställs bredvid
varandra.

Födelseår och kön lagras **bara för den egna klubbens medlemmar**, och hämtas ur den
medlemslista vi redan läser — ingen ny trafik. Eventor lämnar ändå bara året, aldrig datumet.
Skäl: spegeln bär personuppgifter om drygt 30 000 löpare som aldrig bett om att finnas där
(KRAV-15), och att veta deras ålder och kön behövs inte för någon fråga systemet ställer.
Klubbens egna medlemmar är en annan sak: det är klubbens egna uppgifter, och de finns redan
i medlemsregistret.

**KRAV-26.** Medlem är den som betalar, inte den som råkat springa för klubben. Systemet
läser klubbens egen medlemsförteckning och låter den avgöra vem klubbvyn räknar. Skäl: tre
källor sa tre olika saker om samma klubb — spegeln 206, Eventors medlemslista 189 och den
betalande förteckningen 186. Spegelns `person.organisation_id` sätts från ett resultat och
revideras aldrig, så den som bytt klubb står kvar för alltid. Eventors lista visar vad
klubben registrerat där, vilket inte är samma sak som vad någon betalar för.

Matchningen sker på namn plus födelseår och **gissar aldrig**: den som inte matchar
redovisas för hand. Skäl: två pojkar födda 2007 hette Hugo i samma klubb, och bara den ena
är medlem. Namn ensamt hade tagit fel person.

Ur förteckningen lagras enbart namn, födelseår, kön och medlemstyp. E-post, telefon,
adress och målsmansuppgifter läses aldrig in. Skäl: exporten ur medlemssystemet bär allt
det, inklusive kontaktuppgifter till minderårigas målsmän, och ingen fråga systemet
ställer behöver dem. Det som aldrig lagras kan aldrig läcka.

## Utveckling över tid

**KRAV-17.** Jag vill veta om jag blivit bättre, skilt från om banorna varit lättare.
Systemet redovisar min utveckling som en förmågekurva över tid, med osäkerhetsband, och
uttrycker förändringen i procent mot en tidigare tidpunkt. Skäl: dagens trendgraf visar
normalprestation, som bara är definierad relativt den klass jag sprang den dagen. Den
blandar därför ihop min utveckling med underlagets svårighet, och går inte att dra
slutsatser av. Detta är den fråga orienteraren har flest gånger per säsong och den enda
av systemets fyra grundfrågor som inget befintligt verktyg besvarar.

**KRAV-18.** Sträckans svårighet skattas ur observerade tider i stället för att hämtas
som längd. Skäl: sträcklängder finns inte i den data vi kommer åt (KRAV-6), men de
behövs inte — det som ska jämföras är hur mycket tid en sträcka kostar. Skattningen ska
kunna visas stämma mot verklig banlängd där den råkar vara känd.

**KRAV-19.** En skattning av förmåga eller sträcksvårighet får bara redovisas när den
vilar på tillräckligt underlag, och ska då alltid åtföljas av sin osäkerhet. Skäl: samma
princip som KRAV-7 — hellre ingen siffra än en opålitlig, och ett mått utan osäkerhet
inbjuder till fel slutsats.

## Integritet

**KRAV-15.** Speglad data innehåller personuppgifter om andra än användaren och lämnar aldrig
maskinen i v1. `data/` är gitignorerad och testfixturer avidentifieras innan de checkas in.

**KRAV-20.** Spegeln behåller bara de klasser där någon av profilerna faktiskt sprungit.
Övriga resultat gallras bort, liksom de personer som därefter inte förekommer någonstans.
Skäl: uppgiftsminimering (art. 5.1 c). Vi har inget ändamål för de drygt 200 000 resultat
som tillhör klasser ingen av oss deltagit i — de kom med på köpet eftersom Eventor bara
kan leverera en hel tävling åt gången, inte en enskild klass. Klassen behålls däremot
**i sin helhet**: analysen behöver klasskamraternas tider för sin 25 %-referens, så att
gallra bort andra löpare i en klass vi sprungit skulle förstöra själva analysen.

Profiler och följda konkurrenter behålls alltid, även utan resultat.

## Begriplighet

**KRAV-16.** Varje mått gränssnittet visar går att få förklarat på plats, utan att lämna
sidan: en (i)-ikon vid siffran fäller ut vad måttet betyder och hur det räknats fram.
Skäl: ett mått ingen förstår är värre än inget mått, eftersom det inbjuder till fel
slutsats. Tydligast med felfri tid — att skillnaden mot en konkurrent **växer** när
bommarna räknas bort betyder att motståndaren tappade mer än användaren, alltså motsatsen
till vad man först läser in i den. Förklaringen fälls ut vid tryck och inte vid hover,
eftersom sidan mest används i mobilen.

---

## Korsvalidering mot WinSplits (KRAV-9), mätt 2026-08-21

Underlag: SAIS-trampen medel 2026, 14 klasser, 134 löpare med ren stämplingsdata.

> **Ommätt 2026-08-22: 8 klasser, 69 löpare, 58 % enighet.** Siffran nedan gäller alltså
> inte längre ordagrant. Skälet är inte att analysen blivit sämre utan att **gallringen**
> (KRAV-20) krympte spegeln från 266 581 till 48 551 resultat — klasser där ingen profil
> sprungit finns inte kvar att jämföra. Verifierat genom att köra korsvalideringen med och
> utan den nya underlagsspärren på prestationsindex: **bit för bit identiskt utfall**, så
> skillnaden mot 63 % kommer från underlaget, inte från koden. Vill man mäta mot de
> ursprungliga 14 klasserna måste tävlingen synkas om i sin helhet först.

| Mått | Resultat |
|---|---|
| Exakt enighet (samma antal bommar, tidsförlust inom 15 s) | **63 %** |
| Tidsförlust inom 60 s från WinSplits | **84 %** |
| Systematisk avvikelse | **−20 s** (vi hittar något mindre bommad tid) |

Parametersvep bekräftar den dokumenterade algoritmen: median ger 63 % mot
medelvärdets 46 %, och 25 %-underlaget är nära optimum (0,20 → 66 %, 0,30 → 54 %).
Skillnaden mellan 0,20 och 0,25 ligger inom bruset för en enskild tävling, så
den dokumenterade fjärdedelen behålls i stället för att anpassas till ett stickprov.

Den systematiska avvikelsen på −20 s är förenlig med KRAV-6: vår normalprestation
är oviktad. Avvikelserna är nästan alltid att vi hittar **en** bom färre, vilket är
väntat vid en tröskel — sträckor som ligger precis på gränsen tippar åt olika håll.
Att i stället räkna om normalprestationen utan bomsträckorna prövades och gjorde
det sämre (snittavvikelsen slog över till +43 s).

**Datakvaliteten i skarpa resultat är sämre än väntat:** 86 av 155 löpare på
SAIS-trampen hade stämplingar ur ordning, alltså kontrollenheter med felställd
klocka. WinSplits avstår från bomanalys för sådana löpare, och det gör vi också.

## Modellen mot dagens beräkning (KRAV-17), mätt 2026-08-21

Underlag: 1 800 klasser ur spegeln — de där minst en profil sprungit. 587 553 sträckor,
var tionde undanhållen. Båda metoderna anpassade på exakt samma träningsmängd och mätta
på exakt samma 55 948 undanhållna sträckor, med samma uteslutningsregler.

| Metod | log-RMSE (undanhållen data) |
|---|---|
| Dagens beräkning (medel av 25 % snabbaste / normalprestation) | 0,2677 |
| **Modellen (λ = 2)** | **0,2586** |

**Modellen är 3,4 % bättre.** Parametersvep på samma data: λ = 0 → 0,2588, λ = 1 → 0,2586,
λ = 2 → 0,2586, λ = 4 → 0,2589, λ = 8 → 0,2599. Att krympning över huvud taget hjälper är
poängen: det betyder att information från löparens *andra* lopp förbättrar skattningen i
det här loppet.

Vinsten i RMSE är blygsam och det är väntat. Värdet ligger inte där, utan i att `alfa` och
`delta` är jämförbara **mellan** lopp — vilket normalprestationen aldrig kan bli, eftersom
den bara är definierad relativt den klass man sprang den dagen.

Två felmätningar på vägen, dokumenterade för att de är lätta att göra om:
**in-sample-jämförelsen** gav 0,2594 och var värdelös (modellen har en parameter per
ungefär åtta observationer, så in-sample-anpassning ser konstlat bra ut), och **sträckor
utan träningsunderlag** måste uteslutas ur båda metoderna — annars gissar modellen en
sekund och felmåttet exploderar.

```bash
node tools/utvardera-modell.mjs        # kör om mätningen
```

## Verifierat i M0-spiken (2026-08-21)

- API-nyckeln tillhör **Stenungsunds OK (organisation 361)** — inte Uddevalla OK.
- `GET /results/person` fungerar för **personer i vilken klubb som helst**, med sträcktider.
  Verifierat: Uddevalla OK och IK Stern gav 18, 14 och 24 resultatlistor med splits.
  Planens största risk är därmed avförd — Eventor kan vara primärkälla för resultat.
- `GET /entries` kräver **både** `fromEventDate` och `toEventDate`, annars 400 Bad Request.
  Samtliga `include*`-flaggor fungerar när båda datumen finns med.
- WinSplits öppna API svarar utan nyckel; `eventor:`-referenser finns i svaren och ger
  mappningen mellan systemens tävlings-id:n.
