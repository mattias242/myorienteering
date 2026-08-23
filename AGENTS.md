# AGENTS.md

Orienterarcentrerat analyssystem. Eventor och WinSplits är datakällor, orienteraren är
mitten. Systemet ska besvara: *Blir jag bättre? Var tappade jag tid? Hur ligger jag till
mot dem jag jämför mig med? Vad ska jag träna på?*

Systerprojekt till `../meos-receipt`, men med en annan ambition. Kvittot **datoriserade**
en befintlig artefakt — papperslappen blev en webbsida. Det här ska **digitalisera**:
ändra arbetsflödet, inte flytta WinSplits tabell till en ny URL. Bygger du något som bara
visar samma sak som Eventor redan visar, har du byggt fel sak.

## Kommandon

```bash
npm start                    # http://localhost:3457
npm test                     # enhetstester (node:test)
npm run bdd                  # scenarier (cucumber, svenska)
npm run verify               # båda — definition of done före commit
npm run synka                # fyll spegeln från Eventor
node tools/synka.mjs --ar 2019            # ett år bakåt
node tools/synka.mjs --fil resultat.xml   # IOF XML från MeOS eller OLA
node tools/lagg-till-medlem.mjs --status  # klubbgenomgångens läge
node tools/korsvalidera-winsplits.mjs     # mät analysen mot WinSplits facit
node tools/modellera.mjs                  # anpassa förmågemodellen mot spegeln
node tools/utvardera-modell.mjs           # mät modellen mot dagens beräkning
node tools/gallra.mjs                     # torrkör uppgiftsminimering (--skarpt raderar)
node tools/uppdatera-stafetter.mjs        # hämta om stafetter när ett fält tillkommit
node tools/synka-stafetter.mjs --från 2019-01-01   # bakåtsynk av bara stafetter
node tools/spike-eventor.mjs              # prova API:erna med riktig nyckel
```

## Arbetssätt (obligatoriskt)

KRAV i `docs/KRAV.md` → Gherkin i `features/` (svenska, `# language: sv`) → enhetstest →
kod → `npm run verify` grönt → liten commit på `main`. Inga långlivade brancher.

Kraven är formulerade som orienterarens behov med ett **skäl**, inte som tekniska
lösningar. Lägger du till ett krav, motivera det på samma sätt.

## Arkitektur

```
Eventor API ──┐
WinSplits ────┼─ lib/synk.js ─→ lib/db.js (SQLite-spegel) ─→ server.js ─→ public/
IOF XML-fil ──┘                    ↑ läser bara spegeln    ├ lib/analys.js
                                   │                       └ lib/modell.js
              tools/modellera.mjs ─┘  (batchjobb, som synken — aldrig per anrop)
```

| Fil | Ansvar |
|---|---|
| `lib/analys.js` | bomanalysen — ren kärna utan IO, projektets värde |
| `lib/modell.js` | förmågemodellen — skiljer utveckling från banornas svårighet |
| `lib/db.js` | spegeln (`node:sqlite`), schema och frågor |
| `lib/eventor.js` | Eventor-klient; **all** trafik dit går genom den och loggas |
| `lib/eventor-xml.js` | Eventors eget XML-format |
| `lib/iof.js` | IOF XML 3.0 (MeOS, OLA, WinSplits) |
| `lib/synk.js` | synkjobb och filimport |
| `lib/klunga.js` | drag- och hängindex, tid vunnen på hängning |
| `lib/konkurrenter.js` | förslag, head-to-head, trend, insikter |
| `lib/winsplits-facit.js` | korsvalidering mot WinSplits egen analys |
| `lib/tid.js` | tidsparsning och formatering |
| `lib/lankar.js` | länkarna ut till Eventor och Livelox — ren strängbyggnad |
| `public/styles.css` | designsystemet — palett, typografi, skal |
| `public/fonts.css` | självhostade @font-face, genererad |
| `lib/klubb.js` | klubbens sammansättning — aktiva, åldrar, nya och slutade |
| `public/hjalptexter.js` | förklaringarna i gränssnittet, ren data |
| `public/hjalp.js` | (i)-ikonerna och panelerna |

