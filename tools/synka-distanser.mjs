// Fyller på sprint/medel/lång för lopp som saknar det. Kör: node tools/synka-distanser.mjs
//
// Distansen bor i WRSInfo på varje etapp, men /results/person bär inte alltid med den.
// /events täcker ett helt datumintervall i ett anrop, så backfillen kostar en handfull
// anrop i stället för ett per tävling — därav månadsvis, styrt av vad som saknas.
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

const månader = db.månaderUtanDistans();
if (månader.length === 0) {
  console.log('Alla lopp har redan en distans.');
  process.exit(0);
}
console.log(`${månader.length} månader att fylla på.`);

let fyllda = 0;
for (const månad of månader) {
  const [år, mån] = månad.split('-').map(Number);
  const från = `${månad}-01`;
  const till = new Date(Date.UTC(år, mån, 0)).toISOString().slice(0, 10);
  try {
    const poster = await eventor.etappdistanser(från, till);
    const n = db.sättRaceDistans(poster);
    fyllda += n;
    console.log(`${månad}: ${poster.length} etapper i kalendern, ${n} fyllda hos oss.`);
  } catch (fel) {
    // En månad som fallerar ska inte stoppa resten — kör om verktyget senare.
    console.error(`${månad}: ${fel.message}`);
  }
}

const kvar = db.månaderUtanDistans().length;
console.log(`Klart. ${fyllda} lopp fick en distans, ${kvar} månader har fortfarande luckor.`);
db.stäng();
