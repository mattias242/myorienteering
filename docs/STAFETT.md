# Stafett: leverans 3 och 4

*Kvarvarande arbete i stafettstödet. Leverans 1 och 2 är byggda och i drift.*

## Context

Stafettstödet byggs i fyra leveranser. **Leverans 1 (spegling) och 2 (stafettvyn) är
klara, deployade och pushade.** Det här dokumentet är överlämningen för resten.

Frågorna som ska besvaras är lagets: **vilka kombinationer går bäst, och hur påverkar
sträckordningen?**

Utgångsläge: HEAD `8bd23fc`, allt pushat till <https://github.com/mattias242/myorienteering>
(publikt, MIT). `npm run verify` = 197 tester + 29 scenarier.

---

## Vad som redan finns

**Spegeln** (produktion): 111 173 resultat, 1 474 234 splits,
**25 stafetter, 4 893 lag, 61 616 lagsträckor**, 54 899 med växlingsplacering. Historik
2019–2026, från DM och sprintstafett till 25manna, Tiomila och Jukola.

**Kod:** `lag`-tabellen, `resultat.lag_id / stafettsträcka / stafettsträcka_ordning /
lagplacering_efter / lagtid_efter_sek`. `db.lagResultat`, `db.stafetterFörPerson`.
`/api/stafetter` och `/api/stafett/:race/klass/:klass`. `public/stafett.html` + `stafett.js`
med lista, lagblock och placeringskurva.

**Verktyg:** `tools/synka-stafetter.mjs` (bakåtsynk av bara stafetter),
`tools/uppdatera-stafetter.mjs` (hämtar om när ett fält tillkommit).

**Reglerna som kostade tid att lära sig står i `AGENTS.md`** under "Regler som är lätta att
bryta" — 49 punkter, varav ett dussin är stafettspecifika. Läs dem före kod. De viktigaste:
gaffling gör bomanalys omöjlig, lag identifieras av namn *plus* nummerlapp, `<TeamResult><Time>`
är inte lagets tid, samma löpare kan bära flera sträckor, och `stafettsträcka` är inte
`sträcka`.

---

## Leverans 3 — stafettform över tid

Ny `lib/stafett.js`. Observationen är **sträckans totaltid**, aldrig kontrollsträckor
(KRAV-24 — banorna är gafflade och grupperna är 2–5 löpare):

```
log(sträcktid) = alfa(löpare) + delta(stafettsträcka i just den stafetten) + residual
```

`alfa` tas färdig ur `formaga_person` — skattad på hundratals individuella lopp och
**läses inte av någon endpoint i dag**. `delta` skattas som `median(log(tid) − alfa)` över
löparna på sträckan. En genomgång räcker, ingen iteration.

`anpassaModell` går **inte** att återanvända: `MIN_STRÄCKOR = 3` kräver tre observationer
per person och lopp, och i en stafett har man en eller två.

Residualen — sträcktiden renad från både förmåga och sträckans svårighet — är det som ska
följas över tid, inte råtiden.

### Fyra fällor som väntar

1. **Parallella sträckor är olika banor.** `stafettsträcka_ordning` måste ingå i `delta`-
   nyckeln, annars blandas 25mannas fyra parallella treor till en.
2. **Felstämplade lag saknar totaltid.** Många av klubbens lag är det — sex av fjorton hos den
   profil som sprungit flest. Sträcktiderna finns ändå och är användbara; det är *lagets* tid som
   saknas.
3. **Klungan på sträcka 1 är en konfunder.** Masstart betyder att tiden delvis mäter vilken
   klunga man hamnade i. `lib/klunga.js` kan mäta det — och blir *exaktare* här än på
   individuella lopp, eftersom masstart är verklig och växling stämplad, till skillnad från
   de 71 % lottade starttiderna. Men två fällor måste åtgärdas först: `sekunderPåDygnet`
   (rad 33-39) tappar datumdelen och nollar nattsträckor tyst, och `heltJämsides`
   (rad 154-157) blir degenererat när alla startar samtidigt.