`createApp(config)` i `server.js` lyssnar inte själv — det gör `index.js`, och testerna
startar den på port 0. Env läses bara i `index.js`.

### Regler som är lätta att bryta

- **Sträckans identitet är kontrollkodsparet, inte ordningstalet.** En löpare med en
  extrastämpling får alla följande sträckor förskjutna ett steg. Jämförs de på ordning
  ställs fel sträcka mot fel referens och löparen ser ut att ha bommat hela resten av
  banan. Nyckeln är `frånKod>tillKod` (`s.nyckel` i `lib/analys.js`).
- **Stämplingar ur ordning är regel, inte undantag.** På SAIS-trampens medeldistans 2026
  hade **86 av 155** löpare en kumulativ tid som motsäger banans ordning — kontrollenheter
  med felställd klocka. En sådan tid gör både sträckan dit **och** sträckan därifrån
  omätbar, eftersom den senare spänner över två sträckor. Hellre ingen siffra än en
  påhittad. WinSplits gör samma sak.
- **En negativ tid är ingen tid.** Eventor skriver ibland `-82:00` som sträcktid och
  måltider som ligger före starttiden. I en skarp spegel var 236 kumulativa splits och 25
  sluttider negativa sedan 2022, varav nio på resultat med status OK — och de gick rakt in i
  bomanalysen. `tillSekunder` ger `null` för dem, och `städaNegativaTider` nollar de som redan
  hunnit sparas. Minustecknet gällde dessutom bara första fältet, så `-1:05:30` räknades som
  −3270 i stället för −3930.
- **Tider är sekunder internt.** Eventors eget XML skriver `29:23`, IOF XML skriver rena
  sekunder. All tolkning sker i `lib/tid.js`. Saknad tid är `null`, aldrig `0` — en
  kontroll utan tid betyder trasig enhet, inte att löparen var där på noll sekunder.
- **Splits lagras rått och kumulativt** (KRAV-3). Sträcktider härleds vid läsning, så att
  rådatat kan omtolkas när algoritmen ändras utan ny synk.
- **`/results/person` ger bara personens eget resultat per klass**, inte hela klassen.
  Analysen behöver klasskamraternas tider för sin 25 %-referens, så synken hämtar först
  `/results/person` (vilka lopp) och sedan `/results/event` (hela klassen).
- **Rotelementet skiljer sig mellan endpointerna.** `/results/person` svarar med
  `ResultListList`, `/results/event` med en bar `ResultList`. En parser som bara känner
  den ena får noll träffar på den andra — utan felmeddelande.
- **`/entries` kräver både `fromEventDate` och `toEventDate`.** Utan den senare kommer
  `400 Bad Request` utan förklaring.
- **Ingen visning får gå direkt mot Eventor** (KRAV-1). Deras villkor kräver mellanlagring,
  all trafik loggas hos dem och nyckeln kan stängas av. `api_logg`-tabellen visar vad vi
  har belastat dem med. Klubbnyckeln är en värdehandling och hör hemma server-side.
- **Normalprestationen är en oviktad median** (KRAV-6). WinSplits viktar med sträcklängd,
  men sträcklängder per sträcka finns inte i någon data vi kommer åt. Avvikelsen är
  medveten och mätt: **63 % exakt enighet med WinSplits, 84 % inom 60 sekunder**, med en
  systematisk bias på −20 s. Ändrar du algoritmen, kör om korsvalideringen.
- **Medianen, inte medelvärdet.** Parametersvep mot skarp data: median 63 %, medelvärde
  46 %. Att räkna om normalprestationen utan bomsträckorna prövades och gjorde det sämre
  (biasen slog över till +43 s).
- **En genomgång som upptäcker nya poster medan den pågår får inte läsa listan en gång.**
  Varje speglad tävling avslöjar klubbkamrater som inte stod på medlemslistan. Fråga
  spegeln om nästa obehandlade varje varv (`nästaObehandlad()`), annars missas de tyst.
