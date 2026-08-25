// Hämtar om de tävlingar som har lag, så att fält som tillkommit efter speglingen
// fylls i. Kör: node tools/uppdatera-stafetter.mjs
//
// En vanlig synk hjälper inte: den hoppar över tävlingar som redan är speglade
// (KRAV-1, håll nere trafiken), så ett nytt fält förblir tomt för alltid. Det här
// är den riktade motsvarigheten — bara stafetterna, bara en gång per tävling.
import 'dotenv/config';
import { öppnaDb } from '../lib/db.js';
import { skapaEventor } from '../lib/eventor.js';

// Takten mot Eventor styrs ur miljön (KRAV-1). MYO_EVENTOR_PAUS_MS sätter minsta
// tid mellan anrop, MYO_EVENTOR_MAXFEL hur många serverfel i rad som får passera
// innan klienten ger upp. Noll betyder av.
const takt = {
  pausMs: Number(process.env.MYO_EVENTOR_PAUS_MS ?? 0) || 0,
  maxFel: Number(process.env.MYO_EVENTOR_MAXFEL ?? 0) || 0,
};

const db = öppnaDb(`${process.env.DATA_DIR ?? './data'}/myorienteering.db`);
const nyckel = process.env.EVENTOR_API_KEY;
if (!nyckel) {
  console.error('EVENTOR_API_KEY saknas.');
  process.exit(1);
}
const eventor = skapaEventor({ nyckel, db, ...takt });

const event = db.stafettEventUtanOrdning();
if (event.length === 0) {
  console.log('Alla stafetter har redan sträckordningen.');
  process.exit(0);
}
console.log(`${event.length} stafettävlingar att hämta om.`);

let klara = 0;
for (const eventId of event) {
  try {
    const helt = await eventor.resultatFörEvent(eventId);
    for (const del of helt) db.sparaLopp(del, 'eventor');
    klara += 1;
    console.log(`  ${eventId}: ${helt.reduce((a, l) => a + l.klasser.length, 0)} klasser uppdaterade.`);
  } catch (fel) {
    // En tävling som fallerar ska inte stoppa resten — kör om verktyget senare.
    console.error(`  ${eventId}: ${fel.message}`);
  }
}

const kvar = db.stafettEventUtanOrdning().length;
console.log(`Klart. ${klara} tävlingar hämtade, ${kvar} har fortfarande luckor.`);
db.stäng();