4. **`server.js:120-123` `tilldeladStart`-heuristiken** slår felaktigt till på masstart.

### Porten

`tools/utvardera-stafett.mjs`, byggd som `tools/utvardera-modell.mjs`: håll undan hela lag,
förutsäg deras sträcktider, mät log-RMSE mot en baslinje (klassens median per sträcka och
ordning). **Slår modellen inte baslinjen ska den inte byggas vidare på.**

Mät först: hur stor andel av stafettdeltagarna har en `alfa`? Har motståndarna inga
individuella lopp i spegeln blir `delta` skattad på för få.

## Leverans 4 — laguttagning

Byggs **bara** om leverans 3 passerar porten.

**BDOF (4 sträckor, 2 löpare saxat):** rymden är par × 2 ordningar, uttömmande uppräkning.
Förväntad lagtid = `Σ exp(alfa + delta)` per sträcka, med `delta` från tidigare upplagor av
samma stafett.

**25manna (25 sträckor, kombinationslag över sex klubbar):** ett tilldelningsproblem.
Ungerska algoritmen löser det exakt, men kräver `alfa` för hela poolen.

**Ärligheten avgör formuleringen.** `alfa` är relativt — modellen har additiv gauge-frihet —
så absolut lagtid går inte att förutsäga. Vyn ska visa **skillnaden mellan kombinationer**
med osäkerhet, och säga *"går inte att skilja åt"* när intervallen överlappar.

Räkna med att det blir svaret på ordningsfrågan. Jag mätte andra löpningen mot första med
bansvårigheten bortkontrollerad, 89 löpare med två sträckor i DM Bohuslän-Dal:
**median +0,6 %, kvartiler −6,8…+8,5 %, 54 % långsammare andra gången.** Ett
slantsingelkast. Trötthetseffekten är inte mätbar i en enskild stafett — ordningsfrågan
handlar troligen om vilken sträcka som passar vem och om klungan, inte om trötthet.

---

## Öppna punkter utanför stafetten

- **Gallringen känner inte till lag.** `db.gallra()` behåller klasser där en profil sprungit,
  men jag har inte kontrollerat hur den behandlar stafettklasser. **Kör den inte** förrän det
  är utrett — den kan radera historiken som just hämtats. Spegeln har vuxit från 32 till
  72 MB, så det finns skäl att gallra snart.
- **Korsvalideringen mot WinSplits** ger nu 58 % på 8 klasser mot dokumenterade 63 % på 14.
  Skillnaden är gallringen, inte koden — verifierat genom körning med och utan
  underlagsspärren. Står utskrivet vid mätvärdet i `docs/KRAV.md`.
- **20 av 98 som sprungit saknar födelseår** hos Eventor; de redovisas separat i klubbvyn.
- **Ditt person-id 121051** står kvar i testfixturen och på 48 ställen i testerna, i det
  publika repot. Medvetet — det är ditt eget och syns i Eventors adresser.

## Drift

`deploy/DRIFTSATTNING.md` med platshållare; värdena i `deploy/HEMLIGT.md` (gitignorerad).

**Deploykommandot måste ha `sed`-raden** som byter `<!-- MYO_STATISTIK -->` mot Umami-taggen,
annars tappas statistiken. Backup före varje schemaändring. Efter en deploy som lägger till
ett fält på stafettresultat: `tools/uppdatera-stafetter.mjs`.

## Verifiering

1. `npm run verify` grönt efter varje steg. Sviten var flakig och är det inte längre —
   testservern binder `127.0.0.1` uttryckligen, se `AGENTS.md`.
2. `tools/utvardera-stafett.mjs` mot baslinjen **innan** leverans 4 påbörjas.
3. Kör om `tools/korsvalidera-winsplits.mjs` om `lib/analys.js` rörs.
4. Skarp kontroll mot en riktig stafett: `race=52053 klass=639142` (25manna 2025, 359 lag)
   och `race=42345` (DM Bohuslän-Dal-fixturens motsvarighet).