- **Profilen bärs i adressen och menylänkarna byggs vid sidladdning.** Byter användaren
  profil måste länkarna skrivas om (`sättProfil` → `uppdateraNavProfil`), annars visar
  nästa sida fel person — och följningar sparas på fel profil.
- **Person-id hör inte hemma i statistik.** Adresserna bär `?profil=` och `?race=`, så
  Umami-scriptet har `data-exclude-search="true"`. Utan det byggs ett register över vilka
  löpares profiler som tittas på.
- **Allt från Eventor escapas innan det blir HTML.** Löparnamn är främmande data; använd
  `esc()` i `public/gemensam.js`.
- **71 % av starttiderna är tilldelade, inte verkliga.** Ligger starttiden på hel minut är
  den lottad; sekunder betyder stämplande start. Det följer tävlingstyp — Veteran-OL har
  verklig start, mästerskap har lottad. Klunganalysen är exakt på de förra och bygger på
  antagandet "startade i tid" på de senare, vilket vyn måste säga ut.
- **Klunganalysens teckenkonvention:** `d = motpartens klockslag − mitt`. Positivt betyder
  att jag ligger *före*. Kastar man om det byter drag och häng plats, och felet syns inte
  i småklasser där alla ändå får noll.
- **"Sträcka" betyder kontrollsträcka. Stafettsträckan heter `stafettsträcka`.** Homonymen
  är den lättaste fällan i hela stafettstödet: `s.nyckel`, `antal_sträckor` och
  `strack_svarighet` handlar alla om sträckan mellan två kontroller, medan `stafettsträcka`
  är etappen en löpare springer i ett lag. Korta aldrig ned det.
- **Födelseår och kön lagras bara för den egna klubbens medlemmar** (KRAV-25), ur
  medlemslistan. Resultatspeglingen ser samma uppgifter för 30 000 främmande löpare och får
  aldrig skriva dem — spegeln har ingen fråga som behöver dem. Eventor lämnar ändå bara året.
  Medlemslistan hämtas som mest en gång per dygn; `--tvinga-lista` behövs när ett nytt fält
  tillkommit, annars står det tomt till i morgon.
- **Lagsträckor hör inte hemma i loppistan heller.** `db.resultatFörPerson` utelämnar dem
  som standard. Analysen kan inte ge dem underlag, så de visades som "för litet underlag" med
  noll i klassen och länkade till en tom sträcktidstabell — det läses som en misslyckad analys,
  inte som en stafett. `{ inkluderaLag: true }` för den som vill ha dem.
- **Lagsträckor får aldrig in i `analyseraKlass`.** `db.klassResultat` filtrerar på
  `lag_id IS NULL` just därför. Stafettbanor är gafflade — på en uppmätt DM-stafett hade nio
  löpare på samma sträcka sju olika kontrollmängder — och analysen förutsätter samma bana.
  Utan spärren blir bomanalysen tyst fel (KRAV-24). Lagens sträckor läses med `lagResultat`.
- **Bakåtsynka aldrig med `synka.mjs --ar`.** Gallringen har tagit bort de klasser ingen
  profil sprungit, och en bakåtsynk hämtar hem alltihop igen för att sedan gallras bort på
  nytt — hundratals anrop i onödan (KRAV-1). `tools/synka-stafetter.mjs` hämtar bara lopp
  som innehåller lag.
- **25manna har parallella stafettsträckor.** Flera löpare i samma lag springer sträcka 3
  samtidigt, på olika banor. `LegOrder` skiljer dem, och utan den är "sträcka 3" inte en bana
  utan flera — då går den inte att jämföra mellan lag. Sparas som `stafettsträcka_ordning`.
- **Ett lag identifieras av namn *plus* nummerlapp.** Verifierat skarpt: "Eds SK 1" fanns
  två gånger i klass D 21, ett med status OK och ett som inte startade. Bara lagnamnet som
  nyckel slog ihop dem och tappade det ena.
