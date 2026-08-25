// Manuell synk från terminalen. Kör: node tools/synka.mjs [--ar 2024] [--fil <iof.xml>]
import 'dotenv/config';
import { öppnaDb } from '../lib/db.js';
import { skapaEventor } from '../lib/eventor.js';
import { synkaProfil, synkaAnmälningar, importeraIofFil } from '../lib/synk.js';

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

// Profiler ur miljön: MYO_PROFILER="121051:Mattias Wahlberg"
for (const post of (process.env.MYO_PROFILER ?? '').split(',').filter(Boolean)) {
  const [id, namn] = post.split(':');
  if (id && namn) db.sparaProfil(Number(id.trim()), namn.trim());
}

const fil = flagga('fil');
if (fil) {
  const utfall = await importeraIofFil(db, fil);
  console.log(`Importerade ${utfall.resultat} resultat från ${fil}`);
}

if (nyckel) {
  const eventor = skapaEventor({ nyckel, db, ...takt });
  const org = await eventor.organisation();
  console.log(`Nyckeln tillhör ${org.namn} (${org.id})`);

  const från = flagga('ar') ? `${flagga('ar')}-01-01` : null;
  const till = flagga('ar') ? `${flagga('ar')}-12-31` : null;

  for (const profil of db.profiler()) {
    process.stdout.write(`Synkar ${profil.namn} (${profil.personId})… `);
    try {
      const utfall = await synkaProfil(db, eventor, profil.personId, { från, till });
      console.log(`${utfall.lopp} lopp, ${utfall.event} tävlingar hämtade, ${utfall.hoppade} redan speglade`);
    } catch (fel) {
      console.log(`misslyckades: ${fel.message}`);
    }
  }

  try {
    const anm = await synkaAnmälningar(db, eventor, org.id);
    console.log(`${anm.anmälningar} kommande anmälningar i klubben`);
  } catch (fel) {
    console.log(`Anmälningar misslyckades: ${fel.message}`);
  }
} else {
  console.log('EVENTOR_API_KEY saknas — hoppar över Eventor-synk');
}

console.log(`\nSpegeln innehåller nu ${db.antalResultat()} resultat.`);
db.stäng();
