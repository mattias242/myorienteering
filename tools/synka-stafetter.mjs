// Bakåtsynk av enbart stafetter. Kör: node tools/synka-stafetter.mjs --från 2019-01-01
//
// Varför inte en vanlig bakåtsynk: gallringen (KRAV-20) har medvetet tagit bort de
// klasser ingen profil sprungit — 266 581 resultat ner till 48 551. En synk över
// samma år hade hämtat hem alltihop igen, kostat hundratals anrop mot Eventor och
// sedan gallrats bort på nytt. Ändamålet är stafetthistoriken, så bara lopp som
// faktiskt innehåller lag kostar ett /results/event.
import 'dotenv/config';
import { öppnaDb } from '../lib/db.js';
import { skapaEventor } from '../lib/eventor.js';
import { synkaStafetter } from '../lib/synk.js';

// Takten mot Eventor styrs ur miljön (KRAV-1). MYO_EVENTOR_PAUS_MS sätter minsta
// tid mellan anrop, MYO_EVENTOR_MAXFEL hur många serverfel i rad som får passera
// innan klienten ger upp. Noll betyder av.
const takt = {
  pausMs: Number(process.env.MYO_EVENTOR_PAUS_MS ?? 0) || 0,
  maxFel: Number(process.env.MYO_EVENTOR_MAXFEL ?? 0) || 0,
};

const argv = process.argv.slice(2);
const flagga = (namn) => {
  const i = argv.indexOf(`--${namn}`);
  return i >= 0 ? argv[i + 1] : null;
};

const db = öppnaDb(`${process.env.DATA_DIR ?? './data'}/myorienteering.db`);
const nyckel = process.env.EVENTOR_API_KEY;
if (!nyckel) {
  console.error('EVENTOR_API_KEY saknas.');
  process.exit(1);
}
const eventor = skapaEventor({ nyckel, db, ...takt });

const från = flagga('från') ?? flagga('fran') ?? '2019-01-01';
const till = flagga('till') ?? new Date().toISOString().slice(0, 10);
const profiler = db.profiler();
console.log(`${profiler.length} profiler, ${från} till ${till}.`);

// Delas mellan profiler: en klubbstafett är samma tävling för alla som sprang den.
const hämtade = new Set();
let nya = 0;
for (const [i, p] of profiler.entries()) {
  try {
    const utfall = await synkaStafetter(db, eventor, p.personId, { från, till, hämtade });
    nya += utfall.stafetter;
    if (utfall.stafetter > 0) {
      console.log(`  [${i + 1}/${profiler.length}] ${p.namn}: ${utfall.stafetter} nya stafetter`);
    }
  } catch (fel) {
    // En profil som fallerar ska inte stoppa resten.
    console.error(`  [${i + 1}/${profiler.length}] ${p.namn}: ${fel.message}`);
  }
}

const lag = db.rå.prepare('SELECT COUNT(*) AS n FROM lag').get().n;
const stafetter = db.rå.prepare('SELECT COUNT(DISTINCT race_id) AS n FROM lag').get().n;
console.log(`Klart. ${nya} nya tävlingar hämtade. Spegeln har nu ${stafetter} stafetter och ${lag} lag.`);
db.stäng();