- **`<TeamResult><Time>` är inte lagets totaltid** utan sista sträckans — mätt på 219 lag
  stämde det i 216, och det var aldrig summan. Eventors eget format har ingen publicerad DTD
  eller XSD. I **IOF XML 3.0**, som Eventor lämnar på `/results/event/iofxml`, finns inget
  `<Time>` på `TeamResult` alls: lagets tid ligger i `OverallResult` på sista sträckan. Det
  är den vi läser. Räkna den **inte** som mål minus start — vid omstart hoppar väggklockan
  över gapet, och för ett felstämplat lag hittar den på en tid som inte finns. Korsvaliderat
  mot IOF 3.0 för samma tävling: noll avvikelser.
- **Samma löpare kan bära flera stafettsträckor.** Fyrasträckorsstafetter körs regelmässigt
  av två löpare saxat — sträcka 1 och 3 mot 2 och 4. Därför ingår `stafettsträcka` i
  `idx_resultat_nyckel`, och därför måste det gamla tabellvillkoret byggas bort
  (`säkerställResultatnyckel`).
- **Prestationsindex kräver underlag, precis som bomflaggan.** En sträcka bara en löpare
  sprungit har sig själv som referens: `topp` blir hens egen tid och `pi` exakt 1,0. Utan
  spärren späds normalprestationen ut mot 1 av påhittade ettor och analysen blir *tyst fel*
  i stället för utebliven. Uppstår vid extrastämplingar — och skulle uppstå på varje gafflad
  bana, vilket är hela skälet till att stafett inte får analyseras per kontrollsträcka.
- **Gallringen får inte ta bort racet för en tävling vi är anmälda till.** Anmälan hänger på
  `event`, men datumet bor på `race` — skal-racet som `synkaAnmälningar` lägger. Raderas det
  vet startsidan inte när tävlingen går. Felet är dessutom **självläkande framåt och permanent
  bakåt**: nästa anmälningssynk återskapar racet för tävlingar inom fönstret dag→+6 mån, men
  aldrig för en som redan varit. Därför syntes det bara på Älghandikappen 2026-08-20, som låg
  kvar under "kommande" i en dag innan någon märkte det.
- **En anmälan utan känt datum är inte kommande.** `kommandeAnmälningar` hade
  `HAVING datum IS NULL OR datum >= ?`, vilket gjorde varje datumlös anmälan evigt kommande —
  och dolde gallringsbuggen ovan. Hellre ingen rad än en tävling som varit, samma princip som
  hellre ingen sträcktid än en påhittad.
- **Gallringen får aldrig ta bort klasskamrater ur en klass vi sprungit** (KRAV-20).
  Analysen behöver deras tider för sin 25 %-referens. Klassen behålls i sin helhet eller
  inte alls. `tools/gallra.mjs` torrkör som standard och vägrar helt om det inte finns
  någon profil — utan profiler är "klasser en profil sprungit" tomt, och gallringen
  skulle radera hela spegeln.
- **Räkna klassanalysen en gång per lopp, inte en gång per konsument.** `trend`,
  `insikter` och `placeringarÖverTid` gjorde var sin identisk genomgång av samma lopp.
  På en profil med 153 lopp blev det 459 `analyseraKlass` för en sidladdning och 1,3 s
  svarstid på NAS:en. Genomgången ligger i `analyseradeLopp()`; de tre tar utfallet.
  Lägger du till en fjärde konsument, låt den ta samma utfall.
- **Förhämtningen måste tömmas när underlaget ändras.** `glömFörhämtat()` körs vid synk,
  profilbyte och följ/avfölj. Utan det visar nästa sida siffror från före ändringen, och
  felet ser ut som att skrivningen inte gick igenom.
- **Inga externa resurser i gränssnittet utom Umami.** Typsnitten ligger i
  `public/fonts/` och är hämtade en gång, inte länkade till Google vid körning: spegeln bär
  personuppgifter om drygt 30 000 löpare, och en typsnittshämtning berättar för tredje part
  vem som tittar (KRAV-15). Tjänsten har dessutom ingen publik ingress, så en extern hämtning
  kan helt enkelt misslyckas.
