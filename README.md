# MyOrienteering

Ett orienterarcentrerat analyssystem. I stället för att du hoppar mellan Eventor,
WinSplits och Livelox är du själv mitten och systemen är datakällor.

Systemet ska svara på de frågor man faktiskt har efter ett lopp:

- **Blir jag bättre?** — normalprestation och bomfrekvens över säsongerna
- **Var tappade jag tid?** — sträcktidstabell med bommarna utpekade
- **Hur ligger jag till mot dem jag jämför mig med?** — head-to-head, även räknat på felfri tid
- **Vad ska jag träna på?** — mönster i bommarna, alltid med sitt belägg

## Kom igång

```bash
npm install
cp .env.example .env      # fyll i EVENTOR_API_KEY och MYO_PROFILER
npm run synka             # fyller den lokala spegeln
npm start                 # http://localhost:3457
```

`MYO_PROFILER` är de personer som speglas, `id:namn` kommaseparerat — till exempel
`121051:Mattias,197128:Hugo`. Person-id hittar du i Eventor, eller via
`node tools/spike-eventor.mjs` som listar klubbens medlemmar.

Fler år bakåt: `node tools/synka.mjs --ar 2019`.
En klubbträning från MeOS eller OLA: `node tools/synka.mjs --fil resultat.xml`.

## Datakällor

| Källa | Vad den ger | Anteckning |
|---|---|---|
| Eventor | kalender, anmälningar, resultat med sträcktider | klubbnyckel i `ApiKey`-header |
| IOF XML-fil | klubbträningar och KM | export från MeOS eller OLA |
| WinSplits | facit vid korsvalidering | öppet API, ingen nyckel |

**All visning läser den lokala spegeln, aldrig API:et direkt.** Eventor loggar all
trafik och kan stänga av en nyckel som drar för mycket. Synken körs som eget jobb och
`api_logg`-tabellen visar exakt vad vi har belastat dem med.

Livelox är medvetet utanför **som datakälla**: deras API kräver individuellt godkännande,
förbjuder konkurrerande appar och exkluderar dessutom kartor och GPS-rutter. Däremot länkar
tävlingsvyn vidare till klassens rutter hos dem, och till klassens officiella resultatlista i
Eventor — en länk är inget API-anrop.

## Bomanalysen

Vi räknar som WinSplits gör, så att siffrorna går att känna igen:

1. Prestationsindex per sträcka = medel av de 25 % snabbaste tiderna / din tid
2. Normalprestation = medianen av dina index över banan
3. Förväntad tid = medel av de 25 % bästa / din normalprestation
4. Bom när avvikelsen överstiger **både** en tröskel i sekunder och en i procent
   (20 s och 20 % som standard, ändras i tävlingsvyn)

Utfallet mäts mot WinSplits eget facit via deras `PUT /classes/csv`:
**63 % exakt enighet, 84 % inom 60 sekunder.** Se `docs/KRAV.md` för hela mätningen
och den dokumenterade avvikelsen (vår median är oviktad — sträcklängder finns inte
i datat vi kommer åt).

```bash
node tools/korsvalidera-winsplits.mjs        # kör om mätningen
```

## Två saker skarp data lärde oss

**Kontrollenheter går fel.** På SAIS-trampens medeldistans 2026 hade 86 av 155 löpare
stämplingar som motsäger banans ordning — en kontroll stämplad på 1:38 efter en på
45:02. En sådan tid gör både sträckan dit och sträckan därifrån omätbar. Vi visar
inget hellre än en påhittad siffra, och WinSplits gör samma sak.

**Sträckor får inte matchas på ordningstal.** En löpare med en extrastämpling får alla
följande sträckor förskjutna ett steg. Jämförs de på ordning ställs fel sträcka mot fel
referens och löparen ser ut att ha bommat hela resten av banan. Sträckans identitet är
kontrollkodsparet.

## Blir jag bättre — eller var banorna lättare?

Den frågan kan sträcktidsanalysen inte svara på. Normalprestationen är bara definierad
relativt den klass man sprang den dagen, så den blandar ihop löparens utveckling med
underlagets svårighet.

`lib/modell.js` anpassar i stället en modell över **alla** lopp samtidigt:

```
log(sträcktid) = form(löpare, lopp) + delta(sträcka) + residual
```

`delta` är sträckans skattade tidskostnad — det som ersätter sträcklängden vi inte kommer
åt (KRAV-6) — och `form` är dagsformen, krympt mot löparens långsiktiga förmåga. Att
krympningen hjälper är hela poängen: information från löparens *andra* lopp förbättrar
skattningen i det här loppet.

```bash
node tools/modellera.mjs           # nattligt batchjobb, som synken
node tools/utvardera-modell.mjs    # mät mot dagens beräkning
```

Mätt på 1 800 klasser och 55 948 undanhållna sträckor: **log-RMSE 0,2586 mot dagens
0,2677**. Vinsten i RMSE är blygsam och det är väntat — värdet ligger i att `alfa` och
`delta` går att jämföra **mellan** lopp.

Att `delta` mäter det vi påstår går att kontrollera: summerad över banan korrelerar den
**r = 0,716** med den verkliga banlängden för de klasser som bär längden i namnet — data
modellen aldrig sett. Den har återskapat banlängden ur enbart stämplingstider.

Trenden läses som en Theil–Sen-lutning med Sens konfidensintervall. Spänner intervallet
över noll säger vyn *riktningen går inte att fastställa* i stället för att peka.

## Utveckling

```bash
npm test          # enhetstester (node:test)
npm run bdd       # scenarier (cucumber, svenska)
npm run verify    # båda — definition of done före commit
```

Pågående arbete: `docs/STAFETT.md` beskriver vad som återstår av stafettstödet.

Kraven i `docs/KRAV.md` är formulerade som orienterarens behov och refereras från
feature-filerna. Arbetsordningen är krav → scenario → test → kod, små commits på `main`.

## Struktur

```
lib/analys.js         bomanalysen — ren kärna utan IO, projektets värde
lib/modell.js         förmågemodellen — utveckling skild från banornas svårighet
lib/db.js             spegeln (node:sqlite)
lib/eventor.js        Eventor-klient, all trafik loggas
lib/eventor-xml.js    Eventors eget XML-format
lib/iof.js            IOF XML 3.0 (MeOS, OLA, WinSplits)
lib/synk.js           synkjobb och filimport
lib/konkurrenter.js   förslag, head-to-head, trend, insikter
lib/lankar.js         länkarna ut till Eventor och Livelox
lib/winsplits-facit.js  korsvalidering mot WinSplits
server.js             JSON-API, createApp utan listen
public/               fyra sidor, vanilla JS, ingen build
public/hjalptexter.js förklaringarna till måtten — ren data, en post per (i)-ikon
public/hjalp.js       gör om `data-hjalp` till en (i)-knapp med utfällbar panel
```

`data/` innehåller personuppgifter om andra än dig och är gitignorerad.

Varje mått i gränssnittet kan förklara sig självt (KRAV-16). Ikonen fälls ut vid tryck och
inte vid hover, eftersom sidan mest används i mobilen. `test/hjalptexter.test.js` ser till
att ingen ikon saknar text och att ingen text blir kvar utan ikon — död dokumentation som
ingen ser men alla underhåller.

## Drift

Tjänsten kör som Docker-container på en NAS, `http://<nas-värdnamn>:3466` över Tailscale.
**Ingen publik exponering:** spegeln bär personuppgifter om drygt 30 000 löpare (KRAV-15).
Backup tas dagligen i två lager — lokalt på NAS:en och på en annan fysisk volym — och två
monitorer i Uptime Kuma bevakar både hälso-endpointen och containern. Umami-scriptet har
`data-exclude-search`, så att person-id i adressen aldrig hamnar i statistiken.

Deploy, återställning och de fällor NAS:en bjuder på: `deploy/DRIFTSATTNING.md`.

## Licens

MIT — se [LICENSE](LICENSE). Fritt att kopiera, ändra och bygga vidare på, även
kommersiellt, så länge upphovsrättsnotisen följer med.

Typsnitten i `public/fonts/` har en egen licens (SIL OFL 1.1), se
[public/fonts/LICENSE.md](public/fonts/LICENSE.md).

Data från Eventor och WinSplits omfattas inte av licensen. Deras villkor gäller
för den som hämtar dem, och en egen API-nyckel krävs.
