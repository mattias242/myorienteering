// KRAV-9: kör vår bomanalys och WinSplits egen på samma klasser och redovisar skillnaden.
//
// Bara löpare med ren stämplingsdata jämförs. Skarpa tävlingar innehåller ofta
// kontrollenheter med felställd klocka — på SAIS-trampen 2026 hade 16 av 18 löpare
// i H21 stämplingar ur ordning — och WinSplits avstår då från bomanalys helt.
// Sådana löpare säger inget om vår algoritm och räknas separat.
//
// Kör: node tools/korsvalidera-winsplits.mjs [eventId ...]
import 'dotenv/config';
import { tolkaResultatListList } from '../lib/eventor-xml.js';
import { analyseraKlass } from '../lib/analys.js';
import { hämtaFacit, harRenData } from '../lib/winsplits-facit.js';
import { formateraTid } from '../lib/tid.js';

const nyckel = process.env.EVENTOR_API_KEY;
const MIN_LÖPARE = 8;
const MIN_RENA = 6;
const TOLERANS_SEK = 15;

const eventIds = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['53946', '49570', '49573', '49576', '49580'];

async function hämtaEvent(id) {
  const svar = await fetch(
    `https://eventor.orientering.se/api/results/event?eventId=${id}&includeSplitTimes=true`,
    { headers: { ApiKey: nyckel } },
  );
  if (!svar.ok) throw new Error(`Eventor svarade ${svar.status}`);
  return tolkaResultatListList(await svar.text());
}

let klasserPrövade = 0;
let löpareJämförda = 0;
let eniga = 0;
let hoppadeTrasiga = 0;
const avvikelser = [];

for (const eventId of eventIds) {
  let lopp;
  try {
    lopp = await hämtaEvent(eventId);
  } catch (fel) {
    console.log(`Event ${eventId}: ${fel.message}`);
    continue;
  }

  for (const l of lopp) {
    for (const klass of l.klasser) {
      const godkända = klass.resultat.filter((r) => r.godkänd);
      if (godkända.length < MIN_LÖPARE) continue;

      const rena = godkända.filter(harRenData);
      hoppadeTrasiga += godkända.length - rena.length;
      if (rena.length < MIN_RENA) continue;
      if (klasserPrövade >= 8) break;

      // Analysera och skicka bara den rena delmängden, så båda sidor ser samma underlag.
      const vår = analyseraKlass(rena);
      let facit;
      try {
        facit = await hämtaFacit(rena);
      } catch (fel) {
        console.log(`  ${klass.namn}: facit misslyckades (${fel.message})`);
        continue;
      }

      klasserPrövade += 1;
      let klassEniga = 0;
      let klassLöpare = 0;

      for (const löpare of vår.löpare) {
        const deras = facit.get(löpare.namn);
        if (!deras) continue;
        klassLöpare += 1;
        löpareJämförda += 1;
        const vårFörlust = löpare.tidsförlustSek ?? 0;
        const diff = vårFörlust - deras.totalSek;
        if (Math.abs(diff) <= TOLERANS_SEK && löpare.antalBommar === deras.bommar.length) {
          klassEniga += 1;
          eniga += 1;
        } else {
          avvikelser.push({
            klass: `${l.event.namn} / ${klass.namn}`,
            namn: löpare.namn,
            vår: vårFörlust,
            deras: deras.totalSek,
            diff,
            våraBommar: löpare.antalBommar,
            derasBommar: deras.bommar.length,
          });
        }
      }

      const andel = klassLöpare ? Math.round((klassEniga / klassLöpare) * 100) : 0;
      console.log(
        `${l.event.namn} / ${klass.namn}: ${klassEniga}/${klassLöpare} eniga (${andel} %) ` +
          `[${rena.length} rena av ${godkända.length}]`,
      );
    }
  }
}

const andel = löpareJämförda ? Math.round((eniga / löpareJämförda) * 100) : 0;
console.log(`\n=== Sammanfattning ===`);
console.log(`${klasserPrövade} klasser, ${löpareJämförda} löpare jämförda, ${eniga} eniga (${andel} %)`);
console.log(`${hoppadeTrasiga} löpare hoppades över: stämplingar ur ordning (felställd kontrollklocka)`);

if (avvikelser.length) {
  console.log(`\n${avvikelser.length} avvikelser (störst först):`);
  avvikelser
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
    .slice(0, 12)
    .forEach((a) => {
      console.log(
        `  ${a.klass} — ${a.namn}: vi ${formateraTid(a.vår)} (${a.våraBommar} bom), ` +
          `WinSplits ${formateraTid(a.deras)} (${a.derasBommar} bom), diff ${a.diff} s`,
      );
    });
  console.log(
    '\nFörväntad källa till mindre diffar: vår normalprestation är oviktad medan\n' +
      'WinSplits viktar med sträcklängd (KRAV-6).',
  );
}