- **Paletten bär betydelse, inte bara stil.** Magenta är kursens färg och därmed banan —
  länkar, aktiv meny och **bommar**. Grönt är skog och betyder **rent**: snabbaste sträckan
  och bra värden. Konturbrunt är mellanläget. Byter du en kulör mot en annan för att den är
  snyggare, byter du också vad tabellen säger.
- **`.nyckeltal > div`, inte `.nyckeltal div`.** Etikett och värde är också `div`:ar. Utan
  barnväljaren får de cellens padding och skiljelinjer, och varje nyckeltal ser ut som två
  inramade rutor.
- **Externa länkar måste ha `rel="noreferrer"`.** Våra egna adresser bär `?profil=` och
  `?race=`. Utan den skickas hela URL:en som `Referer` till Eventor och Livelox — person-id
  och allt. Samma skäl som `data-exclude-search` på Umami-scriptet (KRAV-15).
- **Livelox etappsuffix måste vara identiskt på båda parametrarna.** `eventExternalIdentifier`
  och `classExternalId` bär båda `-{etappnummer}` (`0:55613-1` och `665750-1`). Skiljer de sig
  visar Livelox fel etapp utan att klaga. Numret kommer från `race.nummer`, som `lib/eventor-xml.js`
  slår upp på `EventRaceId` i `<Event>`-elementets `<EventRace>`-lista — **inte** på arrayindex.
- **Flerloppsevent filas i dag under etapp 1.** `lib/eventor-xml.js` tar `EventRace[0]` för hela
  `<ResultList>`, medan den rätta etappen per klass står i `EventClass/ClassRaceInfo/EventRaceId`.
  Spegeln har noll flerloppsevent, så det slår inte till — men den dag ett speglas blir både
  `race.id` och etappnumret fel, och då pekar båda de externa länkarna på fel etapp. Att gruppera
  klasserna per `ClassRaceInfo` är nästa steg; uppslagningen på `EventRaceId` finns redan så att
  `nummer` blir rätt automatiskt när det görs.
- **WinSplits publicerade räkneexempel för hängindex innehåller ett räknefel** — de skriver
  `(69+100)/2 = 34,5`, vilket blir 84,5. Reglerna är entydiga, exemplet är det inte; använd
  det inte som facit.

### Förmågemodellen (KRAV-17, KRAV-18, KRAV-19)

`lib/modell.js` anpassar `log(sträcktid) = form(löpare, lopp) + delta(sträcka) + residual`
över alla lopp samtidigt. `delta` är sträckans skattade tidskostnad och ersätter
sträcklängden vi inte kommer åt; `form` är dagsformen, krympt mot löparens långsiktiga
`alfa`. Mätt mot dagens beräkning på undanhållen data: **0,2586 mot 0,2677 i log-RMSE**.

- **Medianen, inte medelvärdet.** Samma modell med medelvärden ger 0,4171 — sämre än
  heuristiken den ska ersätta, eftersom bommarnas högersvans drar varje medelvärde uppåt.
- **Inom ett enda lopp är form och banans svårighet perfekt sammanblandade.** Är hela
  fältet dubbelt så snabbt går det inte att avgöra om alla sprang bättre eller om banan
  var lättare. Bara strukturen över flera lopp separerar dem, så krympningen mot `alfa`
  är inte en finess utan själva mekanismen. λ = 2, mätt.
- **Lägre form är bättre.** Form är logaritmerad tid. Vänd tecknet i gränssnittet
  (`nivå = −form`), aldrig i modellen — och kom ihåg att vända det i trendlinjen också.
- **Trendens osäkerhet är Sens rangbaserade intervall, inte kvartilavståndet bland
  lutningarna.** Kvartilerna domineras av par som ligger nära varandra i tid, där en
  normal dagsformsvängning över ett par dagar ger en absurd lutning per dag. Med
  kvartiler fick **noll av 89 profiler** en fastställd riktning.
