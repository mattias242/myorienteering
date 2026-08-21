// Anpassar modellen mot spegeln och sparar utfallet (KRAV-17, KRAV-18, KRAV-19).
// Kör: node tools/modellera.mjs [--lambda 2] [--iterationer 15] [--torrkor]
//
// Jobbet är avsiktligt fristående från visningen, precis som synken: modellen räknas
// om nattligt, inte vid varje anrop. Utan det skulle varje sidladdning behöva svepa
// hela spegeln.
import 'dotenv/config';
import { öppnaDb } from '../lib/db.js';
import { anpassaModell, utveckling, LAMBDA, ITERATIONER } from '../lib/modell.js';

const argv = process.argv.slice(2);
const flagga = (namn) => {
  const i = argv.indexOf(`--${namn}`);
  return i >= 0 ? argv[i + 1] : null;
};
const finns = (namn) => argv.includes(`--${namn}`);

const db = öppnaDb(`${process.env.DATA_DIR ?? './data'}/myorienteering.db`);
const lambda = Number(flagga('lambda') ?? LAMBDA);
const iterationer = Number(flagga('iterationer') ?? ITERATIONER);

const t0 = Date.now();
const klasser = db.klasserAttModellera();
console.log(`${klasser.length} klasser att modellera (klasser där en profil sprungit).`);
if (klasser.length === 0) {
  console.log('Inget att göra — lägg till en profil och synka först.');
  db.stäng();
  process.exit(0);
}

process.stdout.write('Läser ur spegeln… ');
const lopp = klasser.map((k) => ({
  nyckel: k.nyckel,
  datum: k.datum,
  resultat: db.klassResultat(k.raceId, k.klassId),
}));
console.log(`${Date.now() - t0} ms`);

process.stdout.write(`Anpassar (λ=${lambda}, ${iterationer} varv)… `);
const tFit = Date.now();
const modell = anpassaModell(lopp, { lambda, iterationer });
const fitMs = Date.now() - tFit;
console.log(`${fitMs} ms`);

if (!modell.tillräckligtUnderlag) {
  console.log(`Ingen anpassning: ${modell.motivering}.`);
  db.stäng();
  process.exit(1);
}

console.log(
  `${modell.löpare.length} löpare, ${modell.form.length} person-lopp, ${modell.sträckor.length} sträckor.`,
);

if (finns('torrkor')) {
  console.log('--torrkor: sparar inte.');
} else {
  db.sparaModell(modell, { antalLopp: lopp.length, lambda, iterationer, ms: fitMs });
  console.log('Sparat i spegeln.');
}

// En kort rimlighetskontroll på profilerna, så att en trasig körning syns direkt.
// Trenden läses ur modellen på samma sätt som gränssnittet gör det, inte som en
// egen uträkning här — annars kan de två glida isär utan att någon märker det.
for (const profil of db.profiler().slice(0, 12)) {
  const punkter = db.förmågaFör(profil.personId);
  const u = utveckling({ form: punkter.map((p) => ({ ...p, personId: profil.personId })) }, profil.personId);
  if (!u.span) {
    console.log(`  ${profil.namn}: ${punkter.length} punkt(er) — för tunt för en trend`);
    continue;
  }
  const riktning = u.snabbare ? 'snabbare' : 'långsammare';
  const säkert = u.säkerRiktning ? '' : ' (osäker riktning)';
  console.log(
    `  ${profil.namn}: ${u.span.antalLopp} lopp ${u.span.från}–${u.span.till}, ` +
      `${Math.abs(u.perÅrProcent).toFixed(1)} % ${riktning} per år${säkert}`,
  );
}

console.log(`\nTotalt ${Date.now() - t0} ms.`);
db.stäng();