- **Trenden kräver underlag:** minst fyra lopp, minst nittio dagars spann, och ingen
  årstakt alls under ett halvår. Utan de gränserna gav två lopp fyra månader isär
  "173 % långsammare per år".
- **Anpassningen är ett batchjobb.** Ingen visning får anpassa på plats — samma regel
  som KRAV-1 ger synken, och av samma skäl: det tar sekunder, inte millisekunder.
- **`undantag` är det som gör modellen falsifierbar.** Observationer kan hållas undan
  från anpassningen men följa med ut med sitt observerade värde. Det är så
  `tools/utvardera-modell.mjs` mäter — och en **in-sample**-jämförelse är värdelös här,
  eftersom modellen har en parameter per ungefär åtta observationer.

### Tester

**Testservern binder `127.0.0.1`, inte alla gränssnitt.** `app.listen(0)` utan värd band
`::`, och en utvecklingsmaskin kan ha andra processer på *specifika* `127.0.0.1`-portar i det
efemära intervallet. En mer specifik bindning vinner, så testets anrop gick ibland till någon
annans server och kom tillbaka som `401` — ungefär var tionde körning. Med uttrycklig värd blir
bindningen asynkron, så `startaServer` måste invänta `listening` innan `address()` läses.

`test/` kör med `node:test`, `features/` med cucumber. Enhetstesterna använder
handkonstruerade miniklasser där PI och bommar går att räkna för hand — inte fixturer man
måste lita på.

`test/hjalptexter.test.js` kontrollerar att varje (i)-ikon har en text bakom sig **och**
att ingen text blivit oanvänd. Lägger du en ny hjälpikon räcker det att lägga texten i
`public/hjalptexter.js`; testet fångar om du glömmer.

**Korsvalideringen är inte ett test utan ett verktyg.** Testsviten bevisar att koden gör
vad vi tror — `tools/korsvalidera-winsplits.mjs` prövar om vi trott rätt saker, genom att
skicka samma klass till WinSplits egen tjänst och diffa. Den har hittat två fel som
testsviten omöjligt kunde hitta.

## Data

Spegeln innehåller **hela Stenungsunds OK**: 204 medlemmar genomgångna, 86 med lopp de
senaste fem åren, plus alla motståndare i deras klasser. 266 581 resultat, 584 tävlingar,
drygt 30 000 personer, 152 MB.

Kostnaden är frontladdad och faller undan: de första trettio medlemmarna krävde 255
tävlingshämtningar, de sista nittiofyra bara 42. Eventor har ingen endpoint för en enskild
klass, bara för en hel tävling — men då sparas alla klasser, och nästa klubbkamrat som
sprungit samma tävling blir gratis.

`data/` är gitignorerad. Testfixturer avidentifieras före incheckning (KRAV-15).

## Deployment

Se `deploy/DRIFTSATTNING.md`. Kort: Docker på NAS:en, `http://<nas-värdnamn>:3466` över
Tailscale, **ingen publik exponering** eftersom spegeln bär personuppgifter om drygt
30 000 löpare.

Två fällor: **Node 24 krävs** (`node:sqlite` behöver experimentflagga i Node 22), och NAS:en
kan inte skapa fler dockernätverk — därav `network_mode: bridge`.

## Utanför omfånget

- **Livelox som datakälla.** Deras **API** kräver individuellt godkännande, förbjuder
  konkurrerande appar och exkluderar dessutom kartor och GPS-rutter. Framtida väg: användaren
  exporterar sin egen GPX och laddar upp den. Att **länka** till deras publika visare är
  däremot inget API-anrop och ingår (KRAV-21, `lib/lankar.js`).
- **Anmälan.** Eventor har ingen skriv-endpoint för det. Systemet visar anmälningar och
  länkar vidare.
- **Stafettanalys per kontrollsträcka.** Lagen och deras sträcktider speglas (KRAV-23), men
  banorna är gafflade och grupperna små, så bomanalys per kontroll går inte att göra ärligt
  (KRAV-24). Stafett analyseras på sträckans totaltid. Tidigare stod här att stafetter inte
  speglades alls — det gällde till och med 2026-08-22.

